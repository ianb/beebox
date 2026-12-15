// An `html` input line against the tick before it (plan:dapple-html-layer,
// track B, D9). The recorded action is authoritative: a browser checked it
// against the element the person used, and a paused recording can hold an
// open and a follow at one tick number, so a line is always folded. When the
// last drawn tick had no such button, link or close button, the transcript
// gets an informational line naming what it had (an authored script's likely
// mistake), not a warning.
import type { HtmlMsg } from "../../core/tea.js";
import type { Markdown } from "../../scene/html/markdown.js";
import { linksOf } from "../../scene/html/markdown.js";
import type { HtmlPlaced } from "../../scene/html/nodes.js";

/** What the tick drew, for the note: each popup and button by key. */
function drawn(placed: readonly HtmlPlaced[]): string {
  const keys = placed.flatMap((p) => (p.spec.kind === "popup" ? [`popup ${p.spec.key}`] : p.spec.items.map((i) => `button ${i.key}`)));
  return keys.length === 0 ? "no HTML nodes" : keys.join(", ");
}

/** The note for `msg`, or undefined when the last tick drew what it acts on. */
export function htmlLineNote(msg: HtmlMsg, a: { sequence?: boolean; placed: readonly HtmlPlaced[]; read: (source: string) => Markdown }): string | undefined {
  const { placed } = a;
  let found = false;
  for (const { spec } of placed) {
    if (msg.event === "press" && spec.kind === "buttons") found ||= spec.items.some((i) => i.key === msg.key && !i.disabled);
    if (msg.event === "close" && spec.kind === "popup") found ||= spec.key === msg.key && spec.close;
    if (msg.event === "link" && spec.kind === "popup" && spec.key === msg.key) found ||= linksOf(a.read(spec.markdown).blocks).some((l) => l.kind === "msg" && l.msg === msg.msg);
  }
  if (found) return undefined;
  const what = { press: `enabled button "${msg.key}"`, close: `closable popup "${msg.key}"`, link: `#msg:${msg.event === "link" ? msg.msg : ""} link in popup "${msg.key}"` }[msg.event];
  if (a.sequence) return `html ${msg.event} ${msg.key}: the previous drawing has no ${what} (it drew ${drawn(placed)})`;
  return `html ${msg.event} ${msg.key}: the tick before drew no ${what} (it drew ${drawn(placed)}); folded anyway, as a recording replays`;
}
