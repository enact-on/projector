import {
  type Node,
  type ObjectLiteralExpression,
  Project,
  type SourceFile,
  SyntaxKind,
} from "ts-morph";

/*
 * Adds a resource to files the project owns. People edit these files, so each change inserts
 * text where it belongs and leaves the rest as it was. A function returns undefined when the
 * file no longer has the code it looks for; the caller then says what to add by hand.
 */

const MAX_LINE = 100;

interface Insertion {
  at: number;
  /** Replaces the text up to here; an insertion otherwise. */
  to?: number;
  text: string;
}

function parse(source: string): SourceFile {
  return new Project({ useInMemoryFileSystem: true }).createSourceFile("file.tsx", source);
}

function apply(source: string, insertions: Insertion[]): string {
  return [...insertions]
    .sort((a, b) => b.at - a.at)
    .reduce(
      (text, { at, to = at, text: added }) => text.slice(0, at) + added + text.slice(to),
      source,
    );
}

function lineStart(source: string, position: number): number {
  return source.lastIndexOf("\n", position - 1) + 1;
}

function indentAt(source: string, position: number): string {
  return /^[ \t]*/u.exec(source.slice(lineStart(source, position)))?.[0] ?? "";
}

/** The end of `node`'s line when only a comma and a comment follow it there. */
function endOfItem(source: string, node: Node) {
  const rest = /^(,?)([ \t]*(?:\/\/[^\n]*)?)(?=\r?\n)/u.exec(source.slice(node.getEnd()));
  if (rest?.[1]) return { at: node.getEnd() + rest[0].length, comma: "" };
  return { at: node.getEnd(), comma: "," };
}

/** Adds `property` at the end of an object, in the style the object is written in. */
function addProperty(source: string, object: ObjectLiteralExpression, property: string): Insertion {
  const properties = object.getProperties();
  const last = properties.at(-1);
  const start = object.getStart();
  if (last && object.getStartLineNumber() !== properties[0]!.getStartLineNumber()) {
    const { at, comma } = endOfItem(source, last);
    return { at, text: `${comma}\n${indentAt(source, last.getStart())}${property},` };
  }

  const items = [...properties.map((node) => node.getText()), property];
  const inline = `{ ${items.join(", ")} }`;
  const lineEnd = source.indexOf("\n", object.getEnd());
  const before = start - lineStart(source, start);
  const after = (lineEnd === -1 ? source.length : lineEnd) - object.getEnd();
  if (before + inline.length + after <= MAX_LINE)
    return { at: start, to: object.getEnd(), text: inline };
  const indent = indentAt(source, start);
  const lines = items.map((item) => `${indent}  ${item},`).join("\n");
  return { at: start, to: object.getEnd(), text: `{\n${lines}\n${indent}}` };
}

function objectOf(node: Node | undefined): ObjectLiteralExpression | undefined {
  return (
    node?.asKind(SyntaxKind.ObjectLiteralExpression) ??
    node?.getFirstDescendantByKind(SyntaxKind.ObjectLiteralExpression)
  );
}

function hasProperty(object: ObjectLiteralExpression, name: string): boolean {
  return object.getProperty(name) !== undefined || object.getProperty(`"${name}"`) !== undefined;
}

/** Exports the schema file from packages/db/src/schema/index.ts. */
export function addSchemaExport(source: string, module: string): string {
  const line = `export * from "${module}";`;
  return source.includes(line) ? source : `${source.trimEnd()}\n${line}\n`;
}

/** Inserts an import where the sorted list of relative imports has it. */
function addImport(file: SourceFile, name: string, module: string): Insertion {
  const imports = file.getImportDeclarations();
  const text = `import { ${name} } from "${module}";`;
  const next = imports.find((node) => {
    const specifier = node.getModuleSpecifierValue();
    return specifier.startsWith("./") && specifier > module;
  });
  if (next) return { at: next.getStart(), text: `${text}\n` };
  const last = imports.at(-1);
  return last ? { at: last.getEnd(), text: `\n${text}` } : { at: 0, text: `${text}\n\n` };
}

/** Mounts a router in packages/api/src/routers/index.ts. */
export function addRouter(
  source: string,
  { key, router, module }: { key: string; router: string; module: string },
): string | undefined {
  const file = parse(source);
  const routes = file
    .getVariableDeclaration("appRouter")
    ?.getInitializerIfKind(SyntaxKind.ObjectLiteralExpression);
  if (!routes || hasProperty(routes, key)) return undefined;
  return apply(source, [
    addImport(file, router, module),
    addProperty(source, routes, `${key}: ${router}`),
  ]);
}

/** What each built-in organization role may do with a new resource. */
export const ROLE_ACTIONS = {
  owner: ["create", "update", "delete"],
  admin: ["create", "update", "delete"],
  member: ["create", "update"],
} as const;

const actionList = (actions: readonly string[]) =>
  `[${actions.map((action) => JSON.stringify(action)).join(", ")}]`;

/** Declares the resource's permissions and grants them in packages/auth/src/permissions.ts. */
export function addPermissions(source: string, resource: string): string | undefined {
  const file = parse(source);
  const statements = objectOf(file.getVariableDeclaration("organizationAc")?.getInitializer());
  const roles = file
    .getVariableDeclaration("organizationRoles")
    ?.getInitializerIfKind(SyntaxKind.ObjectLiteralExpression);
  if (!statements || !roles || hasProperty(statements, resource)) return undefined;

  const insertions = [
    addProperty(source, statements, `${resource}: ${actionList(ROLE_ACTIONS.owner)}`),
  ];
  for (const [role, actions] of Object.entries(ROLE_ACTIONS)) {
    const granted = objectOf(
      roles.getProperty(role)?.asKind(SyntaxKind.PropertyAssignment)?.getInitializer(),
    );
    if (!granted) return undefined;
    insertions.push(addProperty(source, granted, `${resource}: ${actionList(actions)}`));
  }
  return apply(source, insertions);
}

/** Pages the sidebar keeps last. */
const LAST_LINKS = ["/organization", "/settings"];

/** Links to the resource from the sidebar in components/app-shell.tsx. */
export function addNavigationLink(
  source: string,
  { href, label }: { href: string; label: string },
): string | undefined {
  const file = parse(source);
  const links = objectsIn(
    file
      .getDescendantsOfKind(SyntaxKind.VariableDeclaration)
      .find((declaration) => declaration.getName() === "links")
      ?.getInitializer(),
  );
  const icons = file.getImportDeclaration("lucide-react");
  if (links.length === 0 || !icons) return undefined;
  const hrefOf = (link: ObjectLiteralExpression) =>
    link
      .getProperty("href")
      ?.asKind(SyntaxKind.PropertyAssignment)
      ?.getInitializerIfKind(SyntaxKind.StringLiteral)
      ?.getLiteralValue();
  if (links.some((link) => hrefOf(link) === href)) return undefined;

  const link = `{ href: "${href}", label: ${label}, icon: List }`;
  const before = links.find((candidate) => LAST_LINKS.includes(hrefOf(candidate) ?? ""));
  const insertions: Insertion[] = [];
  if (before) {
    const indent = indentAt(source, before.getStart());
    insertions.push({ at: before.getStart(), text: `${link},\n${indent}` });
  } else {
    const { at, comma } = endOfItem(source, links.at(-1)!);
    const indent = indentAt(source, links.at(-1)!.getStart());
    insertions.push({ at, text: `${comma}\n${indent}${link},` });
  }

  const names = icons.getNamedImports().map((node) => node.getText());
  if (!names.includes("List")) {
    const all = [...names, "List"].sort((a, b) => a.localeCompare(b));
    const inline = `import { ${all.join(", ")} } from "lucide-react";`;
    insertions.push({
      at: icons.getStart(),
      to: icons.getEnd(),
      text:
        inline.length <= MAX_LINE
          ? inline
          : `import {\n${all.map((name) => `  ${name},`).join("\n")}\n} from "lucide-react";`,
    });
  }
  return apply(source, insertions);
}

function objectsIn(node: Node | undefined): ObjectLiteralExpression[] {
  const array =
    node?.asKind(SyntaxKind.ArrayLiteralExpression) ??
    node?.getFirstDescendantByKind(SyntaxKind.ArrayLiteralExpression);
  return (array?.getElements() ?? []).flatMap(
    (element) => element.asKind(SyntaxKind.ObjectLiteralExpression) ?? [],
  );
}

/** Adds messages to a catalog whose keys are the source text. */
export function addMessages(catalog: string, messages: readonly string[]): string {
  const entries = JSON.parse(catalog) as Record<string, string>;
  for (const message of messages) entries[message] ??= message;
  return `${JSON.stringify(entries, null, 2)}\n`;
}
