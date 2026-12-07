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
 * `action="log"` (Track G) records the press in the chat's activity log
 * instead of sending a message: kind `pressed`, `{ button: label, data }` as
 * its activity, with the author's structured `data={…}`. Cards render
 * without validating, so the transform runs the same checks as `validate`
 * and renders a button with a problem inert, never as a send.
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
import { isRecord } from "../../is-record.js";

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

/** A log button's label is short; the label and data together fit one activity log line with room for its stamps. */
const MAX_LOG_LABEL_CHARS = 200;
const MAX_LOG_BYTES = 3000;

/** What a log press records as the entry's `activity`. */
export function logActivityOf(label: string, data: Record<string, unknown> | undefined): Record<string, unknown> {
  return data === undefined ? { button: label } : { button: label, data };
}

function dataOf(node: Node): Record<string, unknown> | undefined {
  const data: unknown = node.attributes["data"];
  return isRecord(data) ? data : undefined;
}

/** Every problem with one button, for `validate` and for the transform, which renders a button with any problem inert. */
function buttonProblems(node: Node, label: string): ValidationError[] {
  const errors: ValidationError[] = [];
  const problem = (id: string, message: string) => { errors.push({ id, level: "error", message }); };
  if (label === "") problem("button-empty", "{% button %} needs a label: {% button %}Next{% /button %}");
  const message: unknown = node.attributes["message"];
  if (typeof message === "string" && message.trim() === "") problem("button-blank-message", "{% button %} message= is blank; remove it to send the label");
  const repeat: unknown = node.attributes["repeat"];
  if (repeat !== undefined && typeof repeat !== "boolean") problem("button-repeat", "{% button %} repeat= is true or false, unquoted: repeat=true");
  if (message !== undefined && typeof message !== "string") problem("button-message", '{% button %} message= is quoted text: message="I finished"');
  const action: unknown = node.attributes["action"];
  if (action !== undefined && action !== "send" && action !== "log") problem("button-action", '{% button %} action= is "send" (the default) or "log"');
  const log = action === "log";
  if (log && message !== undefined) problem("button-message-on-log", '{% button action="log" %} records data=, not message=');
  if (!log && node.attributes["data"] !== undefined) problem("button-data-on-send", '{% button %} data= needs action="log"; a sent button uses message=');
  if (log && node.attributes["data"] !== undefined && dataOf(node) === undefined) problem("button-data", "{% button %} data= is an object: data={event: \"drink\", ml: 250}");
  if (log && (label.length > MAX_LOG_LABEL_CHARS || new TextEncoder().encode(JSON.stringify(logActivityOf(label, dataOf(node)))).length > MAX_LOG_BYTES)) {
    problem("button-log-too-large", `{% button action="log" %} is too large to log: keep the label under ${String(MAX_LOG_LABEL_CHARS)} characters and data small`);
  }
  return errors;
}

export const button: Schema = {
  attributes: {
    message: { type: String },
    repeat: { type: Boolean },
    action: { type: String },
    data: { type: Object },
  },
  validate(node): ValidationError[] {
    return buttonProblems(node, buttonLabelText(node.children));
  },
  transform(node, config) {
    const index = occurrences.get(config) ?? 0;
    occurrences.set(config, index + 1);
    const label = buttonLabelText(node.children);
    const repeat = node.attributes["repeat"] === true;
    const tag = (text: string, extra: Record<string, unknown>) =>
      new Tag("CardButton", { label, text, index, block: !node.inline, ...(repeat ? { repeat } : {}), ...extra }, []);
    if (buttonProblems(node, label).length > 0) return tag(label, { invalid: true });
    if (node.attributes["action"] === "log") {
      const data = dataOf(node);
      return tag(label, { action: "log", ...(data !== undefined ? { data } : {}) });
    }
    return tag(sentText(node, label), {});
  },
};
