/**
 * ESLint rule: no Tailwind `text-[<n>px]` font sizes in className strings.
 *
 * A pixel font size ignores the browser's default font size, so a person who
 * raised it for readability gets no larger text. Write the same size in rem
 * (`text-[11px]` -> `text-[0.6875rem]`, which is px / 16 to at most four
 * decimals) or use a theme size. A `/leading` suffix (`text-[11px]/4`) is
 * reported too. From the `typography` guide in GoogleChrome/modern-web-guidance
 * (Apache-2.0).
 *
 * Tailwind-specific, so it is not in the shared preset: a project that uses
 * Tailwind turns it on in its own config.
 *
 * Checks string literals and template literal text inside a `className`
 * attribute, including those nested in `cn(...)` calls and conditionals. Class
 * names built elsewhere (a const, another prop) are not checked.
 */

import type { Rule } from "eslint";
import { classNameStrings, utility } from "./lib/class-name-strings.ts";

const BANNED = /^!?text-\[(\d+(?:\.\d+)?)px](?:\/.+)?$/;

function remValue(px: string): string {
  return `${Number((Number(px) / 16).toFixed(4))}rem`;
}

function bannedIn(text: string): { name: string; fix: string } | null {
  for (const token of text.split(/\s+/)) {
    const name = utility(token);
    const match = BANNED.exec(name);
    if (match?.[1] !== undefined) return { name: name.replace(/^!/, ""), fix: `text-[${remValue(match[1])}]` };
  }
  return null;
}

const rule: Rule.RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description: "Ban Tailwind text-[<n>px] font sizes in className strings",
    },
    schema: [],
    messages: {
      pxFontSize:
        "`{{name}}` is a pixel font size, which ignores the browser's default font size. Use rem (px / 16): `{{fix}}`.",
    },
  },
  create(context) {
    return classNameStrings((node, text) => {
      const found = bannedIn(text);
      if (found === null) return;
      context.report({ node, messageId: "pxFontSize", data: found });
    });
  },
};

export default rule;
