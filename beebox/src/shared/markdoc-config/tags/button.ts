/**
 * `{% button %}` — an action in a card body (plan:card-action-buttons).
 *
 * `{% button %}Next{% /button %}` renders a button whose press sends "Next" to
 * the chat beside the card, marked as coming from that card. An optional
 * `message` sends more than the label says (`{% button message="I finished the
 * stoichiometry section" %}Done{% /button %}`); the person sees that text on
 * hover and in the transcript, the same text the agent receives.
 *
 * A button sends once: a second press does nothing. `repeat=true` makes each
 * press send again, for a button that logs something each time ("I drank a
 * glass of water").
 *
 * The label renders as plain text, not as its Markdown children: a link inside
 * a button must not navigate, and the published page shows the same words.
 *
 * `index` is the button's document-order occurrence within one transform pass,
 * so two same-worded buttons in one card stay separate in the client's
 * pressed set. Markdoc's `transform` merges its options into one fresh config
 * object per call and hands that same object to every node, so a counter keyed
 * by the config object counts within one pass.
 */

import Markdoc from "@markdoc/markdoc";
import type { Config, Node, Schema, ValidationError } from "@markdoc/markdoc";

// eslint-disable-next-line import-x/no-named-as-default-member -- named import fails under Node ESM; default-member access is the runtime-correct form for this CJS module
const { Tag } = Markdoc;

/**
 * The label's words: text and inline code content; markup keeps only its
 * words; breaks become spaces. Math keeps its TeX with delimiters, as a
 * heading's slug text does (`heading-ids.ts`), so `$x^2$` and `$2x$` stay
 * different answers. `redacted` content is left out: the label is plain text
 * that reaches published pages, which omit it.
 */
export function buttonLabelText(nodes: readonly Node[]): string {
  const parts: string[] = [];
  const walk = (list: readonly Node[]): void => {
    for (const node of list) {
      if (node.type === "tag" && node.tag === "redacted") continue;
      if (node.type === "tag" && node.tag === "math") {
        const tex: unknown = node.attributes["tex"];
        const delimiter = node.attributes["display"] === true ? "$$" : "$";
        if (typeof tex === "string") parts.push(`${delimiter}${tex}${delimiter}`);
        continue;
      }
      if (node.type === "text" || node.type === "code") {
        const content = node.attributes["content"];
        if (typeof content === "string") parts.push(content);
      } else if (node.type === "softbreak" || node.type === "hardbreak") {
        parts.push(" ");
      } else {
        walk(node.children);
        // A block (a paragraph of a block button) ends with a space, so
        // "First" and "Second" in two paragraphs do not join.
        if (!node.inline) parts.push(" ");
      }
    }
  };
  walk(nodes);
  return parts.join("").replace(/\s+/g, " ").trim();
}

/** What a press sends: the trimmed `message`, else the label. */
function sentText(node: Node, label: string): string {
  const message = node.attributes["message"];
  return typeof message === "string" ? message.trim() : label;
}

const occurrences = new WeakMap<Config, number>();

export const button: Schema = {
  attributes: {
    message: { type: String },
    repeat: { type: Boolean },
  },
  validate(node): ValidationError[] {
    const errors: ValidationError[] = [];
    if (buttonLabelText(node.children) === "") {
      errors.push({ id: "button-empty", level: "error", message: "{% button %} needs a label: {% button %}Next{% /button %}" });
    }
    const message = node.attributes["message"];
    if (typeof message === "string" && message.trim() === "") {
      errors.push({ id: "button-blank-message", level: "error", message: "{% button %} message= is blank; remove it to send the label" });
    }
    return errors;
  },
  transform(node, config) {
    const index = occurrences.get(config) ?? 0;
    occurrences.set(config, index + 1);
    const label = buttonLabelText(node.children);
    const repeat = node.attributes["repeat"] === true;
    return new Tag("CardButton", { label, text: sentText(node, label), index, block: !node.inline, ...(repeat ? { repeat } : {}) }, []);
  },
};
