import type { ProjectConfig } from "@better-t-stack/types";

import { messageExpression, messageText, translatesByText } from "../../core/message-helpers";
import { choiceLabel, type ResourceField } from "./fields";
import { pascalCase, type ResourceNames } from "./names";

/*
 * The parts of a resource's files that depend on its fields. The templates in
 * templates/resource hold everything else, and the formatter lays the result out.
 */

type I18nConfig = Pick<ProjectConfig, "i18n">;

export interface ChoiceNames {
  field: string;
  /** `INVOICE_STATUSES`-style constant and its type. */
  constant: string;
  type: string;
  labels: string;
}

/** Largest value of the numeric(12, 2) column a decimal field gets. */
const DECIMAL_MAX = "9_999_999_999.99";

export function choiceNames(field: ResourceField, names: ResourceNames): ChoiceNames {
  const constant = `${names.constant}_${field.column.toUpperCase()}`;
  return {
    field: field.name,
    constant: `${constant}_VALUES`,
    type: `${names.pascal}${pascalCase(field.name)}`,
    labels: `${field.column.toUpperCase()}_LABELS`,
  };
}

const isChoice = (field: ResourceField) => field.type === "enum";

function columnType(field: ResourceField, names: ResourceNames): string {
  const column = JSON.stringify(field.column);
  const required = field.optional ? "" : ".notNull()";
  switch (field.type) {
    case "string":
    case "text":
      return `text(${column}).notNull()${field.optional ? '.default("")' : ""}`;
    case "integer":
      return `integer(${column})${required}`;
    case "decimal":
      return `numeric(${column}, { precision: 12, scale: 2, mode: "number" })${required}`;
    case "boolean":
      return `boolean(${column}).notNull().default(false)`;
    case "date":
      return `date(${column}, { mode: "string" })${required}`;
    case "enum":
      return `text(${column}, { enum: ${choiceNames(field, names).constant} }).notNull().default(${JSON.stringify(field.values[0])})`;
  }
}

const COLUMN_IMPORTS = {
  string: "text",
  text: "text",
  integer: "integer",
  decimal: "numeric",
  boolean: "boolean",
  date: "date",
  enum: "text",
} as const satisfies Record<ResourceField["type"], string>;

function zodType(field: ResourceField, names: ResourceNames): string {
  const orNull = field.optional ? ".nullable()" : "";
  const notEmpty = field.optional ? "" : ".min(1)";
  switch (field.type) {
    case "string":
      return `z.string().trim()${notEmpty}.max(200)`;
    case "text":
      return `z.string().trim()${notEmpty}.max(5000)`;
    case "integer":
      return `z.int32()${orNull}`;
    case "decimal":
      return `z.number().multipleOf(0.01).min(-${DECIMAL_MAX}).max(${DECIMAL_MAX})${orNull}`;
    case "boolean":
      return "z.boolean()";
    case "date":
      return `z.iso.date()${orNull}`;
    case "enum":
      return `z.enum(${choiceNames(field, names).constant})`;
  }
}

/** What the create form starts with. NaN is an empty number input, which the schema refuses. */
function emptyValue(field: ResourceField): string {
  switch (field.type) {
    case "string":
    case "text":
      return '""';
    case "integer":
    case "decimal":
      return field.optional ? "null" : "Number.NaN";
    case "boolean":
      return "false";
    case "date":
      return field.optional ? "null" : '""';
    case "enum":
      return JSON.stringify(field.values[0]);
  }
}

/** A valid value for the generated test. */
function sampleValue(field: ResourceField): string {
  switch (field.type) {
    case "string":
    case "text":
      return JSON.stringify(`Sample ${field.label.toLowerCase()}`);
    case "integer":
      return "3";
    case "decimal":
      return "12.5";
    case "boolean":
      return "true";
    case "date":
      return '"2030-01-31"';
    case "enum":
      return JSON.stringify(field.values.at(-1));
  }
}

function invalidMessage(field: ResourceField): string {
  if (field.type === "integer") return "Enter a whole number.";
  if (field.type === "decimal") return "Enter a number with at most two decimals.";
  if (field.type === "date") return "Enter a date.";
  return "Enter a value.";
}

function inputProps(field: ResourceField): string {
  const change = (value: string) => `onChange={(event) => field.handleChange(${value})}`;
  if (field.type === "integer" || field.type === "decimal") {
    const step = field.type === "integer" ? "1" : "0.01";
    return field.optional
      ? `type="number" step="${step}" value={field.state.value ?? ""} ${change('event.target.value === "" ? null : event.target.valueAsNumber')}`
      : `type="number" step="${step}" value={Number.isNaN(field.state.value) ? "" : field.state.value} ${change("event.target.valueAsNumber")}`;
  }
  if (field.type === "date") {
    return field.optional
      ? `type="date" value={field.state.value ?? ""} ${change("event.target.value || null")}`
      : `type="date" value={field.state.value} ${change("event.target.value")}`;
  }
  const max = field.type === "text" ? 5000 : 200;
  return `maxLength={${max}} value={field.state.value} ${change("event.target.value")}`;
}

/** One `<form.Field>` of the create and edit form. */
function formField(field: ResourceField, names: ResourceNames, config: I18nConfig): string {
  const label = messageText(field.label, config);
  const id = `\`\${id}-${field.name}\``;
  if (field.type === "boolean") {
    return `<form.Field name="${field.name}">
      {(field) => (
        <div className="flex items-center gap-2">
          <input
            id={${id}}
            type="checkbox"
            name={field.name}
            className="size-4 accent-primary"
            checked={field.state.value}
            onBlur={field.handleBlur}
            onChange={(event) => field.handleChange(event.target.checked)}
          />
          <Label htmlFor={${id}}>${label}</Label>
        </div>
      )}
    </form.Field>`;
  }
  if (field.type === "enum") {
    const choice = choiceNames(field, names);
    const labels = translatesByText(config) ? `labels.${field.name}` : choice.labels;
    return `<form.Field name="${field.name}">
      {(field) => (
        <div className="space-y-2">
          <Label htmlFor={${id}}>${label}</Label>
          <select
            id={${id}}
            name={field.name}
            className="block h-8 rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
            value={field.state.value}
            onBlur={field.handleBlur}
            onChange={(event) => field.handleChange(event.target.value as ${choice.type})}
          >
            {${choice.constant}.map((value) => (
              <option key={value} value={value}>
                {${labels}[value]}
              </option>
            ))}
          </select>
        </div>
      )}
    </form.Field>`;
  }
  const control = field.type === "text" ? "Textarea" : "Input";
  return `<form.Field name="${field.name}">
    {(field) => {
      const invalid = field.state.meta.errors.length > 0;
      return (
        <div className="space-y-2">
          <Label htmlFor={${id}}>${label}</Label>
          <${control}
            id={${id}}
            name={field.name}
            ${field.type === "text" ? "rows={5}" : ""}
            ${inputProps(field)}
            aria-invalid={invalid}
            aria-describedby={invalid ? \`\${id}-${field.name}-error\` : undefined}
            onBlur={field.handleBlur}
          />
          {invalid ? (
            <p id={\`\${id}-${field.name}-error\`} className="text-sm text-destructive">
              ${messageText(invalidMessage(field), config)}
            </p>
          ) : null}
        </div>
      );
    }}
  </form.Field>`;
}

function cellValue(field: ResourceField, names: ResourceNames, config: I18nConfig): string {
  const translated = translatesByText(config);
  const value = `row.${field.name}`;
  const orDash = (code: string) => (field.optional ? `${value} === null ? "–" : ${code}` : code);
  switch (field.type) {
    case "integer":
    case "decimal": {
      const digits = field.type === "decimal" ? ", { minimumFractionDigits: 2 }" : "";
      return orDash(
        translated
          ? `format.number(${value}${digits})`
          : `${field.type === "decimal" ? "DECIMAL_FORMAT" : "NUMBER_FORMAT"}.format(${value})`,
      );
    }
    case "boolean":
      return `${value} ? ${messageExpression("Yes", config)} : ${messageExpression("No", config)}`;
    case "date":
      return orDash(
        translated
          ? `format.date(new Date(\`\${${value}}T00:00:00\`))`
          : `DATE_FORMAT.format(new Date(\`\${${value}}T00:00:00\`))`,
      );
    case "enum":
      return translated
        ? `labels.${field.name}[${value}]`
        : `${choiceNames(field, names).labels}[${value}]`;
    default:
      return value;
  }
}

/**
 * Columns besides the title that fit in the list: choices first, then required fields. Long text
 * stays on the detail page.
 */
const LIST_COLUMNS = 4;

export function resourceCode(fields: ResourceField[], names: ResourceNames, config: I18nConfig) {
  const title = fields.find(({ type, optional }) => type === "string" && !optional)!;
  const choices = fields.filter(isChoice).map((field) => ({
    ...choiceNames(field, names),
    values: JSON.stringify(field.values),
    record: field.values
      .map((value) => `${JSON.stringify(value)}: ${messageExpression(choiceLabel(value), config)}`)
      .join(", "),
  }));
  const inList = fields.filter((field) => field !== title && field.type !== "text");
  const importance = (field: ResourceField) => (isChoice(field) ? 0 : field.optional ? 2 : 1);
  const shown = new Set(
    [...inList].sort((a, b) => importance(a) - importance(b)).slice(0, LIST_COLUMNS),
  );
  const columns = inList.filter((field) => shown.has(field));
  const has = (...types: ResourceField["type"][]) =>
    fields.some(({ type }) => types.includes(type));
  const listed = (type: ResourceField["type"]) => columns.some((field) => field.type === type);
  const imports = new Set(["text", "timestamp", ...fields.map(({ type }) => COLUMN_IMPORTS[type])]);

  return {
    title: title.name,
    choices,
    columnImports: [...imports].sort().join(", "),
    columns: fields.map((field) => `${field.name}: ${columnType(field, names)},`).join("\n"),
    zodFields: fields.map((field) => `${field.name}: ${zodType(field, names)},`).join("\n"),
    emptyValues: fields.map((field) => `${field.name}: ${emptyValue(field)}`).join(", "),
    initialValues: fields.map(({ name }) => `${name}: values.${name}`).join(", "),
    sampleValues: fields.map((field) => `${field.name}: ${sampleValue(field)}`).join(", "),
    formFields: fields.map((field) => formField(field, names, config)).join("\n\n"),
    searched: fields
      .filter(({ type }) => type === "string" || type === "text")
      .map(({ name }) => `ilike(${names.camel}.${name}, containsPattern(search))`),
    headers: columns
      .map(
        (field) =>
          `<TableHead className="hidden sm:table-cell">${messageText(field.label, config)}</TableHead>`,
      )
      .join("\n"),
    cells: columns
      .map(
        (field) =>
          `<TableCell className="hidden sm:table-cell">{${cellValue(field, names, config)}}</TableCell>`,
      )
      .join("\n"),
    hasTextarea: has("text"),
    hasEmptyNumber: fields.some(
      ({ type, optional }) => !optional && (type === "integer" || type === "decimal"),
    ),
    listedLabels: columns.filter(isChoice).map((field) => choiceNames(field, names).labels),
    listsChoices: listed("enum"),
    listsIntegers: listed("integer"),
    listsDecimals: listed("decimal"),
  };
}

/** Sentences the screens show, in one place so every template says the same. */
export function resourceText(names: ResourceNames) {
  const { label, labelMany, lower, lowerMany } = names;
  return {
    many: labelMany,
    new: `New ${lower}`,
    create: `Create ${lower}`,
    created: `${label} created`,
    saved: `${label} saved`,
    deleted: `${label} deleted`,
    notSaved: `The ${lower} could not be saved.`,
    notDeleted: `The ${lower} could not be deleted.`,
    delete: `Delete ${lower}`,
    missing: `This ${lower} does not exist, or you cannot see it.`,
    back: `Back to ${lowerMany}`,
    search: `Search ${lowerMany}`,
    notLoaded: `The ${lowerMany} could not be loaded. Try again in a moment.`,
    noMatch: `No ${lowerMany} match`,
    none: `No ${lowerMany} yet`,
    noneHint: `${labelMany} you create appear here for your whole organization.`,
  };
}
