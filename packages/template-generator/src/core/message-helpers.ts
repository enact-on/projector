import type { ProjectConfig } from "@better-t-stack/types";
import Handlebars, { type HelperOptions } from "handlebars";

/*
 * User-facing text in templates. Write the English once; the project gets a translation call
 * when its i18n library looks messages up by their text (i18next), and a plain string
 * otherwise. The component needs `const { t } = useTranslation();` in that case.
 *
 *   {{msg "Projects"}}      -> t("Projects")    or "Projects"   (an expression)
 *   {{msgText "Projects"}}  -> {t("Projects")}  or Projects     (JSX children)
 *
 * `{{name}}` in the text is filled from a variable of that name in scope.
 */
const PLACEHOLDER = /\{\{(\w+)\}\}/gu;

/** Whether translation calls use the English text as the key. */
export function translatesByText(config: Pick<ProjectConfig, "i18n">): boolean {
  return config.i18n === "i18next";
}

/** A message as an expression: `t("Text")` or `"Text"`. */
export function messageExpression(text: string, config: Pick<ProjectConfig, "i18n">): string {
  const names = [...text.matchAll(PLACEHOLDER)].map((match) => match[1]!);
  if (translatesByText(config)) {
    const values = names.length > 0 ? `, { ${names.join(", ")} }` : "";
    return `t(${JSON.stringify(text)}${values})`;
  }
  if (names.length === 0) return JSON.stringify(text);
  return `\`${text.replace(PLACEHOLDER, (_match, name: string) => `\${${name}}`)}\``;
}

/** A message as JSX children: `{t("Text")}` or `Text`. */
export function messageText(text: string, config: Pick<ProjectConfig, "i18n">): string {
  const isPlain = !translatesByText(config) && !text.includes("{{");
  return isPlain ? text : `{${messageExpression(text, config)}}`;
}

export function registerMessageHelpers(): void {
  const register = (name: string, render: typeof messageExpression) =>
    Handlebars.registerHelper(name, (text: string, options: HelperOptions) => {
      const config = options.data.root as ProjectConfig;
      return new Handlebars.SafeString(render(text, config));
    });
  register("msg", messageExpression);
  register("msgText", messageText);
}
