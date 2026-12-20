/**
 * ESLint rule: no Tailwind `h-screen`, `min-h-screen`, `max-h-screen` in
 * className strings.
 *
 * Those utilities are `100vh`, which on mobile Safari is the height with the
 * address bar hidden, so a page sized to it overshoots the visible area. Use
 * the dynamic-viewport forms (`h-dvh`, `min-h-dvh`, `max-h-dvh`). The
 * arbitrary spellings `h-[100vh]`, `min-h-[100vh]` and `max-h-[100vh]` are
 * reported too. From the `responsive-design` guide in
 * GoogleChrome/modern-web-guidance (Apache-2.0).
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

const BANNED = /^!?(?:min-|max-)?h-(?:screen|\[100vh])$/;

function bannedIn(text: string): string | null {
  for (const token of text.split(/\s+/)) {
    const name = utility(token);
    if (BANNED.test(name)) return name.replace(/^!/, "");
  }
  return null;
}

const rule: Rule.RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description: "Ban Tailwind h-screen / min-h-screen / max-h-screen (100vh) in className strings",
    },
    schema: [],
    messages: {
      viewportHeight:
        "`{{name}}` is 100vh, which overshoots on mobile Safari. Use the dynamic-viewport form (`{{name}}` -> `{{fix}}`).",
    },
  },
  create(context) {
    return classNameStrings((node, text) => {
      const name = bannedIn(text);
      if (name === null) return;
      context.report({ node, messageId: "viewportHeight", data: { name, fix: name.replace(/screen|\[100vh]/, "dvh") } });
    });
  },
};

export default rule;
