type JsonValue = string | number | boolean | null | JsonObject | JsonValue[];
export interface JsonObject {
  [key: string]: JsonValue | undefined;
}

/** One value both sides changed differently; the merge keeps `ours`. */
export interface JsonMergeConflict {
  path: string;
  ours: JsonValue | undefined;
  theirs: JsonValue | undefined;
}

export interface JsonMerge {
  value: JsonObject;
  conflicts: JsonMergeConflict[];
}

type Scalar = Exclude<JsonValue, JsonObject | JsonValue[]>;

function isObject(value: JsonValue | undefined): value is JsonObject {
  return value instanceof Object && !Array.isArray(value);
}

function isScalarList(value: JsonValue | undefined): value is Scalar[] {
  return Array.isArray(value) && value.every((item) => !(item instanceof Object));
}

const same = (a: JsonValue | undefined, b: JsonValue | undefined) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Package managers and formatters keep these maps sorted by name. */
const isSorted = (keys: string[]) =>
  keys.every((key, index) => index === 0 || keys[index - 1]!.localeCompare(key) <= 0);

/**
 * Merges by key what git merges by line: in a package.json, two sides that each add a
 * dependency touch neighbouring lines and would conflict for no reason.
 */
export function mergeJson(base: JsonObject, ours: JsonObject, theirs: JsonObject): JsonMerge {
  const conflicts: JsonMergeConflict[] = [];
  return { value: mergeObjects(base, ours, theirs, "", conflicts), conflicts };
}

function mergeObjects(
  base: JsonObject,
  ours: JsonObject,
  theirs: JsonObject,
  path: string,
  conflicts: JsonMergeConflict[],
): JsonObject {
  const merged = new Map<string, JsonValue>();
  for (const key of keysInOrder(ours, theirs)) {
    const at = path ? `${path}.${key}` : key;
    const value = mergeValues(base[key], ours[key], theirs[key], at, conflicts);
    if (value !== undefined) merged.set(key, value);
  }
  return Object.fromEntries(merged);
}

/** Our keys in our order, with their new ones sorted in, or after the key they follow. */
function keysInOrder(ours: JsonObject, theirs: JsonObject): string[] {
  const keys = Object.keys(ours);
  const known = new Set(keys);
  const added = Object.keys(theirs).filter((key) => !known.has(key));
  if (keys.length > 1 && isSorted(keys)) {
    return [...keys, ...added].sort((a, b) => a.localeCompare(b));
  }
  const theirKeys = Object.keys(theirs);
  for (const key of added) {
    const previous = theirKeys[theirKeys.indexOf(key) - 1];
    const index = previous === undefined ? 0 : keys.indexOf(previous) + 1;
    keys.splice(index, 0, key);
  }
  return keys;
}

function mergeValues(
  base: JsonValue | undefined,
  ours: JsonValue | undefined,
  theirs: JsonValue | undefined,
  path: string,
  conflicts: JsonMergeConflict[],
): JsonValue | undefined {
  if (same(ours, theirs) || same(base, theirs)) return ours;
  if (same(base, ours)) return theirs;
  if (isObject(ours) && isObject(theirs)) {
    return mergeObjects(isObject(base) ? base : {}, ours, theirs, path, conflicts);
  }
  if (isScalarList(ours) && isScalarList(theirs)) {
    const before = isScalarList(base) ? base : [];
    const removed = new Set(before.filter((item) => !theirs.includes(item)));
    const added = theirs.filter((item) => !before.includes(item) && !ours.includes(item));
    return [...ours.filter((item) => !removed.has(item)), ...added];
  }
  conflicts.push({ path, ours, theirs });
  return ours;
}

/** A JSON object without comments, or undefined: the caller leaves other files to git. */
export function parseJsonObject(content: string): JsonObject | undefined {
  try {
    const value = JSON.parse(content) as JsonValue;
    return isObject(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
