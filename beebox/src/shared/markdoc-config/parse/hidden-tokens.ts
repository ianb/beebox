/**
 * Make a `{% redacted %}` span hide all of its text, wherever its markers stand.
 *
 * Markdown ends an inline tag with its paragraph, so a span that opens beside
 * other text hid only its first paragraph, and the close it left over made the
 * body invalid. This pass finds a span whose markers stand in different blocks
 * and either makes it one hidden block (`asOneBlock`), or, where the blocks
 * between do not allow that (a heading, a table, part of a list), hides each
 * piece of text in it on its own (`pieceByPiece`). A span within one block is
 * left as it is.
 *
 * It works on tokens, so every block keeps its line in the source: a todo or a
 * lint message is addressed by that line.
 */

import type MarkdownIt from "markdown-it";
import type Token from "markdown-it/lib/token.js";
import { TokenFactory } from "./html-token-factory.js";

/** A redacted marker: `child` is its place in an inline token's or a fence's children, or null for a tag on its own line. */
interface Marker { opens: boolean; index: number; child: number | null }
/** An outermost span over more than one token. `close` is null when nothing closes it. */
interface Span { open: Marker; close: Marker | null }

export const isMarker = (token: Token): boolean => {
  const meta: unknown = token.meta;
  return (token.type === "tag_open" || token.type === "tag_close")
    && typeof meta === "object" && meta !== null && "tag" in meta && meta.tag === "redacted";
};

const nesting = (token: Token): number => (token.type.endsWith("_open") ? 1 : token.type.endsWith("_close") ? -1 : 0);

/** The token's lines, copied: Markdoc extends a node's own array when the node closes. */
const linesOf = (token: Token | undefined): [number, number] | null => (token?.map ? [...token.map] : null);

/** A redacted marker that stands where `at` does. */
export function redactedMarker(md: MarkdownIt, { type, at }: { type: "tag_open" | "tag_close"; at: Token | undefined }): Token {
  const token = new md.core.State.prototype.Token(type, "", type === "tag_open" ? 1 : -1);
  token.map = linesOf(at);
  token.meta = { tag: "redacted", attributes: [] };
  return token;
}

/** Blocks that may stand in a hidden block whole. */
const WHOLE_BLOCKS = new Set(["tag_open", "blockquote_open", "bullet_list_open", "ordered_list_open", "table_open"]);

/** The index of the token that closes the block opened at `start`, or null. */
function closeOf(tokens: readonly Token[], start: number): number | null {
  let depth = 0;
  for (const [i, inner] of tokens.slice(start).entries()) {
    depth += nesting(inner);
    if (depth === 0) return start + i;
  }
  return null;
}

/** Whether everything opened in `tokens` closes there, and the reverse. */
function balanced(tokens: readonly Token[]): boolean {
  let depth = 0;
  for (const token of tokens) {
    depth += nesting(token);
    if (depth < 0) return false;
  }
  return depth === 0;
}

function markersIn(tokens: readonly Token[]): Marker[] {
  return tokens.flatMap((token, index): Marker[] => {
    if (isMarker(token)) return [{ opens: token.type === "tag_open", index, child: null }];
    return (token.children ?? []).flatMap((inner, child) => (isMarker(inner) ? [{ opens: inner.type === "tag_open", index, child }] : []));
  });
}

/** The outermost spans whose markers do not stand in one inline run, and are not both on lines of their own. */
function crossingSpans(tokens: readonly Token[]): Span[] {
  const markers = markersIn(tokens);
  const spans: Span[] = [];
  let depth = 0;
  let first = 0;
  const add = (last: number | null): void => {
    const open = markers[first];
    if (open === undefined) return;
    const close = last === null ? null : (markers[last] ?? null);
    const inside = markers.slice(first + 1, last ?? undefined);
    const inOneRun = close !== null && open.child !== null && close.index === open.index;
    // Markers on their own lines hide what is between them, if what is between them is whole.
    const between = tokens.slice(open.index + 1, close?.index);
    const asWritten = open.child === null && (close === null || close.child === null)
      && (close === null || balanced(between)) && inside.every((marker) => marker.child === null);
    if (!inOneRun && !asWritten) spans.push({ open, close });
  };
  for (const [i, marker] of markers.entries()) {
    if (marker.opens) {
      if (depth === 0) first = i;
      depth++;
    } else if (depth > 0) {
      depth--;
      if (depth === 0) add(i);
    }
  }
  if (depth > 0) add(null);
  return spans;
}

class HiddenSpanRewriter extends TokenFactory {
  rewrite(tokens: Token[]): Token[] {
    let out = tokens;
    // Last first, so that the places of the earlier spans stay right.
    for (const span of crossingSpans(tokens).toReversed()) {
      out = this.asOneBlock(out, span) ?? this.pieceByPiece(out, span);
    }
    return out;
  }

  private marker(type: "tag_open" | "tag_close", at: Token | undefined): Token {
    return redactedMarker(this.md, { type, at });
  }

  /** `children` as a paragraph with the lines of `like`; nothing when there is no text in them. */
  private paragraph(children: Token[], like: Token): Token[] {
    if (children.every((child) => child.type === "softbreak" || (child.type === "text" && child.content.trim() === ""))) return [];
    const inline = this.token("inline", { nesting: 0, map: linesOf(like) });
    inline.children = children;
    return [this.token("paragraph_open", { nesting: 1, map: linesOf(like) }), inline, this.token("paragraph_close", { nesting: -1 })];
  }

  /** One hidden block, with the text beside the markers in paragraphs before and after it; null when the blocks do not allow it. */
  private asOneBlock(tokens: Token[], { open, close }: Span): Token[] | null {
    const edge = (marker: Marker): { from: number; to: number; before: Token[]; after: Token[] } | null => {
      if (marker.child === null) return { from: marker.index, to: marker.index + 1, before: [], after: [] };
      const at = tokens[marker.index];
      if (at?.type !== "inline" || tokens[marker.index - 1]?.type !== "paragraph_open") return null;
      const children = at.children ?? [];
      const before = children.slice(0, marker.child);
      const after = children.slice(marker.child + 1);
      return { from: marker.index - 1, to: marker.index + 2, before, after };
    };
    const start = edge(open);
    const end = close === null ? { from: tokens.length, to: tokens.length, before: [], after: [] } : edge(close);
    const first = tokens[open.index];
    if (start === null || end === null || first === undefined) return null;
    const last = close === null ? first : (tokens[close.index] ?? first);
    const plain = (children: Token[]): Token[] => children.filter((child) => !isMarker(child));
    const middle = tokens.slice(start.to, end.from).filter((token) => !isMarker(token));
    const kept = [start.before, plain(start.after), middle, plain(end.before), end.after];
    if (!kept.every((part) => balanced(part))) return null;
    return [
      ...tokens.slice(0, start.from),
      ...this.paragraph(start.before, first),
      this.marker("tag_open", first),
      ...this.paragraph(plain(start.after), first),
      ...middle.map((token) => withoutMarkers(token)),
      ...this.paragraph(plain(end.before), last),
      ...(close === null ? [] : [this.marker("tag_close", last)]),
      ...this.paragraph(end.after, last),
      ...tokens.slice(end.to),
    ];
  }

  /** Hide each block that is whole in the span, and each other run of text in it, on its own. */
  private pieceByPiece(tokens: Token[], { open, close }: Span): Token[] {
    const lastIndex = close?.index ?? tokens.length - 1;
    let wholeTo = -1;
    const out = tokens.flatMap((token, index) => {
      if (index < open.index || index > lastIndex) return [token];
      if (index <= wholeTo) {
        if (isMarker(token)) return [];
        return index === wholeTo ? [token, this.marker("tag_close", token)] : [withoutMarkers(token)];
      }
      if (WHOLE_BLOCKS.has(token.type) && !isMarker(token)) {
        const end = closeOf(tokens, index);
        if (end !== null && end <= lastIndex) {
          wholeTo = end;
          return [this.marker("tag_open", token), token];
        }
      }
      if (isMarker(token)) return [];
      if (token.type === "inline") {
        const children = token.children ?? [];
        const from = index === open.index && open.child !== null ? open.child : 0;
        const to = close !== null && index === close.index && close.child !== null ? close.child + 1 : children.length;
        token.children = [...children.slice(0, from), ...this.hideRun(children.slice(from, to)), ...children.slice(to)];
        return [token];
      }
      if (nesting(token) !== 0 || token.type === "hr" || token.type === "footnote_anchor") return [token];
      return [this.marker("tag_open", token), withoutMarkers(token), this.marker("tag_close", token)];
    });
    // Keep the mistake visible to `bbx validate`: this open tag has no close.
    return close === null ? [...out, this.marker("tag_open", tokens[open.index])] : out;
  }

  private hideRun(run: Token[]): Token[] {
    const children = run.filter((child) => !isMarker(child));
    const hide = (part: Token[]): Token[] => (part.length === 0 ? [] : [this.marker("tag_open", undefined), ...part, this.marker("tag_close", undefined)]);
    if (balanced(children)) return hide(children);
    // A bold or a todo that starts or ends outside the span: hide the text between its marks.
    return children.flatMap((child) => (nesting(child) === 0 ? hide([child]) : [child]));
  }
}

/** The token with no redacted markers in it: the span around it hides all of it. */
function withoutMarkers(token: Token): Token {
  if (token.children !== null) token.children = token.children.filter((child) => !isMarker(child));
  return token;
}

/** Hide the whole of each redacted span in a block-level token stream. */
export function hideWholeSpans(tokens: Token[], md: MarkdownIt): Token[] {
  return new HiddenSpanRewriter(md).rewrite(tokens);
}
