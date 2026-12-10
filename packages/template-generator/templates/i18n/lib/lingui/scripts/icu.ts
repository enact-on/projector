/**
 * ICU MessageFormat subset analysis shared by the Lingui `i18n:*` scripts.
 *
 * `i18n:export` must fail loudly when a message uses constructs outside the
 * exported ICU subset, and `i18n:apply` must reject translations whose
 * argument sets differ from the source. Both use the analyzer here.
 */

const SUPPORTED_TYPES = new Set(["plural", "selectordinal", "select", "number", "date", "time"]);

const IDENTIFIER = /[A-Za-z0-9_$@.-]/u;
const KEY = /[A-Za-z0-9_=+-]/u;
const WHITESPACE = /\s/u;
type ChoiceType = "plural" | "selectordinal" | "select";
const CHOICE_TYPES: ReadonlyMap<string, ChoiceType> = new Map<string, ChoiceType>([
  ["plural", "plural"],
  ["selectordinal", "selectordinal"],
  ["select", "select"],
]);

export interface IcuArgument {
  name: string;
  type: "argument" | "plural" | "selectordinal" | "select" | "format";
  categories: string[];
}

export interface IcuAnalysis {
  arguments: IcuArgument[];
  issues: string[];
}

interface ScanState {
  text: string;
  index: number;
  depth: number;
  pluralDepth: number;
  issues: string[];
}

function scanIdentifier(state: ScanState): string {
  let value = "";
  while (state.index < state.text.length) {
    const character = state.text[state.index] ?? "";
    if (!IDENTIFIER.test(character)) break;
    value += character;
    state.index += 1;
  }
  return value;
}

function skipWhitespace(state: ScanState): void {
  while (state.index < state.text.length && WHITESPACE.test(state.text[state.index] ?? "")) {
    state.index += 1;
  }
}

function scanKey(state: ScanState): string {
  let value = "";
  while (state.index < state.text.length) {
    const character = state.text[state.index] ?? "";
    if (!KEY.test(character)) break;
    value += character;
    state.index += 1;
  }
  return value;
}

/** Scans one nested `{...}` message body. */
function scanNested(state: ScanState, argumentsList: IcuArgument[]): void {
  state.index += 1;
  state.depth += 1;
  scanMessage(state, true, argumentsList);
  state.depth -= 1;
}

/** Scans the `key {message}` pairs of a plural, selectordinal or select argument. */
function scanChoices(state: ScanState, argumentsList: IcuArgument[]): string[] {
  const categories: string[] = [];
  while (state.index < state.text.length) {
    skipWhitespace(state);
    const current = state.text[state.index] ?? "";
    if (current === "}") {
      state.index += 1;
      break;
    }
    if (current === "{") {
      state.issues.push('Expected a category key before "{".');
      scanNested(state, argumentsList);
      continue;
    }
    const category = scanKey(state);
    if (!category) {
      state.index += 1;
      continue;
    }
    categories.push(category);
    skipWhitespace(state);
    if ((state.text[state.index] ?? "") === "{") scanNested(state, argumentsList);
  }
  return categories;
}

/** Skips a format argument's style (`number`, `date`, `time`): it holds no message. */
function skipFormatStyle(state: ScanState): void {
  let braces = 0;
  for (; state.index < state.text.length; state.index += 1) {
    const inner = state.text[state.index] ?? "";
    if (inner === "{") braces += 1;
    else if (inner === "}") {
      braces -= 1;
      if (braces < 0) {
        state.index += 1;
        break;
      }
    }
  }
}

/** Scans one argument after its opening `{`. */
function scanArgument(state: ScanState, argumentsList: IcuArgument[]): void {
  skipWhitespace(state);
  const name = scanIdentifier(state);
  skipWhitespace(state);

  const next = state.text[state.index] ?? "";
  if (next === "}") {
    state.index += 1;
    if (name) argumentsList.push({ name, type: "argument", categories: [] });
    else state.issues.push("Empty argument name.");
    return;
  }
  if (next !== ",") {
    state.issues.push(`Invalid argument syntax near "${name || "{"}".`);
    state.index += 1;
    return;
  }
  state.index += 1;
  skipWhitespace(state);
  const type = scanIdentifier(state);
  skipWhitespace(state);

  if (!SUPPORTED_TYPES.has(type)) {
    state.issues.push(`Unsupported argument type "${type}" in "{${name}, ${type}".`);
  }

  const choiceType = CHOICE_TYPES.get(type);
  if (!choiceType) {
    skipFormatStyle(state);
    if (name) argumentsList.push({ name, type: "format", categories: [] });
    return;
  }
  const counts = choiceType === "select" ? 0 : 1;
  state.pluralDepth += counts;
  const categories = scanChoices(state, argumentsList);
  state.pluralDepth -= counts;
  if (name) argumentsList.push({ name, type: choiceType, categories: [...categories].sort() });
  else state.issues.push("Missing argument name.");
}

function scanMessage(state: ScanState, untilBrace: boolean, argumentsList: IcuArgument[]): void {
  while (state.index < state.text.length) {
    const character = state.text[state.index] ?? "";
    state.index += 1;
    if (character === "}") {
      if (untilBrace) return;
      state.issues.push('Unexpected "}".');
    } else if (character === "#" && state.pluralDepth === 0) {
      state.issues.push('"#" is only supported inside plural arguments.');
    } else if (character === "{") {
      scanArgument(state, argumentsList);
    }
  }

  if (untilBrace) state.issues.push('Missing closing "}".');
}

export function analyzeIcu(message: string): IcuAnalysis {
  const state: ScanState = { text: message, index: 0, depth: 0, pluralDepth: 0, issues: [] };
  const argumentsList: IcuArgument[] = [];
  scanMessage(state, false, argumentsList);
  return { arguments: argumentsList, issues: state.issues };
}

/** Returns the list of problems that keep a message out of the supported ICU subset. */
export function validateIcuSubset(message: string): string[] {
  return analyzeIcu(message).issues;
}

/**
 * Canonical, comparable form of a message's argument set. Two messages with
 * the same signature accept exactly the same values, so `i18n:apply` compares
 * the source signature with the translation signature.
 */
export function icuSignature(message: string): string {
  return analyzeIcu(message)
    .arguments.map((argument) =>
      argument.type === "argument" || argument.type === "format"
        ? argument.name
        : `${argument.name}:${argument.type}[${argument.categories.join(",")}]`,
    )
    .sort()
    .join("|");
}

/** The names `i18n:pending` hands to translators so they can keep placeholders intact. */
export function icuPlaceholders(message: string): string[] {
  return [...new Set(analyzeIcu(message).arguments.map((argument) => argument.name))].sort();
}
