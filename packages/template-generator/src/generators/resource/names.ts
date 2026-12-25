/** Every spelling of a resource's name that generated code needs. */
export interface ResourceNames {
  /** File names: `line-item`, `line-items`. */
  one: string;
  many: string;
  /** Variables: `lineItem`, `lineItems`. */
  camel: string;
  camelMany: string;
  /** Types and components: `LineItem`, `LineItems`. */
  pascal: string;
  pascalMany: string;
  /** The table and column names: `line_item`. */
  snake: string;
  /** Constants: `LINE_ITEM`. */
  constant: string;
  /** Text on screen: `Line item`, `line items`. */
  label: string;
  labelMany: string;
  lower: string;
  lowerMany: string;
}

/** `kebab-case`, `camelCase` and `snake_case` names as lower-case words. */
export function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/gu, "$1-$2")
    .toLowerCase()
    .split(/[-_\s]+/u)
    .filter(Boolean);
}

export function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export function camelCase(name: string): string {
  return words(name)
    .map((word, index) => (index === 0 ? word : capitalize(word)))
    .join("");
}

export function pascalCase(name: string): string {
  return words(name).map(capitalize).join("");
}

export function snakeCase(name: string): string {
  return words(name).join("_");
}

/** `dueDate` -> `Due date`. */
export function labelOf(name: string): string {
  return capitalize(words(name).join(" "));
}

/** The regular English plural; irregular nouns are passed with `--plural`. */
export function pluralize(name: string): string {
  if (/[^aeiou]y$/u.test(name)) return `${name.slice(0, -1)}ies`;
  if (/(?:s|x|z|ch|sh)$/u.test(name)) return `${name}es`;
  return `${name}s`;
}

export function resourceNames(name: string, plural?: string): ResourceNames {
  const one = words(name).join("-");
  const many = plural ? words(plural).join("-") : pluralize(one);
  const lower = one.replaceAll("-", " ");
  const lowerMany = many.replaceAll("-", " ");
  return {
    one,
    many,
    camel: camelCase(one),
    camelMany: camelCase(many),
    pascal: pascalCase(one),
    pascalMany: pascalCase(many),
    snake: snakeCase(one),
    constant: snakeCase(one).toUpperCase(),
    label: capitalize(lower),
    labelMany: capitalize(lowerMany),
    lower,
    lowerMany,
  };
}
