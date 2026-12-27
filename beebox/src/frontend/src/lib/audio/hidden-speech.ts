/**
 * `<speech>` inside hidden text. `{% redacted %}…{% /redacted %}` renders as
 * hidden until tapped, so a speech chunk inside it is neither its own element
 * nor spoken: it stays in the Markdown that hides it.
 */

import { isQuotedMarker } from "@shared/hidden-spans";

// Speech tags and redacted markers. A speech tag still streaming in has no `>` yet.
const TAG = /<\/?speech(?=[\s>])[^>]*>?|{%\s*\/?\s*redacted\s*%}/gi;
/** A close tag or marker has its slash before the name. */
const CLOSES = /^[^a-z]*\//i;
const SELF_CLOSES = /\/\s*>$/;

/**
 * The text with every speech tag inside a hidden span, and every self-closing
 * one, blanked by spaces of the same length, so positions found in the result hold in the original. An
 * unclosed span hides through the end. A span opened inside a speech chunk
 * hides part of that chunk only; the parser strips it (`stripRedacted`).
 */
export function maskHiddenSpeech(text: string): string {
  let hiddenDepth = 0;
  let inSpeech = false;
  return text.replace(TAG, (tag: string, offset: number) => {
    const closes = CLOSES.test(tag);
    if (tag.startsWith("{")) {
      if (isQuotedMarker(text, offset)) return tag;
      if (!inSpeech) hiddenDepth = Math.max(0, hiddenDepth + (closes ? -1 : 1));
      return tag;
    }
    // `<speech />` holds nothing to say; left in, it would open a chunk.
    if (hiddenDepth > 0 || SELF_CLOSES.test(tag)) return " ".repeat(tag.length);
    inSpeech = !closes;
    return tag;
  });
}

/** Number of `<speech>` chunks in a text fragment, numbered as `parseAllSpeechTags` numbers them. */
export function countSpeech(text: string): number {
  return (maskHiddenSpeech(text).match(/<speech[\s>]/gi) ?? []).length;
}

/** Number of `<speech>` chunks whose close tag has arrived, in a reply still streaming. */
export function countClosedSpeech(text: string): number {
  return (maskHiddenSpeech(text).match(/<\/speech>/gi) ?? []).length;
}
