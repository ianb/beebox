// # Health check: `sources`
//
// The dashboard row lists web data sources that are failing, in the words the
// box's owner would use. Only an active source counts: a stopped one never
// shows up, whatever it last did. A whole-source failure that needs a person
// or a repair is an error; one unread part is a warning.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import type { RunResult } from "../../../../../../src/core/sources/result.js";
import { runSource } from "../../../../../../src/core/sources/run/core.js";
import { sourcesCheck } from "../../../../../../src/webapp/trpc/routers/health/checks/sources.js";
import { makeTmpBox, type TmpBox } from "../../../../../helpers/test-helpers.js";
import { fakeRecipe, fakeSender, okResult, posting, POSTING_SCHEMA, writeRecordSchema, writeSourceCard } from "../../../../../helpers/source-fixtures.js";

const BASE = ["recipe: portal", "schema: posting", "returns: full-set"];
const LOGGED_OUT: RunResult = { kind: "auth-required", reason: "logged-out", fixableBy: "person" };
const DOWN: RunResult = { kind: "unreachable", detail: "HTTP 503 from jobs.example" };
const MARCH_3 = "2026-03-03T08:00:00.000Z";

async function boxWith(t: Test): Promise<TmpBox> {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await writeRecordSchema(box.root, { name: "posting", schema: POSTING_SCHEMA });
  return box;
}

async function runOnce(box: TmpBox, { name, result, now }: { name: string; result: RunResult; now: string }): Promise<void> {
  const recipe = fakeRecipe();
  recipe.next(result);
  await runSource(box.root, { name, launch: recipe.launch, send: fakeSender().send, now });
}

void test("with no sources the row is ok and says so", async (t) => {
  const box = await boxWith(t);
  t.check(await sourcesCheck(box.root), { name: "sources", ok: true, message: "No web sources", severity: "warning" });
});

void test("a source that reads fine needs no attention", async (t) => {
  const box = await boxWith(t);
  await writeSourceCard(box.root, { name: "Jobs", frontmatter: BASE });
  await runOnce(box, { name: "Jobs", result: okResult([posting("a", "Designer")]), now: MARCH_3 });
  t.check(await sourcesCheck(box.root), { name: "sources", ok: true, message: "No web source needs attention", severity: "warning" });
});

void test("a logged-out source is an error that names the day it began", async (t) => {
  const box = await boxWith(t);
  await writeSourceCard(box.root, { name: "SchoolPortal", frontmatter: [...BASE, "session: school-portal"] });
  await runOnce(box, { name: "SchoolPortal", result: LOGGED_OUT, now: MARCH_3 });
  t.check(await sourcesCheck(box.root), { name: "sources", ok: false, message: "SchoolPortal: logged out since Mar 3", severity: "error" });
});

void test("a source that cannot be reached is a warning", async (t) => {
  const box = await boxWith(t);
  await writeSourceCard(box.root, { name: "Jobs", frontmatter: BASE });
  await runOnce(box, { name: "Jobs", result: DOWN, now: MARCH_3 });
  t.check(await sourcesCheck(box.root), { name: "sources", ok: false, message: "Jobs: could not be reached since Mar 3", severity: "warning" });
});

void test("one failing part of a source is a warning that counts the parts", async (t) => {
  const box = await boxWith(t);
  await writeSourceCard(box.root, { name: "Jobs", frontmatter: BASE });
  const blocked: RunResult = { kind: "blocked", detail: "HTTP 403 from globex.example" };
  const result = okResult([{ ...posting("a", "Designer"), target: "acme" }], { coverage: { targets: { acme: "ok", globex: blocked } } });
  await runOnce(box, { name: "Jobs", result, now: MARCH_3 });
  t.check(await sourcesCheck(box.root), { name: "sources", ok: false, message: "Jobs: 1 of 2 parts not read", severity: "warning" });
});

void test("a stopped source that was failing is not reported", async (t) => {
  const box = await boxWith(t);
  await writeSourceCard(box.root, { name: "SchoolPortal", frontmatter: BASE });
  await runOnce(box, { name: "SchoolPortal", result: LOGGED_OUT, now: MARCH_3 });
  await writeSourceCard(box.root, { name: "SchoolPortal", frontmatter: [...BASE, "operating: stopped", "operating-reason: school year ended"] });
  t.check(await sourcesCheck(box.root), { name: "sources", ok: true, message: "No web source needs attention", severity: "warning" });
});
