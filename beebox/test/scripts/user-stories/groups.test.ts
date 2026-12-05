// # The discovery workflow's story groups match the catalog's
//
// A workflow script can import nothing, so `discover.workflow.ts` keeps its
// own copy of the group vocabulary: the `GROUPS` enum its agents must answer
// with, and the `GROUP_DEFS` prose that defines each group. Both must name
// exactly the groups in `groups.ts`, or the validator rejects stories the
// agents were told were fine.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { STORY_GROUPS } from "../../../src/scripts/user-stories/groups.js";

const source = readFileSync(resolve(import.meta.dirname, "../../../src/scripts/user-stories/discover.workflow.ts"), "utf8");

function between(start: string, end: string): string {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  if (from === -1 || to === -1) return "";
  return source.slice(from + start.length, to);
}

const sorted = [...STORY_GROUPS].toSorted();

void test("the workflow's GROUPS enum names every group", async (t) => {
  const names = [...between("const GROUPS = [", "];").matchAll(/"([a-z]+)"/g)].map((m) => m[1]);
  t.check(names.toSorted(), sorted);
});

void test("the workflow's GROUP_DEFS defines every group", async (t) => {
  const names = [...between("const GROUP_DEFS = `", "\n`;").matchAll(/^- \\`([a-z]+)\\`/gm)].map((m) => m[1]);
  t.check(names.toSorted(), sorted);
});
