// # The trash stays out of box scans
//
// `bbx rm` moves a card to `_bookkeeping/trash/`, still a valid card. Every scan
// for box content uses `BOX_SCAN_IGNORE`, so a trashed place, landmark or card
// is in no list. Each test seeds one live card and one trashed card and expects
// only the live one.

import path from "node:path";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { listScopedCardPaths } from "../../src/core/collection/card-scope.js";
import { findPlaces } from "../../src/core/intention-review/places.js";
import { listDestinations } from "../../src/core/landmark/list-destinations.js";
import { nearestLandmarkDir } from "../../src/core/landmark/nearest.js";
import { loadLandmarkSummaries } from "../../src/core/landmark/summaries.js";
import { listBoxCardFiles, listBoxMarkdownFiles } from "../../src/core/list-cards.js";
import { loadPlaces } from "../../src/core/place-cards.js";
import { compileTriageInstructions } from "../../src/core/triage/instructions.js";
import { loadViewCards } from "../../src/core/views/cards.js";
import { makeTmpBox } from "../helpers/test-helpers.js";

const TRASH = "_bookkeeping/trash/old";

const landmark = (label: string) =>
  `---\nnavigation:\n  label: ${label}\ndestinations:\n  - for: [triage]\n    rules: ${label} mail\n---\n`;

async function seededBox() {
  const box = await makeTmpBox();
  await box.write("_content/garden/Garden.landmark.card", landmark("Garden"));
  await box.write(`${TRASH}/Boat.landmark.card`, landmark("Boat"));
  return box;
}

// ## Landmarks: the picker, the nearest place, triage destinations, the intention review
void test("a trashed landmark is not a place, a destination or a review subject", async (t) => {
  const box = await seededBox();
  t.teardown(() => box.cleanup());

  const { summaries: landmarks, problems } = await loadLandmarkSummaries(box.root);
  t.check({ labels: landmarks.map((entry) => entry.label).filter((label) => label === "Garden" || label === "Boat"), problems }, { labels: ["Garden"], problems: [] });
  t.check(await nearestLandmarkDir(box.root, { cardPath: `${TRASH}/Note.doc.card` }), "");
  t.check((await listDestinations(box.root, "triage")).map((entry) => entry.label), ["Garden"]);
  t.check((await compileTriageInstructions(box.root)).categories.map((entry) => entry.dir), ["_content/garden"]);
  t.check((await findPlaces(box.root)).map((place) => place.landmark).filter((ref) => /Garden|Boat/.test(ref)), ["_content/garden/Garden.landmark.card"]);
});

// ## Cards: the shared lister, collections, views and saved places
//
// A move and a repeated share ask for the trash by name, with `includeTrash`.
void test("a trashed card is in no list unless the caller asks for the trash", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await box.write("_content/notes/Live.doc.card", "---\ntitle: Live\n---\n");
  await box.write(`${TRASH}/Gone.doc.card`, "---\ntitle: Gone\n---\n");
  await box.write("_content/notes/live.md", "# Live\n");
  await box.write(`${TRASH}/gone.md`, "# Gone\n");
  await box.write("_content/places/Home.place.card", "---\nname: Home\nlat: 45\nlng: -122\n---\n");
  await box.write(`${TRASH}/Cabin.place.card`, "---\nname: Cabin\nlat: 46\nlng: -121\n---\n");
  const rel = (files: string[], suffix: string) => files.map((abs) => path.relative(box.root, abs)).filter((file) => file.endsWith(suffix)).toSorted();
  const live = ["_content/notes/Live.doc.card"];

  t.check(rel(await listBoxCardFiles(box.root), ".doc.card"), live);
  t.check(rel(await listBoxCardFiles(box.root, { includeTrash: true }), ".doc.card"), [`${TRASH}/Gone.doc.card`, ...live]);
  t.check(rel(await listBoxMarkdownFiles(box.root), "e.md"), ["_content/notes/live.md"]);
  t.check(rel(await listScopedCardPaths(box.root, "**/*.doc.card"), ".doc.card"), live);
  t.check((await loadViewCards(box.root, ["**/*.doc.card"])).cards.map((card) => card.path), live);
  t.check((await loadPlaces(box.root)).map((place) => place.name), ["Home"]);
});
