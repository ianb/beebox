/**
 * `{% redacted %}…{% /redacted %}` spans: text the chat hides until a tap.
 *
 * Code that lifts a tagged block (`<persona>`, `<callout>`) out of a reply to
 * render it on its own must leave a block that hidden text covers or crosses
 * where it is. Lifted out, its words would show.
 */

const REDACTED_TAG = /{%\s*(\/?)\s*redacted\s*%}/gi;

export interface TextRange { start: number; end: number }

/**
 * Outermost hidden spans. Nested opens are counted, so a span ends at its own
 * close. An unclosed open tag hides through the end of the text.
 */
export function redactedRanges(text: string): TextRange[] {
  const ranges: TextRange[] = [];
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

/** Whether every hidden span is wholly inside a block's inner text or wholly outside the block. */
export function clearOfHidden(hidden: readonly TextRange[], { block, inner }: { block: TextRange; inner: TextRange }): boolean {
  return hidden.every((r) =>
    (r.start >= inner.start && r.end <= inner.end) || r.end <= block.start || r.start >= block.end);
}

/** Put each hidden span's own markers on their own lines, so a span of several paragraphs hides all of them. */
export function hiddenSpansAsBlocks(text: string): string {
  let out = "";
  let cursor = 0;
  for (const { start, end } of redactedRanges(text)) {
    out += text.slice(cursor, start) + text.slice(start, end)
      .replace(/^{%\s*redacted\s*%}/i, "\n\n$&\n\n")
      .replace(/{%\s*\/\s*redacted\s*%}$/i, "\n\n$&\n\n");
    cursor = end;
  }
  return out + text.slice(cursor);
}

/** The text with `…` in place of each hidden span, for a place that cannot hide text, such as a lock screen. */
export function elideHidden(text: string): string {
  let out = "";
  let cursor = 0;
  for (const { start, end } of redactedRanges(text)) {
    out += `${text.slice(cursor, start)}…`;
    cursor = end;
  }
  return out + text.slice(cursor);
}
