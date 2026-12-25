import { camelCase, labelOf, snakeCase, words } from "./names";

export const RESOURCE_FIELD_TYPES = [
  "string",
  "text",
  "integer",
  "decimal",
  "boolean",
  "date",
] as const;
type PlainFieldType = (typeof RESOURCE_FIELD_TYPES)[number];

export interface ResourceField {
  /** The property name: `dueDate`. */
  name: string;
  /** The column: `due_date`. */
  column: string;
  /** Text on screen: `Due date`. */
  label: string;
  type: PlainFieldType | "enum";
  optional: boolean;
  /** An enum's values, in order; the first is the default. */
  values: string[];
}

export const FIELD_SYNTAX =
  'Write fields as name:type, such as title:string, dueDate:date or status:draft/sent/paid. Types: string, text, integer, decimal, boolean, date, or the values of a choice separated by "/". Add :optional to a field that may be empty.';

/** Columns every resource has. */
const RESERVED_FIELDS = new Set([
  "id",
  "organizationId",
  "createdById",
  "createdBy",
  "createdAt",
  "updatedAt",
]);
const FIELD_NAME = /^[a-z][A-Za-z0-9_-]*$/u;
const ENUM_VALUE = /^[a-z][a-z0-9_-]*$/u;

/** Names that cannot be a variable, so neither a field nor a resource. */
export const RESERVED_WORDS = new Set(
  "await break case catch class const continue debugger default delete do else enum export extends false finally for function if implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof undefined var void while with yield".split(
    " ",
  ),
);

function isPlainType(type: string): type is PlainFieldType {
  return RESOURCE_FIELD_TYPES.some((known) => known === type);
}

function parseField(spec: string): ResourceField {
  const [rawName = "", type = "string", ...flags] = spec.split(":");
  const problem = (message: string) => new Error(`Field "${spec}": ${message} ${FIELD_SYNTAX}`);

  const name = camelCase(rawName);
  if (!FIELD_NAME.test(rawName)) throw problem("the name must start with a lower-case letter.");
  if (RESERVED_WORDS.has(name)) throw problem(`"${name}" is a reserved word.`);
  if (RESERVED_FIELDS.has(name)) throw problem(`every resource already has "${name}".`);
  const optional = flags.includes("optional");
  if (flags.length > (optional ? 1 : 0)) throw problem("unknown option.");

  const field = { name, column: snakeCase(name), label: labelOf(name), optional };
  if (isPlainType(type)) {
    if (optional && type === "boolean") throw problem("a boolean is never empty.");
    return { ...field, type, values: [] };
  }
  const values = type.split("/");
  if (values.length < 2) throw problem(`unknown type "${type}".`);
  if (!values.every((value) => ENUM_VALUE.test(value))) {
    throw problem("choices use lower-case letters, digits, - and _.");
  }
  if (new Set(values).size !== values.length) throw problem("a choice is listed twice.");
  if (optional) throw problem("a choice always has a value; add one such as none.");
  return { ...field, type: "enum", values };
}

export function parseFields(specs: readonly string[]): ResourceField[] {
  const fields = (specs.length > 0 ? specs : ["name:string", "description:text:optional"]).map(
    parseField,
  );
  const seen = new Set<string>();
  for (const { name } of fields) {
    if (seen.has(name)) throw new Error(`Field "${name}" is listed twice.`);
    seen.add(name);
  }
  if (!fields.some(({ type, optional }) => type === "string" && !optional)) {
    throw new Error(
      `A resource needs a required string field, which names it in lists, such as title:string. ${FIELD_SYNTAX}`,
    );
  }
  return fields;
}

/** `in-progress` -> `In progress`. */
export function choiceLabel(value: string): string {
  return labelOf(words(value).join(" "));
}
