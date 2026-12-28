/**
 * Hide a footnote that belongs to hidden text.
 *
 * markdown-it-footnote moves every definition to the end of the document, out
 * of the `{% redacted %}` span it was written in or is referenced from. A
 * footnote is hidden when its definition stands inside a span, or when every
 * reference to it is hidden. Its item stays in the list, so the numbers of the
 * other footnotes do not change; its text goes in a hidden block.
 *
 * `linesOfHiddenSpans` reads the tokens as written; `hideFootnotes` runs after
 * `hideWholeSpans`, when each hidden run stands between its own two markers.
 */

import type MarkdownIt from "markdown-it";
import type Token from "markdown-it/lib/token.js";
import { isMarker, redactedMarker } from "./hidden-tokens.js";

/** The lines strictly between a span's two markers' blocks. */
interface LineRange { after: number; before: number }

/** Where each outermost redacted span stands in the source. An unclosed one goes on to the end. */
export function linesOfHiddenSpans(tokens: readonly Token[]): LineRange[] {
  const ranges: LineRange[] = [];
  let depth = 0;
  let after = 0;
  let line = 0;
  for (const token of tokens) {
    // A table cell has no line of its own; it has its row's.
    line = token.map?.[0] ?? line;
    for (const part of [token, ...(token.children ?? [])]) {
      if (!isMarker(part)) continue;
      if (part.type === "tag_open") {
        if (depth === 0) after = line;
        depth++;
      } else if (depth > 0) {
        depth--;
        if (depth === 0) ranges.push({ after, before: line });
      }
    }
  }
  if (depth > 0) ranges.push({ after, before: Infinity });
  return ranges;
}

function footnoteId(token: Token): number | null {
  const meta: unknown = token.meta;
  return typeof meta === "object" && meta !== null && "id" in meta && typeof meta.id === "number" ? meta.id : null;
}

/** One footnote in the list at the end: the places of its open and close tokens. */
interface Item { id: number; open: number; close: number }

function footnoteItems(tokens: readonly Token[]): Item[] {
  const items: Item[] = [];
  let open = -1;
  for (const [index, token] of tokens.entries()) {
    if (token.type === "footnote_open") open = index;
    if (token.type !== "footnote_close") continue;
    const opened = tokens[open];
    const id = opened === undefined ? null : footnoteId(opened);
    if (id !== null) items.push({ id, open, close: index });
  }
  return items;
}

/** The footnotes referred to by text that shows in `tokens`. */
function visibleReferences(tokens: readonly Token[]): number[] {
  const seen: number[] = [];
  let depth = 0;
  for (const token of tokens) {
    for (const part of [token, ...(token.children ?? [])]) {
      if (isMarker(part)) depth += part.type === "tag_open" ? 1 : -1;
      const referenced = part.type === "footnote_ref" ? footnoteId(part) : null;
      if (referenced !== null && depth <= 0) seen.push(referenced);
    }
  }
  return seen;
}

/** Hide the text of each footnote defined in one of `spans`, or referenced only from hidden text. */
export function hideFootnotes(tokens: Token[], { spans, md }: { spans: readonly LineRange[]; md: MarkdownIt }): Token[] {
  if (spans.length === 0) return tokens;
  const items = footnoteItems(tokens);
  const definedInSpan = ({ open, close }: Item): boolean => {
    const line = tokens.slice(open, close).find((token) => token.map !== null)?.map?.[0];
    return line !== undefined && spans.some(({ after, before }) => after < line && line < before);
  };
  // Follow the references from the visible text on, footnote by footnote; what is not reached is hidden.
  const byId = new Map(items.map((item) => [item.id, item]));
  const shown = new Set<number>();
  const follow = visibleReferences(tokens.slice(0, items[0]?.open));
  for (let id = follow.pop(); id !== undefined; id = follow.pop()) {
    const item = byId.get(id);
    if (item === undefined || shown.has(id) || definedInSpan(item)) continue;
    shown.add(id);
    follow.push(...visibleReferences(tokens.slice(item.open, item.close)));
  }
  const hidden = new Set(items.filter((item) => !shown.has(item.id)).map((item) => item.id));
  const opens = new Set(items.filter((item) => hidden.has(item.id)).map((item) => item.open));
  const closes = new Set(items.filter((item) => hidden.has(item.id)).map((item) => item.close));
  return tokens.flatMap((token, index) => {
    if (opens.has(index)) return [token, redactedMarker(md, { type: "tag_open", at: tokens[index + 1] })];
    if (closes.has(index)) return [redactedMarker(md, { type: "tag_close", at: tokens[index - 1] }), token];
    return [token];
  });
}
