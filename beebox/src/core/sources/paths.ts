/** Where a source's card, store and marks live in a box. See plan:web-data-sources (Track B). */

import * as path from "node:path";

export const SOURCES_DIR = "_config/sources";
export const SOURCE_CARD_SUFFIX = ".source.card";
/** The store's directory name inside the card's attach folder. */
export const SOURCE_STORE_DIR = "data";

export interface SourcePaths {
  /** Box-relative path of the source card. */
  cardRel: string;
  card: string;
  attachDir: string;
  /** The store: gitignored by its own ignore file. */
  storeDir: string;
  /** In git, beside the store. */
  marks: string;
}

export function sourcePaths(boxRoot: string, name: string): SourcePaths {
  const cardRel = `${SOURCES_DIR}/${name}${SOURCE_CARD_SUFFIX}`;
  const attachDir = path.join(boxRoot, SOURCES_DIR, `${name}.attach`);
  return {
    cardRel,
    card: path.join(boxRoot, cardRel),
    attachDir,
    storeDir: path.join(attachDir, SOURCE_STORE_DIR),
    marks: path.join(attachDir, "marks.jsonl"),
  };
}
