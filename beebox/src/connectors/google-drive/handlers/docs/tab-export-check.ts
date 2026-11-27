/**
 * Does each per-tab Markdown export belong to its tab?
 *
 * The per-tab export endpoint is undocumented. The failure it guards against
 * is the endpoint ignoring `tab=` and answering every tab with the same
 * (first) tab's Markdown, a 200 that passes every status check. Two rules
 * (plan:gdoc-tabs, Track 3):
 * (a) the words of the tab's text, from the Docs structure, appear in order
 *     in its export. Words, not characters: the exporter inserts link URLs,
 *     footnote markers (`[^1]`), and escapes between them;
 * (b) two tabs whose text differs at all must not get identical exports.
 * A failure means the exports cannot be trusted as a baseline.
 */

import type { DocumentStructuralElement, DocumentTab } from "../../../../services/google-drive/core.js";

/** The text runs of a body, tables included, in order. */
function bodyText(content: DocumentStructuralElement[]): string {
  let text = "";
  for (const block of content) {
    for (const el of block.paragraph?.elements ?? []) text += el.textRun?.content ?? "";
    for (const row of block.table?.tableRows ?? []) {
      for (const cell of row.tableCells ?? []) text += bodyText(cell.content ?? []);
    }
  }
  return text;
}

/** A tab's own text (not its child tabs'), from the Docs structure. */
export function tabText(tab: DocumentTab): string {
  return bodyText(tab.documentTab?.body?.content ?? []);
}

function words(text: string): string[] {
  return text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Whether `needle` is a subsequence of `haystack`. */
function inOrder(needle: string[], haystack: string[]): boolean {
  let at = 0;
  for (const word of haystack) {
    if (at < needle.length && word === needle[at]) at++;
  }
  return at === needle.length;
}

export type TabExportCheck = { ok: true } | { ok: false; reason: string };

/** Check the exports of every tab of one doc, in the same order as `tabs`. */
export function checkTabExports(
  tabs: Array<{ title: string; text: string; markdown: string }>,
): TabExportCheck {
  for (const tab of tabs) {
    if (!inOrder(words(tab.text), words(tab.markdown))) {
      return { ok: false, reason: `the export of tab "${tab.title}" does not hold that tab's text` };
    }
  }
  for (const [i, a] of tabs.entries()) {
    for (const b of tabs.slice(i + 1)) {
      if (a.text !== b.text && a.markdown === b.markdown) {
        return { ok: false, reason: `tabs "${a.title}" and "${b.title}" differ but exported identically` };
      }
    }
  }
  return { ok: true };
}
