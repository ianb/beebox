// # Reading a source: records, status, marks, due dates and "cannot tell"
//
// The read commands answer from the store and never reach a site. `records
// --max-age` and `due --max-age` exit 3 with an `Inconclusive:` line when the
// data is older than the caller allows. `due` hands a record over once per
// date. See plan:web-data-sources (Track C).

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { runSourceDue } from "../../../../src/cli/commands/source/due.js";
import { runSourceMark } from "../../../../src/cli/commands/source/mark.js";
import { runSourceList, runSourceRecords, runSourceStatus } from "../../../../src/cli/commands/source/read.js";
import { runSource } from "../../../../src/core/sources/run/core.js";
import { sourcePaths } from "../../../../src/core/sources/paths.js";
import { loadStore } from "../../../../src/core/sources/store/core.js";
import { findInconclusiveLine } from "../../../../src/shared/inconclusive.js";
import { parseCarry } from "../../../../src/core/sources/progress.js";
import { makeTmpBox, type TmpBox } from "../../../helpers/test-helpers.js";
import { fakeRecipe, okResult, quietSend, ran, writeRecordSchema, writeSourceCard, type FakeRecipe } from "../../../helpers/source-fixtures.js";

const LOAN = { type: "object", required: ["title", "due"], properties: { title: { type: "string" }, due: { type: "string" } } };
const loan = (id: string, dueDate: string) => ({ id, data: { title: `Book ${id}`, due: dueDate } });
const day = (n: number) => `2026-03-${String(n).padStart(2, "0")}T08:00:00.000Z`;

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

/** Set the box clock (`BBX_TIME`) for the commands that read it. */
function at(t: Test, time: string): void {
  const before = process.env.BBX_TIME;
  process.env.BBX_TIME = time;
  t.teardown(() => {
    if (before === undefined) delete process.env.BBX_TIME;
    else process.env.BBX_TIME = before;
  });
}

async function libraryBox(t: Test): Promise<{ box: TmpBox; recipe: FakeRecipe }> {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  // The box's own zone decides which calendar day a date with no time falls on.
  await fs.writeFile(path.join(box.root, "_config", "box.json"), JSON.stringify({ timezone: "America/Los_Angeles" }));
  await writeRecordSchema(box.root, { name: "loan", schema: LOAN });
  await writeSourceCard(box.root, { name: "library", frontmatter: ["recipe: library", "schema: loan", "returns: full-set", "gone-after: 1"] });
  return { box, recipe: fakeRecipe() };
}

const jsonLines = (lines: string[]): unknown[] => lines.map((line): unknown => JSON.parse(line));

void test("records: a header with asOf, then records; marks; a past time; gone records on request", async (t) => {
  const { box, recipe } = await libraryBox(t);
  recipe.next(okResult([loan("a", "2026-03-07"), loan("b", "2026-03-20")]));
  await runSource(box.root, { name: "library", launch: recipe.launch, send: quietSend, now: day(1) });
  recipe.next(okResult([loan("a", "2026-03-28")]));
  await runSource(box.root, { name: "library", launch: recipe.launch, send: quietSend, now: day(3) });
  at(t, day(3));
  t.check((await captured(() => runSourceMark(box.root, { name: "library", id: "a", mark: "starred", clear: false }))).value, 0);
  t.check(await captured(() => runSourceMark(box.root, { name: "library", id: "zz", mark: "seen", clear: false })), {
    value: 1, out: [], err: ['Error: source "library" holds no record with id "zz"; bbx source records library lists them'],
  });

  const now = await captured(() => runSourceRecords(box.root, { name: "library", options: { marks: true } }));
  t.check(jsonLines(now.out), [
    { source: "library", asOf: day(3), latest: "ok", count: 1 },
    { id: "a", data: { title: "Book a", due: "2026-03-28" }, firstSeen: day(1), lastSeen: day(3), marks: ["starred"] },
  ]);
  const then = await captured(() => runSourceRecords(box.root, { name: "library", options: { at: day(2) } }));
  t.check(jsonLines(then.out).slice(1).map((r) => (typeof r === "object" && r !== null && "data" in r ? r.data : null)), [
    { title: "Book a", due: "2026-03-07" },
    { title: "Book b", due: "2026-03-20" },
  ]);
  const withGone = await captured(() => runSourceRecords(box.root, { name: "library", options: { includeGone: true, id: "b" } }));
  t.check(jsonLines(withGone.out)[1], { id: "b", data: { title: "Book b", due: "2026-03-20" }, firstSeen: day(1), lastSeen: day(1), gone: { at: day(3), kind: "gone" } });
});

void test("records --max-age: fresh data prints; old data is exit 3 with a line the scheduler recognizes", async (t) => {
  const { box, recipe } = await libraryBox(t);
  recipe.next(okResult([loan("a", "2026-03-07")]));
  await runSource(box.root, { name: "library", launch: recipe.launch, send: quietSend, now: day(1) });
  at(t, day(5));
  t.check((await captured(() => runSourceRecords(box.root, { name: "library", options: { maxAge: "7d" } }))).value, 0);
  const stale = await captured(() => runSourceRecords(box.root, { name: "library", options: { maxAge: "2d" } }));
  t.check(stale, { value: 3, out: [], err: ["Inconclusive: source library — last read 4d ago; the limit is 2d; nothing decided"] });
  t.check(findInconclusiveLine(stale.err.join("\n")), stale.err[0]);
});

void test("status and list say what is failing and since when", async (t) => {
  const { box, recipe } = await libraryBox(t);
  recipe.next(okResult([loan("a", "2026-03-07")]));
  await runSource(box.root, { name: "library", launch: recipe.launch, send: quietSend, now: day(1) });
  recipe.next({ kind: "auth-required", reason: "logged-out", fixableBy: "person" });
  await runSource(box.root, { name: "library", launch: recipe.launch, send: quietSend, now: day(2) });
  at(t, day(4));
  t.check((await captured(() => runSourceList(box.root, { json: false }))).out, ["library: auth-required since 2d ago; last read 3d ago; 1 record(s)"]);
  const status = (await captured(() => runSourceStatus(box.root, { name: "library", json: false }))).out.join("\n");
  t.check(status.replace(/position: [\da-f]{8}:/, "position: <store>:"), `library: auth-required since 2d ago; last read 3d ago; 1 record(s)
  card: _config/sources/library.source.card; recipe: library
  failing: auth-required (logged-out) since ${day(2)}; the person was told ${day(2)}
  read by no schedule; a view, a trick or a reader with its own position may read it
  position: <store>:2
  run ${day(2)}: auth-required (logged-out)
  run ${day(1)}: ok (baseline) 1 read, 0 added, 0 changed, 0 left`);
});

/** How many record-and-date keys the progress of `due --field due --within 2d` holds. */
function deliveredCount(carry: string): number {
  const parsed = parseCarry(carry);
  const keys = parsed.kind === "progress" ? (parsed.progress.due?.["library/due/2d"] ?? "") : "";
  return keys.split(" ").filter((key) => key !== "").length;
}

/** A `due` run on `today`. The command appends the record's title to `seen` and fails while `fail` exists. */
async function due(box: TmpBox, opts: { today: string; carryIn: string; maxAge?: string }): Promise<{ code: number; carryOut: number; seen: string[]; err: string[] }> {
  const dir = path.join(box.root, "_tmp");
  await fs.mkdir(dir, { recursive: true });
  const carryOutFile = path.join(dir, "carry-out");
  const seenFile = path.join(dir, "seen");
  await fs.rm(seenFile, { force: true });
  await fs.rm(carryOutFile, { force: true });
  for (const file of await fs.readdir(dir)) if (file.startsWith("carry-out.")) await fs.rm(path.join(dir, file));
  process.env.BBX_TIME = opts.today;
  const script = `test ! -e "${path.join(dir, "fail")}" && echo "$BBX_RECORD_TITLE due $BBX_RECORD_DUE" >> "${seenFile}"`;
  const env = { PATH: process.env.PATH, BBX_CARRY_IN: opts.carryIn, BBX_CARRY_OUT: carryOutFile };
  const options = { field: "due", within: "2d", ...(opts.maxAge === undefined ? {} : { maxAge: opts.maxAge }) };
  const run = await captured(() => runSourceDue(box.root, { name: "library", command: ["sh", "-c", script], options, env }));
  const read = async (file: string) => fs.readFile(file, "utf8").catch(() => "");
  return { code: run.value, carryOut: deliveredCount(await read(carryOutFile)), seen: (await read(seenFile)).split("\n").filter((l) => l !== ""), err: run.err };
}

void test("due: once per record and date, again when the date moves, never for a dismissed record", async (t) => {
  const { box, recipe } = await libraryBox(t);
  at(t, day(1));
  recipe.next(okResult([loan("a", "2026-03-07T00:00:00Z"), loan("b", "2026-03-20T00:00:00Z"), loan("c", "2026-03-07T00:00:00Z")]));
  await runSource(box.root, { name: "library", launch: recipe.launch, send: quietSend, now: day(1) });
  await captured(() => runSourceMark(box.root, { name: "library", id: "c", mark: "dismissed", clear: false }));
  const carry = async () => fs.readFile(path.join(box.root, "_tmp", "carry-out"), "utf8");

  // Four days ahead: nothing is within two days.
  t.check(await due(box, { today: day(3), carryIn: "" }), { code: 0, carryOut: 0, seen: [], err: [] });
  // Two days ahead: a is handed over; c is dismissed.
  t.check(await due(box, { today: "2026-03-05T08:00:00.000Z", carryIn: "" }), { code: 0, carryOut: 1, seen: ["Book a due 2026-03-07T00:00:00Z"], err: [] });
  const delivered = await carry();
  // The next day it is not handed over again.
  t.check(await due(box, { today: "2026-03-06T08:00:00.000Z", carryIn: delivered }), { code: 0, carryOut: 1, seen: [], err: [] });

  // The book is renewed, and later comes due again: a new date, a new reminder.
  recipe.next(okResult([loan("a", "2026-03-12T00:00:00Z"), loan("b", "2026-03-20T00:00:00Z"), loan("c", "2026-03-07T00:00:00Z")]));
  await runSource(box.root, { name: "library", launch: recipe.launch, send: quietSend, now: "2026-03-06T09:00:00.000Z" });
  t.check(await due(box, { today: "2026-03-10T08:00:00.000Z", carryIn: delivered }), { code: 0, carryOut: 1, seen: ["Book a due 2026-03-12T00:00:00Z"], err: [] });

  // A command that fails leaves the record undelivered; the next run hands it over.
  await fs.writeFile(path.join(box.root, "_tmp", "fail"), "");
  t.check(await due(box, { today: "2026-03-18T08:00:00.000Z", carryIn: "" }), { code: 1, carryOut: 0, seen: [], err: [] });
  await fs.rm(path.join(box.root, "_tmp", "fail"));
  t.check(await due(box, { today: "2026-03-18T09:00:00.000Z", carryIn: "" }), { code: 0, carryOut: 1, seen: ["Book b due 2026-03-20T00:00:00Z"], err: [] });

  // Old data: cannot tell. Nothing runs.
  t.check(await due(box, { today: "2026-03-18T09:00:00.000Z", carryIn: "", maxAge: "2d" }), {
    code: 3, carryOut: 0, seen: [], err: ["Inconclusive: source library — last read 12d ago; the limit is 2d; nothing decided"],
  });
});

void test("due: a record missing from the last read waits for the next one, and does not remind twice when it returns", async (t) => {
  const { box, recipe } = await libraryBox(t);
  await writeSourceCard(box.root, { name: "library", frontmatter: ["recipe: library", "schema: loan", "returns: full-set"] });
  const readLoans = async (ids: string[], now: string) => {
    recipe.next(okResult(ids.map((id) => loan(id, "2026-03-10"))));
    await runSource(box.root, { name: "library", launch: recipe.launch, send: quietSend, now });
  };
  const carry = async () => fs.readFile(path.join(box.root, "_tmp", "carry-out"), "utf8");
  await readLoans(["a", "b", "c"], day(7));
  // b is out of the list: returned to the library, or the site's slip.
  await readLoans(["a", "c"], day(8));
  t.check((await due(box, { today: "2026-03-08T20:00:00.000Z", carryIn: "" })).seen, ["Book a due 2026-03-10", "Book c due 2026-03-10"]);
  const first = await carry();
  // b is back and is reminded; c is out for a day and keeps its place.
  await readLoans(["a", "b"], day(9));
  t.check((await due(box, { today: "2026-03-09T20:00:00.000Z", carryIn: first })).seen, ["Book b due 2026-03-10"]);
  const second = await carry();
  await readLoans(["a", "b", "c"], day(10));
  t.check((await due(box, { today: "2026-03-10T20:00:00.000Z", carryIn: second })).seen, []);
});

void test("a rebaseline archives the store and continues the sequence", async (t) => {
  const { box, recipe } = await libraryBox(t);
  recipe.next(okResult([loan("a", "2026-03-07")]));
  await runSource(box.root, { name: "library", launch: recipe.launch, send: quietSend, now: day(1) });
  recipe.next(okResult([loan("a", "2026-03-07"), loan("b", "2026-03-09")]));
  await runSource(box.root, { name: "library", launch: recipe.launch, send: quietSend, now: day(2) });
  recipe.next(okResult([loan("x", "2026-04-01")]));
  const rerun = ran(await runSource(box.root, { name: "library", launch: recipe.launch, send: quietSend, now: day(3), rebaseline: true }));
  // No `gone` for a and b, no `added` for x: one baseline line, numbered after the old log.
  t.check(rerun.changes, [{ seq: 3, at: day(3), kind: "status", status: "baseline" }]);
  const { storeDir } = sourcePaths(box.root, "library");
  t.check((await loadStore(storeDir)).records.map((r) => r.id), ["x"]);
  t.check((await fs.readdir(path.join(storeDir, "archive-2026-03-03"))).toSorted(), ["changes.jsonl", "records.jsonl", "runs.jsonl", "state.json"]);
});

void test("due: a date with no time stays due through its own day; too many due records is refused", async (t) => {
  const { box, recipe } = await libraryBox(t);
  at(t, day(1));
  recipe.next(okResult([loan("a", "2026-03-10")]));
  await runSource(box.root, { name: "library", launch: recipe.launch, send: quietSend, now: day(1) });
  // 6 p.m. on the 10th in the box's zone is already the 11th in UTC: the book is still due today.
  t.check(await due(box, { today: "2026-03-11T02:00:00.000Z", carryIn: "" }), { code: 0, carryOut: 1, seen: ["Book a due 2026-03-10"], err: [] });
  // At 1 a.m. on the 11th in the box's zone the day is over.
  t.check(await due(box, { today: "2026-03-11T09:00:00.000Z", carryIn: "" }), { code: 0, carryOut: 0, seen: [], err: [] });
  // Two days ahead by the box's calendar: on the 8th it is due, on the 7th it is not yet.
  t.check((await due(box, { today: "2026-03-08T20:00:00.000Z", carryIn: "" })).seen, ["Book a due 2026-03-10"]);
  t.check((await due(box, { today: "2026-03-07T20:00:00.000Z", carryIn: "" })).seen, []);

  // The keys of what was handed over must fit the schedule's 4 KB carry: a longer one is cut, and all of it is lost.
  const many = Array.from({ length: 320 }, (_unused, i) => loan(`m${i}`, "2026-03-10T12:00:00Z"));
  recipe.next(okResult(many));
  await runSource(box.root, { name: "library", launch: recipe.launch, send: quietSend, now: "2026-03-09T08:00:00.000Z" });
  t.check(await due(box, { today: "2026-03-09T09:00:00.000Z", carryIn: "" }), {
    code: 1, carryOut: 0, seen: [], err: ["Error: 320 records are due within the window, more than this schedule can remember; use a shorter --within, or a schedule of its own for this command"],
  });
});

void test("records --at says when the log does not reach back that far", async (t) => {
  const { box, recipe } = await libraryBox(t);
  recipe.next(okResult([loan("a", "2026-03-07")]));
  await runSource(box.root, { name: "library", launch: recipe.launch, send: quietSend, now: day(2) });
  at(t, day(3));
  const early = await captured(() => runSourceRecords(box.root, { name: "library", options: { at: day(1) } }));
  t.check({ header: jsonLines(early.out)[0], err: early.err }, {
    header: { source: "library", asOf: day(2), latest: "ok", count: 0, at: day(1), approximate: true },
    err: [`Note: library's change log starts at ${day(2)}; records for an earlier time are not exact.`],
  });
  const later = await captured(() => runSourceRecords(box.root, { name: "library", options: { at: day(2) } }));
  t.check({ header: jsonLines(later.out)[0], err: later.err }, { header: { source: "library", asOf: day(2), latest: "ok", count: 1, at: day(2), approximate: false }, err: [] });
});
