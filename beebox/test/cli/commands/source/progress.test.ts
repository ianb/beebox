// # Several source commands in one schedule
//
// A schedule has one carry however many commands its `runs:` line holds. Each
// `bbx source watch` and `due` keeps its own entry in it
// (`src/cli/commands/source/progress.ts`). The bug this replaced: one shared
// number, so a short log's position repeated a long log's changes, or a long
// log's position skipped a short log's. See plan:source-runs-and-readers
// (Tracks A and F).

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { runSourceChanges } from "../../../../src/cli/commands/source/changes.js";
import { runSourceStop } from "../../../../src/cli/commands/source/create.js";
import { runSourceWatch, type SourceWatchOptions } from "../../../../src/cli/commands/source/watch.js";
import { saveScriptState, loadScriptState } from "../../../../src/core/schedule/state.js";
import { sourcePaths } from "../../../../src/core/sources/paths.js";
import { runSource } from "../../../../src/core/sources/run/core.js";
import { summarizeSource } from "../../../../src/core/sources/summary.js";
import { makeTmpBox, type TmpBox } from "../../../helpers/test-helpers.js";
import { fakeRecipe, fakeSender, okResult, posting, quietSend, POSTING_SCHEMA, writeRecordSchema, writeSourceCard, type FakeSender } from "../../../helpers/source-fixtures.js";

const SCHEDULE = "both";
const day = (n: number): string => `2026-03-${String(n).padStart(2, "0")}T08:00:00.000Z`;
const names = (prefix: string, count: number): string[] => Array.from({ length: count }, (_, i) => `${prefix}${String(i + 1)}`);

/** A box with sources that have each made `added` changes: a baseline (seq 1), then one change per id. */
async function boxWith(t: Test, sources: Record<string, string[]>): Promise<TmpBox> {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await writeRecordSchema(box.root, { name: "posting", schema: POSTING_SCHEMA });
  for (const [name, ids] of Object.entries(sources)) {
    await writeSourceCard(box.root, { name, frontmatter: [`recipe: ${name}`, "schema: posting", "returns: full-set"] });
    await read(box, { name, ids: [], now: day(1) });
    await read(box, { name, ids, now: day(2) });
  }
  return box;
}

async function read(box: TmpBox, { name, ids, now }: { name: string; ids: string[]; now: string }): Promise<void> {
  const recipe = fakeRecipe();
  recipe.next(okResult(ids.map((id) => posting(id, id))));
  await runSource(box.root, { name, launch: recipe.launch, send: quietSend, now });
}

interface WatchCall {
  name: string;
  options?: Partial<SourceWatchOptions>;
  fail?: boolean;
  /** Fail on the line for this id. */
  failOn?: string;
}

/** One run of a schedule: its commands in order, sharing a carry as the scheduler's do. Returns what each passed. */
async function tick(box: TmpBox, { carry, calls, send }: { carry: string; calls: WatchCall[]; send?: FakeSender }): Promise<{ carry: string; passed: string[][]; codes: number[]; err: string[] }> {
  const dir = await fs.mkdtemp(path.join(box.root, "_tmp-tick-"));
  const carryOut = path.join(dir, "carry-out");
  const env = { PATH: process.env.PATH, BBX_CARRY_IN: carry, BBX_CARRY_OUT: carryOut, BBX_SCHEDULE_NAME: SCHEDULE };
  const passed: string[][] = [];
  const codes: number[] = [];
  const err: string[] = [];
  const { error } = console;
  console.error = (...args) => { err.push(args.join(" ")); };
  try {
    for (const [i, call] of calls.entries()) {
      const seen = path.join(dir, `seen-${String(i)}`);
      const script = `input=$(cat); echo "$input" >> "${seen}"; ${call.fail === true ? "false" : "true"} && case "$input" in *'"id":"${call.failOn ?? "-"}"'*) exit 1;; esac`;
      codes.push(await runSourceWatch(box.root, { name: call.name, command: ["sh", "-c", script], options: { kind: ["added"], match: [], ...call.options }, env, send: send?.send ?? quietSend }));
      const text = await fs.readFile(seen, "utf8").catch(() => "");
      passed.push([...text.matchAll(/"id":"([^"]+)"/g)].flatMap((m) => (m[1] === undefined ? [] : [m[1]])));
    }
  } finally {
    console.error = error;
  }
  return { carry: await fs.readFile(carryOut, "utf8").catch(() => carry), passed, codes, err };
}

async function writeSchedule(box: TmpBox, runs: string): Promise<void> {
  await fs.writeFile(path.join(box.root, "_config/schedules", `${SCHEDULE}.scheduled-script.card`), `---\ncron: "0 8 * * *"\nruns: >-\n  ${runs}\n---\n`);
}

const BOTH = "bbx source watch long -- true; bbx source watch short -- true";

for (const order of [["long", "short"], ["short", "long"]]) {
  void test(`two sources in one schedule, ${order.join(" then ")}: each passes its own changes once`, async (t) => {
    const box = await boxWith(t, { long: names("l", 9), short: names("s", 2) });
    await writeSchedule(box, BOTH);
    const calls = order.map((name) => ({ name, options: { after: "1" } }));
    const first = await tick(box, { carry: "", calls });
    t.check(first.passed, order.map((name) => (name === "long" ? names("l", 9) : names("s", 2))));
    // One new change in each. With one shared number, one of them repeated its log or skipped this change.
    await read(box, { name: "long", ids: names("l", 10), now: day(3) });
    await read(box, { name: "short", ids: names("s", 3), now: day(3) });
    const second = await tick(box, { carry: first.carry, calls });
    t.check(second.passed, order.map((name) => (name === "long" ? ["l10"] : ["s3"])));
  });
}

void test("a watch that fails keeps its place while the next one moves on", async (t) => {
  const box = await boxWith(t, { long: names("l", 3), short: names("s", 2) });
  await writeSchedule(box, BOTH);
  const start = { after: "1" };
  // Under --each, what it handled before the failure is kept too.
  const first = await tick(box, { carry: "", calls: [{ name: "long", options: { ...start, each: true }, failOn: "l2" }, { name: "short", options: start }] });
  t.check([first.passed, first.codes], [[["l1", "l2"], ["s1", "s2"]], [1, 0]]);
  const second = await tick(box, { carry: first.carry, calls: [{ name: "long" }, { name: "short" }] });
  t.check(second.passed, [["l2", "l3"], []]);
});

void test("two watches over one source in one schedule are refused", async (t) => {
  const box = await boxWith(t, { long: names("l", 2) });
  const run = await tick(box, { carry: "", calls: [{ name: "long", options: { after: "1" }, fail: true }, { name: "long", options: { after: "1" } }] });
  // Allowed, the second would have moved the position past what the first failed on.
  t.check([run.codes, run.err], [[1, 2], ["Error: this schedule already ran a watch over long; two watches over one source need a schedule each"]]);
});

void test("an old bare number is used only when one command can have written it", async (t) => {
  const box = await boxWith(t, { long: names("l", 4), short: names("s", 2) });
  await writeSchedule(box, "bbx source watch long -- true");
  t.check((await tick(box, { carry: "3", calls: [{ name: "long" }] })).passed, [["l3", "l4"]]);
  // With two commands nobody can say whose "3" it is. Taken as long's it would skip l1 and l2 if it was short's.
  await writeSchedule(box, BOTH);
  const run = await tick(box, { carry: "3", calls: [{ name: "long" }, { name: "short" }] });
  t.check(run.passed, [names("l", 4), names("s", 2)]);
  t.check(run.err[0], any(String).includes("does not say whose it is"));
});

// Found in review: the second watch's success wrote progress without the first, which then looked new and started from its card's date.
void test("at the upgrade, a watch that fails still starts over next time", async (t) => {
  const box = await boxWith(t, { long: names("l", 3), short: names("s", 2) });
  await writeSchedule(box, BOTH);
  const first = await tick(box, { carry: "3", calls: [{ name: "long", fail: true }, { name: "short" }] });
  t.check([first.passed, first.codes], [[names("l", 3), names("s", 2)], [1, 0]]);
  t.check((await tick(box, { carry: first.carry, calls: [{ name: "long" }, { name: "short" }] })).passed, [names("l", 3), []]);
});

// The scheduler cuts a carry at 4 KB, which would lose every reader's place.
void test("a watch with no room to remember its place passes nothing", async (t) => {
  const box = await boxWith(t, { long: names("l", 2) });
  const carry = JSON.stringify({ due: { "library/due/2d": "x".repeat(4020) } });
  const run = await tick(box, { carry, calls: [{ name: "long", options: { after: "1" } }] });
  t.check([run.codes, run.passed, run.carry === carry ? "carry kept" : "carry changed"], [[1], [[]], "carry kept"]);
});

void test("a rebuilt store: the watch passes what is kept and says why", async (t) => {
  const box = await boxWith(t, { long: names("l", 4) });
  await writeSchedule(box, "bbx source watch long -- true");
  const { carry } = await tick(box, { carry: "", calls: [{ name: "long", options: { after: "1" } }] });
  await fs.rm(sourcePaths(box.root, "long").storeDir, { recursive: true });
  await read(box, { name: "long", ids: [], now: day(4) });
  await read(box, { name: "long", ids: ["n1"], now: day(5) });
  const run = await tick(box, { carry, calls: [{ name: "long" }] });
  t.check([run.passed, run.err], [[["n1"]], [any(String).includes("belongs to another store")]]);
});

void test("a flood is held: nothing is passed, the person hears once, and only an edit of the command releases it", async (t) => {
  const box = await boxWith(t, { long: names("l", 6) });
  await writeSchedule(box, "bbx source watch long --max 5 -- true");
  const send = fakeSender();
  send.reachable = false;
  const held = (carry: string, options: Partial<SourceWatchOptions>) => tick(box, { carry, send, calls: [{ name: "long", options }] });
  // The notice reached nobody, so the next run sends it again.
  const first = await held("", { after: "1", max: "5" });
  t.check([first.passed, first.codes, send.sent], [[[]], [0], []]);
  send.reachable = true;
  const second = await held(first.carry, { max: "5" });
  const third = await held(second.carry, { max: "5" });
  t.check([second.passed, third.passed, send.sent], [[[]], [[]], ["long has 6 changes at once"]]);
  t.check(third.err[0], any(String).includes("edit the command on the schedule card: --max <n> to pass them, or --after "));

  // Old changes are pruned until what is left is under the limit. It stays held: the rest must not go out as if nothing had happened.
  const log = path.join(sourcePaths(box.root, "long").storeDir, "changes.jsonl");
  const lines = (await fs.readFile(log, "utf8")).trim().split("\n");
  await fs.writeFile(log, `${lines.slice(3).join("\n")}\n`);
  const fourth = await held(third.carry, { max: "5" });
  t.check(fourth.passed, [[]]);

  // A higher limit passes them, and says what was lost meanwhile.
  const released = await held(fourth.carry, { max: "10" });
  t.check(released.passed, [["l3", "l4", "l5", "l6"]]);
  t.check(released.err, [any(String).includes("changes 2 to 3 were pruned")]);

  // Or --after skips them: nothing goes out, and the watch goes on from there.
  const end = (await summarizeSource(box.root, "long")).position;
  const skipped = await held(fourth.carry, { max: "5", after: end });
  t.check([skipped.passed, (await held(skipped.carry, { max: "5", after: end })).err], [[[]], []]);
});

void test("a dry run tries no more than the limit", async (t) => {
  const box = await boxWith(t, { long: names("l", 6) });
  const run = await tick(box, { carry: "", calls: [{ name: "long", options: { after: "1", max: "2", dryRun: true, each: true } }] });
  t.check(run.passed, [["l1", "l2"]]);
  t.check(run.err.at(-1), "trying the first 2 of 6 changes (--max)");
});

/** `bbx source changes --json`, parsed. */
async function changes(box: TmpBox, after?: string): Promise<{ position: string; gap: string | null; ids: string[] }> {
  const out: string[] = [];
  const { log } = console;
  console.log = (...args) => { out.push(args.join(" ")); };
  try {
    await runSourceChanges(box.root, { name: "long", options: { kind: ["added"], json: true, ...(after === undefined ? {} : { after }) } });
  } finally {
    console.log = log;
  }
  const parsed: { position: string; gap: string | null; changes: { id: string }[] } = JSON.parse(out.join("\n"));
  return { position: parsed.position, gap: parsed.gap, ids: parsed.changes.map((change) => change.id) };
}

void test("a reader that is not a schedule saves the position it is given", async (t) => {
  const box = await boxWith(t, { long: names("l", 2) });
  const first = await changes(box);
  t.check([first.ids, first.gap], [["l1", "l2"], null]);
  await read(box, { name: "long", ids: names("l", 3), now: day(3) });
  t.check((await changes(box, first.position)).ids, ["l3"]);
  // Another source's position is noticed.
  t.check((await changes(box, "00000000:3")).gap, any(String).includes("belongs to another store"));
});

void test("status lists who reads a source; stop leaves a schedule that reads another source on", async (t) => {
  const box = await boxWith(t, { long: names("l", 4), short: names("s", 2) });
  await writeSchedule(box, BOTH);
  const { carry } = await tick(box, { carry: "", calls: [{ name: "long", options: { after: "1" } }, { name: "short", options: { after: "1" } }] });
  const state = await loadScriptState(box.root, SCHEDULE);
  await saveScriptState({ boxRoot: box.root, scriptName: SCHEDULE, state: { ...state, carry, lastRun: day(3) } });
  await read(box, { name: "long", ids: names("l", 6), now: day(4) });
  t.check((await summarizeSource(box.root, "long")).readers, [{ schedule: SCHEDULE, kind: "watch", enabled: true, lastRun: day(3), waiting: 2 }]);
  t.check((await summarizeSource(box.root, "short")).readers, [{ schedule: SCHEDULE, kind: "watch", enabled: true, lastRun: day(3), waiting: 0 }]);

  const { log } = console;
  console.log = () => { /* the command's text is not under test here */ };
  try {
    await runSourceStop(box.root, { name: "long", reason: undefined });
  } finally {
    console.log = log;
  }
  t.check((await summarizeSource(box.root, "short")).readers.map((reader) => reader.enabled), [true]);
  const run = await tick(box, { carry, calls: [{ name: "long" }, { name: "short" }] });
  t.check([run.passed, run.codes, run.err], [[[], []], [0, 0], ["source long is stopped; nothing was passed and this watch keeps its place"]]);
});
