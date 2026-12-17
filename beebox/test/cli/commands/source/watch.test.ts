// # bbx source run, changes and watch: a change reaches a watch once
//
// Three runs of a source through a fake recipe (baseline, a new record, no
// change), read by a watch whose position is kept in the schedule's carry. A
// watch command that fails does not move the position, so the next run
// delivers the same change. See plan:web-data-sources (Track C, first chunk).
// Several commands in one schedule: progress.test.ts.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, isoDate } from "@ianbicking/tap-check/check";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { runSourceChanges } from "../../../../src/cli/commands/source/changes.js";
import { runSourceRun } from "../../../../src/cli/commands/source/run.js";
import { runSourceWatch } from "../../../../src/cli/commands/source/watch.js";
import { parsePosition } from "../../../../src/core/sources/position.js";
import { parseCarry } from "../../../../src/core/sources/progress.js";
import { makeTmpBox, type TmpBox } from "../../../helpers/test-helpers.js";
import { fakeRecipe, okResult, posting, quietSend, POSTING_SCHEMA, writeRecordSchema, writeSourceCard, type FakeRecipe } from "../../../helpers/source-fixtures.js";

/** Capture console.log and console.error lines while `fn` runs. */
async function captured<T>(fn: () => Promise<T>): Promise<{ value: T; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  const { log, error } = console;
  console.log = (...args) => { out.push(args.join(" ")); };
  console.error = (...args) => { err.push(args.join(" ")); };
  try {
    return { value: await fn(), out, err };
  } finally {
    console.log = log;
    console.error = error;
  }
}

async function jobsBox(t: Test): Promise<{ box: TmpBox; recipe: FakeRecipe }> {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await writeRecordSchema(box.root, { name: "posting", schema: POSTING_SCHEMA });
  await writeSourceCard(box.root, { name: "jobs", frontmatter: ["recipe: jobs", "schema: posting", "returns: full-set"] });
  return { box, recipe: fakeRecipe() };
}

const run = (box: TmpBox, recipe: FakeRecipe) => captured(() => runSourceRun(box.root, { name: "jobs", options: {}, env: {}, launch: recipe.launch, send: quietSend }));

/** A watch run. The command appends its stdin to `seen` and fails when `fail` exists. */
async function watch(box: TmpBox, { carryIn, schedule }: { carryIn: string; schedule?: string }): Promise<{ code: number; carryOut: string | null; seen: string[] }> {
  const dir = path.join(box.root, "_tmp");
  await fs.mkdir(dir, { recursive: true });
  const carryOutFile = path.join(dir, "carry-out");
  const seenFile = path.join(dir, "seen");
  // Each run has a fresh carry file, and so a fresh "already ran" mark beside it.
  await fs.rm(carryOutFile, { force: true });
  await fs.rm(`${carryOutFile}.watch%20jobs`, { force: true });
  await fs.rm(seenFile, { force: true });
  const script = `cat >> "${seenFile}"; test ! -e "${path.join(dir, "fail")}"`;
  const env = { PATH: process.env.PATH, BBX_CARRY_IN: carryIn, BBX_CARRY_OUT: carryOutFile, ...(schedule === undefined ? {} : { BBX_SCHEDULE_NAME: schedule }) };
  const { value: code } = await captured(() => runSourceWatch(box.root, { name: "jobs", command: ["sh", "-c", script], options: { kind: ["added"], match: [] }, env }));
  const read = async (file: string) => fs.readFile(file, "utf8").catch(() => null);
  const seen = ((await read(seenFile)) ?? "").split("\n").filter((line) => line !== "").map((line) => {
    const change: unknown = JSON.parse(line);
    return typeof change === "object" && change !== null && "id" in change ? String(change.id) : "?";
  });
  return { code, carryOut: seqOf(await read(carryOutFile)), seen };
}

/** The sequence number in the progress a watch over `jobs` wrote, or null when it wrote none. The store's id is random. */
function seqOf(carry: string | null): string | null {
  if (carry === null) return null;
  const parsed = parseCarry(carry);
  const at = parsed.kind === "progress" ? parsed.progress.watch?.["jobs"]?.at : undefined;
  return at === undefined ? `not progress: ${carry}` : String(parsePosition(at)?.seq);
}

void test("baseline, a new record, no change: exit codes and the change log", async (t) => {
  const { box, recipe } = await jobsBox(t);
  recipe.next(okResult([posting("p1", "Designer"), posting("p2", "Engineer")]));
  // A baseline adds a `status` line, so it is not a no-change run.
  t.check(await run(box, recipe), { value: 0, out: ["jobs: ok (baseline), 2 read, 0 added, 0 changed, 0 left, 1 change line(s)"], err: [] });

  recipe.next(okResult([posting("p1", "Designer"), posting("p2", "Engineer"), posting("p3", "Design lead")]));
  t.check((await run(box, recipe)).value, 0);

  recipe.next(okResult([posting("p1", "Designer"), posting("p2", "Engineer"), posting("p3", "Design lead")]));
  t.check((await run(box, recipe)).value, 75);

  const changes = await captured(() => runSourceChanges(box.root, { name: "jobs", options: { after: "1", kind: [] } }));
  t.check(changes.out.map((line): unknown => JSON.parse(line)), [
    { seq: 2, at: isoDate(), kind: "added", id: "p3", data: { title: "Design lead" } },
  ]);
  // The recipe is told what the store holds, so it can skip unchanged items.
  t.check(recipe.requests[2]?.known, { p1: null, p2: null, p3: null });
});

void test("a watch starts at the end of the log, sees a change once, and re-reads after its command fails", async (t) => {
  const { box, recipe } = await jobsBox(t);
  recipe.next(okResult([posting("p1", "Designer")]));
  await run(box, recipe);

  // First run: no position. Nothing is passed; the position is the end of the log.
  t.check(await watch(box, { carryIn: "" }), { code: 0, carryOut: "1", seen: [] });

  recipe.next(okResult([posting("p1", "Designer"), posting("p2", "Design lead")]));
  await run(box, recipe);

  // The command fails: the position does not move.
  await fs.writeFile(path.join(box.root, "_tmp", "fail"), "");
  t.check(await watch(box, { carryIn: "1" }), { code: 1, carryOut: null, seen: ["p2"] });

  // The next run delivers the missed change and moves the position.
  await fs.rm(path.join(box.root, "_tmp", "fail"));
  t.check(await watch(box, { carryIn: "1" }), { code: 0, carryOut: "2", seen: ["p2"] });

  // Nothing twice after a success.
  t.check(await watch(box, { carryIn: "2" }), { code: 0, carryOut: "2", seen: [] });
});

void test("a watch refuses a malformed position and reads nothing", async (t) => {
  const { box, recipe } = await jobsBox(t);
  recipe.next(okResult([posting("p1", "Designer")]));
  await run(box, recipe);
  t.check(await watch(box, { carryIn: "soon" }), { code: 1, carryOut: null, seen: [] });
});

void test("a site failure is exit 0 and changes no record; an invalid result is exit 1", async (t) => {
  const { box, recipe } = await jobsBox(t);
  recipe.next(okResult([posting("p1", "Designer")]));
  await run(box, recipe);
  recipe.next({ kind: "auth-required", reason: "logged-out", fixableBy: "person" });
  t.check(await run(box, recipe), { value: 0, out: ["jobs: auth-required (logged-out)"], err: [] });
  recipe.next({ raw: { kind: "ok", records: "many" } });
  const bad = await run(box, recipe);
  t.check(bad, { value: 1, out: [], err: [any(String).startsWith('Error: source "jobs" did not run: the recipe returned an invalid result')] });
  // Records that fail the schema are the site's change, recorded as such.
  recipe.next(okResult([{ id: "p9", data: { name: "no title" } }]));
  t.check((await run(box, recipe)).out, [any(String).startsWith("jobs: changed (1 record(s) do not match the schema: p9: ")]);
});

void test("a new watch delivers a change that landed after its card was created and before its first run", async (t) => {
  const { box, recipe } = await jobsBox(t);
  recipe.next(okResult([posting("p1", "Designer")]));
  await run(box, recipe);
  recipe.next(okResult([posting("p1", "Designer"), posting("p2", "Old news")]));
  await run(box, recipe);
  // The watch's schedule card is created now: p2 is history to it.
  const card = path.join(box.root, "_config", "schedules", "jobs-watch.scheduled-script.card");
  await fs.writeFile(card, '---\ncron: "0 8 * * *"\nruns: bbx source watch jobs --each -- true\n---\n');
  // The box clock is the real clock here; a run stamped a second later is after the card.
  process.env.BBX_TIME = new Date(Date.now() + 1000).toISOString();
  t.teardown(() => { delete process.env.BBX_TIME; });
  recipe.next(okResult([posting("p1", "Designer"), posting("p2", "Old news"), posting("p3", "Design lead")]));
  await run(box, recipe);
  // First run, no position: p3 is delivered, p2 is not.
  t.check(await watch(box, { carryIn: "", schedule: "jobs-watch" }), { code: 0, carryOut: "3", seen: ["p3"] });
});

void test("a dry run runs the command with notices printed; a scheduled watch over a building source does not run it", async (t) => {
  const { box, recipe } = await jobsBox(t);
  recipe.next(okResult([posting("p1", "Designer")]));
  await run(box, recipe);
  const dir = path.join(box.root, "_tmp");
  await fs.mkdir(dir, { recursive: true });
  const carryOutFile = path.join(dir, "carry-out");
  const envFile = path.join(dir, "env");
  const tryWatch = async (options: { dryRun?: boolean }, carryIn?: string) => {
    await fs.rm(carryOutFile, { force: true });
    await fs.rm(`${carryOutFile}.watch%20jobs`, { force: true });
    await fs.rm(envFile, { force: true });
    const script = `echo "$BBX_NOTIFY_DRY_RUN|$BBX_CHANGE_KIND|$BBX_CHANGE_ID|$BBX_SOURCE_LATEST|\${BBX_CARRY_OUT:-none}" >> "${envFile}"`;
    const env = { PATH: process.env.PATH, BBX_CARRY_IN: carryIn ?? "", BBX_CARRY_OUT: carryOutFile };
    const result = await captured(() => runSourceWatch(box.root, { name: "jobs", command: ["sh", "-c", script], options: { kind: ["added"], match: [], each: true, ...options }, env }));
    const read = (file: string) => fs.readFile(file, "utf8").then((text) => text.trim(), () => null);
    return { code: result.value, err: result.err, ran: await read(envFile), carryOut: await read(carryOutFile) };
  };
  // Only a baseline is stored, so nothing is waiting: the dry run tries the command on a stored record.
  t.check(await tryWatch({ dryRun: true }), {
    code: 0,
    err: [any(String).startsWith("dry run: notices are printed, not sent"), 'no change to try: using the stored record p1 as a sample "added" change'],
    ran: "1|added|p1|ok|none",
    carryOut: null,
  });
  // A real change: a dry run passes it and leaves it for the real run.
  recipe.next(okResult([posting("p1", "Designer"), posting("p2", "Design lead")]));
  await run(box, recipe);
  t.check((await tryWatch({ dryRun: true })).ran, "1|added|p2|ok|none");
  // A source still marked building, with no --dry-run (its schedule): the command can write a card or start an
  // agent, so it is not run. The watch says what it would have passed, and keeps no position.
  await writeSourceCard(box.root, { name: "jobs", frontmatter: ["recipe: jobs", "schema: posting", "returns: full-set", "operating: building"] });
  const building = await tryWatch({}, "1");
  t.check({ code: building.code, ran: building.ran, carryOut: building.carryOut, err: building.err }, {
    code: 0,
    ran: null,
    carryOut: null,
    err: ["source jobs is still marked building: the command was not run and this watch's position is not kept. It would have received 1 line. Try the command with --dry-run; bbx source start jobs when it works."],
  });
  // Asked for, the command does run over a building source.
  t.check((await tryWatch({ dryRun: true }, "1")).ran, "1|added|p2|ok|none");
});
