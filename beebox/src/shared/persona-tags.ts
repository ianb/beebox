/**
 * `<persona name="…">…</persona>` spans in an assistant reply: a run of text
 * and `<speech>` that the chat shows as one block labeled with a role name.
 * The tag is display only. It does not change how speech sounds; `voice`
 * stays on `<speech>`. See plan:chat-persona.
 *
 * Shared by the chat renderer (frontend) and the plain-text consumers
 * (notification body, `bbx session --dialogue-only`, call transcripts).
 */

import { parseAttrs } from "./parse-attrs.js";

export type PersonaPart =
  | { type: "plain"; text: string }
  | { type: "persona"; name: string | undefined; text: string };

// The tag name is matched whole: `<personality>` and `<persona-example>` are
// not persona tags. A `>` inside a quoted attribute value does not end the tag.
const OPEN_SOURCE = "<persona(\\s(?:\"[^\"]*\"|[^>\"])*)?>";
const CLOSE_SOURCE = "<\\/persona\\s*>";
const SHELL = new RegExp(`${OPEN_SOURCE}|${CLOSE_SOURCE}`, "gi");

// Markdoc `{% redacted %}…{% /redacted %}` renders as hidden-until-tap. An
// unclosed open tag hides through the end of the text.
const REDACTED_TAG = /{%\s*(\/?)\s*redacted\s*%}/gi;

interface Range { start: number; end: number }

/** Outermost hidden spans. Nested opens are counted, so a span ends at its own close. */
function redactedRanges(text: string): Range[] {
  const ranges: Range[] = [];
  let depth = 0;
  let start = 0;
  for (const m of text.matchAll(REDACTED_TAG)) {
    if (m[1] === "") {
      if (depth === 0) start = m.index;
      depth++;
    } else if (depth > 0) {
      depth--;
      if (depth === 0) ranges.push({ start, end: m.index + m[0].length });
    }
  }
  if (depth > 0) ranges.push({ start, end: text.length });
  return ranges;
}

function unescapeAttr(value: string): string {
  return value.replace(/&quot;/g, "\"").replace(/&amp;/g, "&");
}

/** Remove persona open and close tags, keeping the text between them. */
export function stripPersonaShells(text: string): string {
  return text.replace(SHELL, "");
}

/**
 * Split text into persona spans and the plain text around them, in order.
 *
 * A span runs from its open tag to the next close tag, or to the end of the
 * text when none follows (the reply is still streaming, or the agent forgot).
 * Whitespace-only parts are dropped. Plain parts keep any persona shells they
 * hold (a stray close, a span that was not split); the prose renderer strips
 * them.
 *
 * Hidden text wins over a label: a span is split out only when every
 * `{% redacted %}` span is wholly inside its inner text or wholly outside it.
 * Lifting a span out of, or across, hidden text would hand part of that text
 * to a separate Markdown render, where it would show.
 */
export function splitPersonaParts(text: string): PersonaPart[] {
  const parts: PersonaPart[] = [];
  const hidden = redactedRanges(text);
  const open = new RegExp(OPEN_SOURCE, "gi");
  const close = new RegExp(CLOSE_SOURCE, "gi");
  const pushPlain = (plain: string) => {
    if (plain.trim().length > 0) parts.push({ type: "plain", text: plain });
  };
  let cursor = 0;
  let m: RegExpExecArray | null;
  while ((m = open.exec(text)) !== null) {
    const innerStart = m.index + m[0].length;
    close.lastIndex = innerStart;
    const closing = close.exec(text);
    const innerEnd = closing === null ? text.length : closing.index;
    const spanEnd = closing === null ? text.length : closing.index + closing[0].length;
    const spanStart = m.index;
    const safe = hidden.every((r) =>
      (r.start >= innerStart && r.end <= innerEnd) || r.end <= spanStart || r.start >= spanEnd);
    if (!safe) continue;
    pushPlain(text.slice(cursor, spanStart));
    const inner = text.slice(innerStart, innerEnd);
    if (inner.trim().length > 0) {
      const rawName = parseAttrs(m[1] ?? "")["name"];
      const name = rawName === undefined || rawName.trim() === "" ? undefined : unescapeAttr(rawName).trim();
      parts.push({ type: "persona", name, text: inner });
    }
    cursor = spanEnd;
    open.lastIndex = spanEnd;
  }
  pushPlain(text.slice(cursor));
  return parts;
}

/**
 * Plain-text form for a person reading outside the chat: each named span
 * becomes `Name: text` on its own line, an unnamed span becomes its text, and
 * leftover shells are removed.
 */
export function flattenPersonaTags(text: string): string {
  let out = "";
  for (const part of splitPersonaParts(text)) {
    const body = stripPersonaShells(part.text);
    if (part.type === "plain") {
      out += body;
      continue;
    }
    const line = part.name === undefined ? body.trim() : `${part.name}: ${body.trim()}`;
    out = out.trimEnd();
    out += `${out === "" ? "" : "\n"}${line}\n`;
  }
  return out.replace(/\n{3,}/g, "\n\n").trim();
}
