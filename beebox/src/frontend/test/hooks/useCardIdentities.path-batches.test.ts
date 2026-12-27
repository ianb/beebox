// A card may cite more cards than one `files.summarize` call takes (200). Asked
// for all at once, the call was refused and every chip kept its file name.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { pathBatches } from "../../src/hooks/useCardIdentities.js";

void test("paths go in batches of at most 200, in order", async (t) => {
  const paths = Array.from({ length: 401 }, (_, i) => `${String(i)}.memo.card`);
  t.check(pathBatches(paths).map((batch) => batch.length), [200, 200, 1]);
  t.check(pathBatches(paths).flat(), paths);
  t.check(pathBatches([]), []);
});
