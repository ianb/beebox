/**
 * A landmark `home` that arrival will not open (plan:app-cards, Track 2).
 * The broken-ref walk already reports a missing file. This rule covers what
 * exists and still does nothing: a folder, a file that is not a card, and any
 * home on the box root, which always opens its own page.
 */

import * as path from "node:path";
import { readLandmarkCard } from "../landmark/card-cache.js";
import { resolvePrimeCard } from "../landmark/intention.js";
import { LANDMARK_CONTENT_DIR } from "../landmark/root-dir.js";
import { resolveRefExists } from "../ref-exists.js";
import type { ProminenceLintWarning } from "./core.js";

export async function homeWarnings(
  boxRoot: string,
  { landmarks, warnings }: { landmarks: { relPath: string; dir: string }[]; warnings: ProminenceLintWarning[] },
): Promise<void> {
  for (const landmark of landmarks) {
    const absPath = path.join(boxRoot, landmark.relPath);
    const home = (await readLandmarkCard(absPath))?.home;
    if (home === undefined) continue;
    const warn = (message: string) => warnings.push({ path: landmark.relPath, rule: "landmark-home", severity: "warning", message });
    if (landmark.dir === LANDMARK_CONTENT_DIR) {
      warn("the box root always opens its own page, so `home` does nothing here; mark the card `prominence: entry-point` to list it first");
      continue;
    }
    const card = await resolvePrimeCard({ boxRoot, landmarkPath: landmark.relPath, ref: home.ref });
    if (card === null && (await resolveRefExists({ ref: home.ref, fromPath: absPath, boxRoot }))) {
      warn(`home names ${home.ref}, which is not a card, so going to this place does not open it`);
    }
  }
}
