// Which revision a box was at when a message arrived.

import { test } from "tap";
import { parseReflog, revisionAt, type RevisionEvidence } from "../../../../../src/dev/replay-bench/recorded/import/box-history.js";

const MINUTE = 60_000;
const evidence: RevisionEvidence = {
  moves: [{ revision: "first", at: 10 * MINUTE }, { revision: "second", at: 20 * MINUTE }, { revision: "rewritten", at: 30 * MINUTE }],
  commits: [{ revision: "older", at: 5 * MINUTE }, { revision: "pulled", at: 19 * MINUTE }],
  holds: (revision) => revision !== "rewritten",
};

void test("the box was where its HEAD last moved to", (t) => {
  t.check(revisionAt(19 * MINUTE + 1, evidence), { found: true, revision: "first", source: "head-move" });
  // A move at the very moment of the message had happened.
  t.check(revisionAt(20 * MINUTE, evidence), { found: true, revision: "second", source: "head-move" });
  t.end();
});

void test("a commit's own date is used only before the first known move", (t) => {
  // "pulled" was committed at minute 19 elsewhere. The box did not have it then.
  t.check(revisionAt(19 * MINUTE, evidence), { found: true, revision: "first", source: "head-move" });
  t.check(revisionAt(6 * MINUTE, evidence), { found: true, revision: "older", source: "commit-time" });
  t.end();
});

void test("a turn with no recoverable revision says why", (t) => {
  t.check(revisionAt(MINUTE, evidence), { found: false, reason: "no-revision-before-the-turn" });
  // Falling back to an earlier revision would replay the turn on the wrong box.
  t.check(revisionAt(31 * MINUTE, evidence), { found: false, reason: "revision-not-in-the-bundle" });
  t.end();
});

void test("a reflog line gives the revision HEAD moved to", (t) => {
  const [from, to] = ["a".repeat(40), "b".repeat(40)];
  t.check(parseReflog(`${from} ${to} Priya Marlowe <priya@example.com> 1793000000 -0500\n\n`), [{ revision: to, at: 1_793_000_000_000 }]);
  t.end();
});
