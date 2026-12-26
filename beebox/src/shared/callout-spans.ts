/**
 * Where the `<callout …>body</callout>` blocks are in an assistant reply.
 * Shared by the chat page and the turn-end notification, so a callout inside
 * hidden text is neither shown nor sent to a phone.
 */

import { clearOfHidden, redactedRanges, type TextRange } from "./hidden-spans.js";

export interface CalloutSpan extends TextRange {
  /** The open tag's attributes, unparsed. */
  attrs: string;
  body: string;
}

/** Callouts in order. One that hidden text covers or crosses is left out: it is part of that text. */
export function calloutSpans(text: string): CalloutSpan[] {
  const hidden = redactedRanges(text);
  const spans: CalloutSpan[] = [];
  const re = /(<callout\b([^>]*)>)([\S\s]*?)<\/callout\s*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const [whole, open = "", attrs = "", body = ""] = m;
    const block = { start: m.index, end: m.index + whole.length };
    const innerStart = block.start + open.length;
    if (clearOfHidden(hidden, { block, inner: { start: innerStart, end: innerStart + body.length } })) {
      spans.push({ ...block, attrs, body });
    } else {
      re.lastIndex = innerStart;
    }
  }
  return spans;
}
