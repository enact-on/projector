import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { execa } from "execa";
import fs from "fs-extra";

import type { ProjectConfig } from "../../types";
import { runWithContextAsync } from "../../utils/context";
import { CLIError } from "../../utils/errors";
import { type JsonObject, mergeJson, parseJsonObject } from "../../utils/json-merge";
import { createProject } from "./create-project";

/*
 * Updates a project to what the generator writes today, with git's three-way merge.
 *
 * `create` commits its output untouched, so git still has the project as it was generated. An
 * update renders the project again from bts.jsonc and commits the result on top of that commit,
 * outside every branch. Merging that commit brings in what changed in the generator and leaves
 * what people changed. The next update builds on it: it is part of the history from then on.
 */

const TEMPLATE_TRAILER = "Projector-Template:";
/** Names the generated side in conflict markers. */
const TEMPLATE_REF = "projector/template";
const BTS_CONFIG = "bts.jsonc";
const LOCKFILES = new Set(["bun.lock", "bun.lockb", "pnpm-lock.yaml", "package-lock.json"]);
/** `create` commits minutes after it writes bts.jsonc, dependency install included. */
const CREATE_COMMIT_WINDOW_MS = 60 * 60 * 1000;

/** Addons whose setup runs another tool's CLI, which an update does not run again. */
const EXTERNAL_ADDONS: ReadonlySet<string> = new Set([
  "tauri",
  "fumadocs",
  "starlight",
  "wxt",
  "opentui",
  "ultracite",
  "skills",
  "mcp",
]);

export interface TemplateUpdate {
  /** Project files the merge changed or added. */
  changedFiles: string[];
  /** Files with conflict markers. */
  conflicts: string[];
  /** JSON values both sides changed, where the project's own was kept. */
  keptValues: string[];
  /** Files the generator wrote once and no longer does; the update leaves them. */
  staleFiles: string[];
}

export class ProjectGit {
  constructor(readonly dir: string) {}

  /** Runs git and returns its output; throws with git's message when it fails. */
  async run(args: string[], options: { input?: string; env?: Record<string, string> } = {}) {
    const result = await this.try(args, options);
    if (result.exitCode !== 0) {
      throw new CLIError({ message: `git ${args[0]} failed: ${result.stderr || result.stdout}` });
    }
    return result.stdout;
  }

  async try(args: string[], options: { input?: string; env?: Record<string, string> } = {}) {
    const { stdout, stderr, exitCode } = await execa("git", args, {
      cwd: this.dir,
      reject: false,
      input: options.input,
      // Plain paths: no quoting of names such as [id].
      env: {
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: "core.quotePath",
        GIT_CONFIG_VALUE_0: "false",
        ...options.env,
      },
    });
    // No exit code means git was killed or is not installed.
    return { stdout: String(stdout), stderr: String(stderr), exitCode: exitCode ?? 128 };
  }

  async lines(args: string[]) {
    return (await this.run(args)).split("\n").filter(Boolean);
  }

  async show(commit: string, file: string): Promise<string | undefined> {
    const result = await this.try(["show", `${commit}:${file}`]);
    return result.exitCode === 0 ? result.stdout : undefined;
  }
}

/** Refuses a project whose history or work in progress would make the merge unsafe. */
export async function checkRepository(git: ProjectGit): Promise<void> {
  const topLevel = await git.try(["rev-parse", "--show-toplevel"]);
  if (topLevel.exitCode !== 0) {
    throw new CLIError({
      message:
        "The project is not in a git repository. An update merges with git, so it needs the project's history.",
    });
  }
  if ((await fs.realpath(topLevel.stdout)) !== (await fs.realpath(git.dir))) {
    throw new CLIError({
      message: `The project must be the root of its git repository; this one is ${topLevel.stdout}.`,
    });
  }
  if ((await git.run(["status", "--porcelain", "--untracked-files=no"])) !== "") {
    throw new CLIError({
      message:
        "Commit or stash your changes first, so the update can be reviewed and undone on its own.",
    });
  }
}

/** The commit that holds the project as the generator last wrote it. */
export async function findTemplateCommit(git: ProjectGit, base?: string): Promise<string> {
  if (base !== undefined) {
    const commit = await git.try(["rev-parse", "--verify", "--quiet", `${base}^{commit}`]);
    if (commit.exitCode !== 0) throw new CLIError({ message: `No commit "${base}".` });
    const isAncestor = await git.try(["merge-base", "--is-ancestor", commit.stdout, "HEAD"]);
    if (isAncestor.exitCode !== 0) {
      throw new CLIError({ message: `${base} is not part of the current branch's history.` });
    }
    return commit.stdout;
  }

  const [update] = await git.lines(["log", "-1", "--format=%H", `--grep=^${TEMPLATE_TRAILER}`]);
  if (update !== undefined) return update;

  if ((await git.run(["rev-parse", "--is-shallow-repository"])) === "true") {
    throw new CLIError({
      message: "This clone has only part of the history. Run `git fetch --unshallow` first.",
    });
  }
  const created = (
    await git.lines(["log", "--diff-filter=A", "--format=%H %ct", "--", BTS_CONFIG])
  ).at(-1);
  const [commit, seconds] = created?.split(" ") ?? [];
  const config = commit === undefined ? undefined : await git.show(commit, BTS_CONFIG);
  const createdAt = Date.parse(/"createdAt":\s*"([^"]+)"/u.exec(config ?? "")?.[1] ?? "");
  const age = Number(seconds) * 1000 - createdAt;
  // A later first commit may hold people's edits, which the merge would take for generated code.
  if (commit === undefined || !(age < CREATE_COMMIT_WINDOW_MS)) {
    throw new CLIError({
      message:
        "Cannot find the commit `create` made, with the project exactly as it was generated. If a commit holds it, pass it with --base.",
    });
  }
  return commit;
}

/** Renders the project into a new directory, as `create` would write it today. */
async function renderProject(config: ProjectConfig, packageManagerVersion: string) {
  const dir = await mkdtemp(path.join(tmpdir(), "projector-update-"));
  const previous = process.env.BTS_SKIP_EXTERNAL_COMMANDS;
  process.env.BTS_SKIP_EXTERNAL_COMMANDS = "1";
  try {
    const created = await runWithContextAsync({ silent: true, analyticsDisabled: true }, () =>
      createProject(
        { ...config, projectDir: dir, git: false, install: false },
        { manualDb: true, packageManagerVersion },
      ),
    );
    if (created.isErr()) throw created.error;
    return dir;
  } catch (cause) {
    await fs.remove(dir);
    throw cause;
  } finally {
    if (previous === undefined) delete process.env.BTS_SKIP_EXTERNAL_COMMANDS;
    else process.env.BTS_SKIP_EXTERNAL_COMMANDS = previous;
  }
}

/** Entries of `template` that `rendered` lacks: scripts and packages another tool's CLI added. */
function withMissingEntries(rendered: JsonObject, template: JsonObject): JsonObject {
  return mergeJson({}, rendered, template).value;
}

async function keepExternalManifestEntries(git: ProjectGit, dir: string, template: string) {
  for (const file of await git.lines(["ls-tree", "-r", "--name-only", template])) {
    if (path.posix.basename(file) !== "package.json") continue;
    const target = path.join(dir, file);
    if (!(await fs.pathExists(target))) continue;
    const before = parseJsonObject((await git.show(template, file)) ?? "");
    const after = parseJsonObject(await readFile(target, "utf8"));
    if (!before || !after) continue;
    const merged = withMissingEntries(after, before);
    if (JSON.stringify(merged) !== JSON.stringify(after)) {
      await writeFile(target, `${JSON.stringify(merged, null, 2)}\n`);
    }
  }
}

/** Ultracite adds its own section at the end of AGENTS.md. */
async function keepUltraciteSection(git: ProjectGit, dir: string, template: string) {
  const before = await git.show(template, "AGENTS.md");
  const start = before?.search(/^# Ultracite\b/mu) ?? -1;
  if (before === undefined || start === -1) return;
  const target = path.join(dir, "AGENTS.md");
  const guide = await readFile(target, "utf8");
  await writeFile(target, `${guide.trimEnd()}\n\n${before.slice(start)}\n`);
}

/** Files people deleted from the generated project. Renamed files are not among them. */
async function deletedFiles(git: ProjectGit, template: string): Promise<string[]> {
  return git.lines(["diff", "--name-only", "-M", "--diff-filter=D", template, "HEAD"]);
}

export interface TemplateCommit {
  /** The commit to merge, or undefined when the generator writes the same project as before. */
  commit?: string;
  staleFiles: string[];
}

/** Commits today's version of the generated project on top of the one in `template`. */
export async function commitTemplate(
  git: ProjectGit,
  config: ProjectConfig,
  template: string,
  version: string,
): Promise<TemplateCommit> {
  const root = parseJsonObject((await git.show(template, "package.json")) ?? "");
  // The project's own package manager version, not the one installed here.
  const pinned = String(root?.packageManager ?? "").split("@")[1] || "latest";
  const dir = await renderProject(config, pinned);
  try {
    const hasExternalFiles = config.addons.some((addon) => EXTERNAL_ADDONS.has(addon));
    if (hasExternalFiles) await keepExternalManifestEntries(git, dir, template);
    if (config.addons.includes("ultracite")) await keepUltraciteSection(git, dir, template);
    // Which options the project has is the project's own; the version is set after the merge.
    const ownConfig = await git.show(template, BTS_CONFIG);
    if (ownConfig !== undefined) await writeFile(path.join(dir, BTS_CONFIG), `${ownConfig}\n`);

    const index = { GIT_INDEX_FILE: path.join(dir, ".projector-index") };
    await git.run(["read-tree", template], { env: index });
    // Adds and updates only: files the generator no longer writes stay for people to remove.
    const add = ["add", "--ignore-removal", "--", ".", ":!.projector-index*"];
    await git.run([`--work-tree=${dir}`, ...add], { env: index });
    await leaveOut(git, template, index);

    const written = new Set(await listFiles(dir));
    const staleFiles: string[] = [];
    if (!hasExternalFiles) {
      for (const file of await git.lines(["ls-tree", "-r", "--name-only", template])) {
        if (written.has(file) || LOCKFILES.has(file)) continue;
        if (await fs.pathExists(path.join(git.dir, file))) staleFiles.push(file);
      }
    }

    const tree = await git.run(["write-tree"], { env: index });
    if (tree === (await git.run(["rev-parse", `${template}^{tree}`]))) return { staleFiles };
    const message = `chore: generated project\n\nWhat Projector generates for this project today, without the project's own changes.\n\n${TEMPLATE_TRAILER} ${version}`;
    const author = { GIT_AUTHOR_NAME: "Projector", GIT_AUTHOR_EMAIL: "projector@localhost" };
    const committer = {
      GIT_COMMITTER_NAME: "Projector",
      GIT_COMMITTER_EMAIL: "projector@localhost",
    };
    const commit = await git.run(["commit-tree", tree, "-p", template, "-m", message], {
      env: { ...author, ...committer },
    });
    return { commit, staleFiles };
  } finally {
    await fs.remove(dir);
  }
}

/** Takes changes to what people deleted back out of the index: gone stays gone. */
async function leaveOut(git: ProjectGit, template: string, env: Record<string, string>) {
  const deleted = await deletedFiles(git, template);
  if (deleted.length === 0) return;
  const removedWorkspaces = deleted
    .filter((file) => /^(?:apps|packages)\/[^/]+\/package\.json$/u.test(file))
    .map((file) => `${path.posix.dirname(file)}/`);
  const added = (
    await git.run(["diff", "--cached", "--name-only", "--diff-filter=A", template], { env })
  )
    .split("\n")
    .filter((file) => removedWorkspaces.some((dir) => file.startsWith(dir)));
  const entries = await git.run(["ls-tree", "-r", template]);
  const restored = entries.split("\n").filter((entry) => deleted.includes(entry.split("\t")[1]!));
  const removals = added.map((file) => `0 ${"0".repeat(40)}\t${file}`);
  await git.run(["update-index", "--index-info"], {
    env,
    input: `${[...restored, ...removals].join("\n")}\n`,
  });
}

async function listFiles(dir: string, prefix = ""): Promise<string[]> {
  const entries = await fs.readdir(path.join(dir, prefix), { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const file = prefix ? `${prefix}/${entry.name}` : entry.name;
      return entry.isDirectory() ? listFiles(dir, file) : [file];
    }),
  );
  return nested.flat();
}

interface MergedFile {
  file: string;
  content: string;
  /** False when the project already has everything the update brings. */
  changed: boolean;
  keptValues: string[];
}

/** JSON files both sides changed, merged by key instead of by line. */
async function mergeJsonFiles(
  git: ProjectGit,
  template: string,
  update: string,
): Promise<MergedFile[]> {
  const changedByUs = new Set(await git.lines(["diff", "--name-only", template, "HEAD"]));
  const changedByUpdate = await git.lines(["diff", "--name-only", template, update]);
  const merged: MergedFile[] = [];
  for (const file of changedByUpdate) {
    if (!file.endsWith(".json") || !changedByUs.has(file)) continue;
    const [before, own, generated] = await Promise.all(
      [template, "HEAD", update].map((commit) => git.show(commit, file)),
    );
    const [base, ours, theirs] = [before, own, generated].map((content) =>
      parseJsonObject(content ?? ""),
    );
    if (!ours || !theirs) continue;
    const { value, conflicts } = mergeJson(base ?? {}, ours, theirs);
    const changed = JSON.stringify(value) !== JSON.stringify(ours);
    merged.push({
      file,
      changed,
      content: changed ? `${JSON.stringify(value, null, 2)}\n` : `${own}\n`,
      keptValues: conflicts.map(
        (conflict) =>
          `${file}: ${conflict.path} is ${JSON.stringify(conflict.ours) ?? "removed"}, generated ${JSON.stringify(conflict.theirs) ?? "removed"}`,
      ),
    });
  }
  return merged;
}

/** What merging `update` would do, without touching the project. */
export async function previewMerge(
  git: ProjectGit,
  template: string,
  { commit, staleFiles }: TemplateCommit & { commit: string },
): Promise<TemplateUpdate> {
  const json = await mergeJsonFiles(git, template, commit);
  const byKey = new Set(json.map(({ file }) => file));
  const unchanged = new Set(json.filter(({ changed }) => !changed).map(({ file }) => file));
  const result = await git.try([
    "merge-tree",
    "--write-tree",
    "--name-only",
    "--no-messages",
    "HEAD",
    commit,
  ]);
  if (result.exitCode > 1) {
    throw new CLIError({ message: `A dry run needs git 2.38 or later: ${result.stderr}` });
  }
  const [tree, ...conflicts] = result.stdout.split("\n").filter(Boolean);
  return {
    changedFiles: (await git.lines(["diff", "--name-only", "HEAD", tree!])).filter(
      (file) => !unchanged.has(file),
    ),
    conflicts: [...new Set(conflicts)].filter((file) => !byKey.has(file)),
    keptValues: json.flatMap(({ keptValues }) => keptValues),
    staleFiles,
  };
}

/** Merges `update` into the working tree and leaves the commit to the user. */
export async function mergeTemplate(
  git: ProjectGit,
  template: string,
  { commit, staleFiles }: TemplateCommit & { commit: string },
  format: (file: string, content: string) => Promise<string>,
): Promise<TemplateUpdate> {
  const json = await mergeJsonFiles(git, template, commit);
  await git.run(["update-ref", `refs/${TEMPLATE_REF}`, commit]);
  const merge = await git.try([
    "merge",
    "--no-ff",
    "--no-commit",
    "-m",
    "chore: update to the current Projector templates",
    TEMPLATE_REF,
  ]);
  const isMerging =
    (await git.try(["rev-parse", "--verify", "--quiet", "MERGE_HEAD"])).exitCode === 0;
  if (!isMerging) {
    throw new CLIError({
      message: `git could not start the merge: ${merge.stderr || merge.stdout}`,
    });
  }
  for (const { file, content, changed } of json) {
    await writeFile(path.join(git.dir, file), changed ? await format(file, content) : content);
    await git.run(["add", "--", file]);
  }
  const changedFiles = await git.lines(["diff", "--name-only", "HEAD"]);
  // The project has it all already, for example after an update that was squash-merged.
  if (changedFiles.length === 0) await git.run(["merge", "--abort"]);
  return {
    changedFiles,
    conflicts: await git.lines(["diff", "--name-only", "--diff-filter=U"]),
    keptValues: json.flatMap(({ keptValues }) => keptValues),
    staleFiles,
  };
}
