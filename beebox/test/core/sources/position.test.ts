// # A reader's position in a change log
//
// `src/core/sources/position.ts` is pure. A position that does not belong to
// the log gives every change still kept, with the reason: a reader may see a
// change twice, and does not skip one in silence. See
// plan:source-runs-and-readers (Track A).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { formatPosition, parsePosition, resolvePosition } from "../../../src/core/sources/position.js";

const LOG = { storeId: "a3f9a2c1", end: 971, oldestSeq: 1 };
const at = (seq: number, storeId?: string) => ({ ...(storeId === undefined ? {} : { storeId }), seq });

void test("a position is written and read back; a bare number is one from before stores had ids", (t) => {
  t.check(formatPosition(at(971, LOG.storeId)), "a3f9a2c1:971");
  t.check(["a3f9a2c1:971", "971", "soon", "a3f9:971", "-1", ""].map(parsePosition), [at(971, "a3f9a2c1"), at(971), null, null, null, null]);
  t.end();
});

void test("reading goes on after the position, and says what it could not give", (t) => {
  t.check(resolvePosition(at(940, LOG.storeId), LOG), { after: 940, gap: null });
  t.check(resolvePosition(at(940), LOG), { after: 940, gap: null });
  // Up to date, and the whole log has been pruned since: nothing was missed.
  t.check(resolvePosition(at(971, LOG.storeId), { ...LOG, oldestSeq: null }), { after: 971, gap: null });
  t.check(resolvePosition(at(100, LOG.storeId), { ...LOG, oldestSeq: 400 }), { after: 100, gap: { kind: "pruned", from: 101, to: 399 } });
  // Rebuilt store, or another source's position. Skipping to 940 would lose the new store's first 940 changes.
  t.check(resolvePosition(at(940, "00000000"), LOG), { after: 0, gap: { kind: "other-store" } });
  // The shared position of the bug this replaced: 21 in a log that ends at 6.
  t.check(resolvePosition(at(21), { ...LOG, end: 6 }), { after: 0, gap: { kind: "ahead" } });
  t.end();
});
