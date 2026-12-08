// Runs dependency-cruiser in each app and package, with that workspace's own tsconfig
// (for path aliases such as `@/`) and package.json (for declared dependencies).
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const config = join(root, ".dependency-cruiser.cjs");
const cruiserDir = join(root, "node_modules", "dependency-cruiser");
const manifest = JSON.parse(readFileSync(join(cruiserDir, "package.json"), "utf8"));
const depcruise = join(cruiserDir, manifest.bin.depcruise);
const SOURCE_DIRS = ["src", "app", "components", "lib", "utils", "hooks", "contexts", "server"];

let failed = false;
for (const group of ["apps", "packages"]) {
  const groupDir = join(root, group);
  if (!existsSync(groupDir)) continue;
  for (const entry of readdirSync(groupDir, { withFileTypes: true })) {
    const dir = join(groupDir, entry.name);
    if (!entry.isDirectory() || !existsSync(join(dir, "package.json"))) continue;
    const sources = SOURCE_DIRS.filter((name) => existsSync(join(dir, name)));
    if (sources.length === 0) continue;

    const args = [...sources, "--config", relative(dir, config), "--output-type", "err"];
    if (existsSync(join(dir, "tsconfig.json"))) args.push("--ts-config", "tsconfig.json");

    console.log(`\n${group}/${entry.name}`);
    const result = spawnSync(process.execPath, [depcruise, ...args], {
      cwd: dir,
      stdio: "inherit",
      env: {
        ...process.env,
        DEPCRUISE_BUNDLED: group === "apps" && entry.name !== "server" ? "1" : "0",
      },
    });
    if (result.status !== 0) failed = true;
  }
}

process.exit(failed ? 1 : 0);
