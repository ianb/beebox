// `v.escapeMarkdown` (docs/html-layer.md): outside text (a place's name, a
// user's note) put into popup Markdown so it reads as itself. Kept apart from
// markdown.ts so the recorder does not load the lexer.

/** Every ASCII punctuation mark: CommonMark lets a backslash escape each of them, and a sketch's text needs no other. */
const PUNCTUATION = /[!-/:-@[-`{-~]/gu;
/** Markdown's whitespace, line endings included. */
const WHITESPACE = /[\t\n\v\f\r ]+/gu;

/**
 * `text` as Markdown that shows its words and marks literally, on one line,
 * wherever it is put inline (a paragraph, a heading, a list item, a table
 * cell, a link's words): every ASCII punctuation mark gets a backslash, so no
 * emphasis, code, link, raw HTML, entity, autolink, table cell break, or a
 * line-start heading, list, quote or rule comes from it; each run of
 * whitespace, line breaks included, is one space, and no space of any kind
 * (a no-break space too) is kept at either end, so it cannot end a
 * paragraph, break a line, indent a code block or stop `**…**` around it
 * being strong. Not for a code span or a link's address.
 */
export function escapeMarkdown(text: string): string {
  // String.trim takes every Unicode space: CommonMark's flanking rules count a no-break space at an edge as whitespace too.
  return text.replace(PUNCTUATION, "\\$&").replace(WHITESPACE, " ").trim();
}
