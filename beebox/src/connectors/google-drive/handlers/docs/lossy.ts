/**
 * Lossy-content tally for a Google Doc: features in the Docs API structure
 * that Markdown export drops or flattens (footnotes, inline images,
 * equations, unresolved suggestions, complex tables).
 *
 * Walks every tab, child tabs included, and recurses into table cells, so a
 * feature in the third tab or inside a table counts. Comments live on the
 * Drive API and are captured to a sidecar instead, so they are not counted.
 */

import type {
  DocumentBody,
  DocumentStructuralElement,
  DocumentStructure,
  DocumentTab,
  DocumentTable,
} from "../../../../services/google-drive/core.js";
import type { GdocLossyType } from "../../../../schemas/gdoc.js";

export interface LossyCounts {
  footnotes: number;
  images: number;
  equations: number;
  suggestions: number;
  tables: number;
}

export function emptyLossy(): LossyCounts {
  return { footnotes: 0, images: 0, equations: 0, suggestions: 0, tables: 0 };
}

/** Every tab of a document in reading order, child tabs after their parent. */
export function flattenTabs(tabs: DocumentTab[]): DocumentTab[] {
  return tabs.flatMap((tab) => [tab, ...flattenTabs(tab.childTabs ?? [])]);
}

/** Number of tabs, child tabs included. */
export function countTabs(doc: DocumentStructure): number {
  return flattenTabs(doc.tabs).length;
}

/**
 * A table is "complex" — lossy through Markdown export — when a cell holds a
 * nested table or more than one paragraph. Plain grids round-trip.
 */
function isComplexTable(table: DocumentTable): boolean {
  for (const row of table.tableRows ?? []) {
    for (const cell of row.tableCells ?? []) {
      const content = cell.content ?? [];
      if (content.some((el) => el.table !== undefined)) return true;
      if (content.filter((el) => el.paragraph !== undefined).length > 1) return true;
    }
  }
  return false;
}

/** Tally body-level features into `counts`; suggestion ids collect in `suggestions`. */
function tallyContent(
  content: DocumentStructuralElement[],
  into: { counts: LossyCounts; suggestions: Set<string> },
): void {
  for (const block of content) {
    if (block.table !== undefined) {
      if (isComplexTable(block.table)) into.counts.tables += 1;
      for (const row of block.table.tableRows ?? []) {
        for (const cell of row.tableCells ?? []) tallyContent(cell.content ?? [], into);
      }
    }
    for (const el of block.paragraph?.elements ?? []) {
      if (el.equation !== undefined) into.counts.equations += 1;
      // Suggestion ranges appear in the body only while a suggestion is
      // pending, so every id seen is unresolved.
      for (const id of el.textRun?.suggestedInsertionIds ?? []) into.suggestions.add(id);
      for (const id of el.textRun?.suggestedDeletionIds ?? []) into.suggestions.add(id);
    }
  }
}

/** The lossy tally of one tab (its own body only, not its child tabs). */
export function tallyTab(tab: DocumentTab): LossyCounts {
  const counts = emptyLossy();
  const content = tab.documentTab ?? {};
  // Inline objects are embedded images and drawings; Markdown export drops both.
  counts.images = Object.keys(content.inlineObjects ?? {}).length;
  counts.footnotes = Object.keys(content.footnotes ?? {}).length;
  const suggestions = new Set<string>();
  const body: DocumentBody = content.body ?? {};
  tallyContent(body.content ?? [], { counts, suggestions });
  counts.suggestions = suggestions.size;
  return counts;
}

/** The lossy tally of a whole document: every tab summed. */
export function tallyDocument(doc: DocumentStructure): LossyCounts {
  const total = emptyLossy();
  for (const tab of flattenTabs(doc.tabs)) {
    const counts = tallyTab(tab);
    total.footnotes += counts.footnotes;
    total.images += counts.images;
    total.equations += counts.equations;
    total.suggestions += counts.suggestions;
    total.tables += counts.tables;
  }
  return total;
}

/** The card's `lossy:` entries: each non-zero count, in a fixed order. */
export function lossyToTemplateItems(counts: LossyCounts): Array<{ type: GdocLossyType; count: number }> {
  const order: Array<keyof LossyCounts> = ["footnotes", "images", "equations", "suggestions", "tables"];
  const items: Array<{ type: GdocLossyType; count: number }> = [];
  for (const type of order) {
    const count = counts[type];
    if (count > 0) items.push({ type, count });
  }
  return items;
}
