/**
 * `{% redacted %}…{% /redacted %}` spans: text the chat hides until a tap.
 *
 * Code that lifts a tagged block (`<persona>`, `<callout>`) out of a reply to
 * render it on its own must leave a block that hidden text covers or crosses
 * where it is. Lifted out, its words would show.
 */

const REDACTED_TAG = /{%\s*(\/?)\s*redacted\s*%}/gi;

export interface TextRange { start: number; end: number }

const CODE_SPAN = /(?<!`)(`+)(?!`)(?:(?!\n[\t ]*\n)[\S\s])*?(?<!`)\1(?!`)/g;

function codeSpans(text: string): TextRange[] {
  return [...text.matchAll(CODE_SPAN)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

/**
 * Whether the marker at `index` is an example in inline code, which Markdown
 * shows as written. Unsure means no: taking a real marker for an example would
 * show hidden text. So the backticks must pair around it both in the whole text
 * and in its line alone, with no escaped backtick on that line and no `|`
 * between them, which would put them in two cells of a table row. A marker in a
 * fenced block is not an example: Markdoc hides text there too.
 */
export function isQuotedMarker(text: string, index: number): boolean {
  const lineStart = text.lastIndexOf("\n", index - 1) + 1;
  const lineEnd = text.indexOf("\n", index);
  const line = text.slice(lineStart, lineEnd === -1 ? text.length : lineEnd);
  if (!line.includes("`") || line.includes("\\`")) return false;
  const covers = (spans: TextRange[], at: number): boolean => spans.some((span) => span.start < at && at < span.end);
  const inOneCell = codeSpans(line).filter((span) => !line.slice(span.start, span.end).includes("|"));
  return covers(inOneCell, index - lineStart) && covers(codeSpans(text), index);
}

/** The hidden-text markers that Markdown acts on, in order. */
function markers(text: string): { opens: boolean; start: number; end: number }[] {
  return [...text.matchAll(REDACTED_TAG)]
    .filter((m) => !isQuotedMarker(text, m.index))
    .map((m) => ({ opens: m[1] === "", start: m.index, end: m.index + m[0].length }));
}

/**
 * Outermost hidden spans. Nested opens are counted, so a span ends at its own
 * close. An unclosed open tag hides through the end of the text.
 */
export function redactedRanges(text: string): TextRange[] {
  const ranges: TextRange[] = [];
  let depth = 0;
  let start = 0;
  for (const marker of markers(text)) {
    if (marker.opens) {
      if (depth === 0) start = marker.start;
      depth++;
    } else if (depth > 0) {
      depth--;
      if (depth === 0) ranges.push({ start, end: marker.end });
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

/**
 * Make each of a reply's text blocks hide what the whole reply hides. A tool
 * call splits a reply into blocks that are drawn separately, so a span that
 * starts in one block and ends in a later one is closed and opened again at
 * each edge between them.
 */
export function carryHiddenAcross(blocks: readonly string[]): string[] {
  let depth = 0;
  return blocks.map((block) => {
    const before = depth;
    for (const marker of markers(block)) depth = Math.max(0, depth + (marker.opens ? 1 : -1));
    return "{% redacted %}\n\n".repeat(before) + block + "\n\n{% /redacted %}".repeat(depth);
  });
}

/** A later line that may start a new block (a blank line, a list, a table) rather than go on with the paragraph. */
const MAY_LEAVE_PARAGRAPH = /\n(?![\t ]*[\p{L}"'(])/u;

/** Whether the span's markers already hide it whole: inline in one paragraph, or each alone on its line. */
function hidesWhole(text: string, { start, end }: TextRange): boolean {
  if (!MAY_LEAVE_PARAGRAPH.test(text.slice(start, end))) return true;
  const aloneAt = (from: number, to: number): boolean =>
    /(?:^|\n)[\t ]*$/.test(text.slice(0, from)) && /^[\t ]*(?:\n|$)/.test(text.slice(to));
  const inside = markers(text).filter((marker) => marker.start >= start && marker.end <= end);
  const last = inside.at(-1);
  const closed = last !== undefined && !last.opens && last.end === end;
  return inside.slice(0, 1).every((open) => aloneAt(open.start, open.end)) && (!closed || aloneAt(last.start, last.end));
}

/**
 * Put a hidden span's own markers on their own lines where it may run over more
 * than one paragraph. Markdown ends an inline marker with its paragraph, so the
 * rest of the span would show.
 */
export function hiddenSpansAsBlocks(text: string): string {
  let out = "";
  let cursor = 0;
  for (const range of redactedRanges(text)) {
    if (hidesWhole(text, range)) continue;
    const { start, end } = range;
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
