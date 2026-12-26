// The report command: it writes the committed page's data from made-up cases
// only, and refuses input it cannot count (plan:fast-cheap-box, Track 2).

import { mkdir, readdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { test } from "tap";
import { any, str } from "@ianbicking/tap-check/check";
import { buildPageData, pageJson } from "../../../../src/dev/replay-bench/main/report/page-data.js";
import { parseRunLine, readRuns } from "../../../../src/dev/replay-bench/main/report/read-runs.js";
import { summarize } from "../../../../src/dev/replay-bench/main/report/summary.js";
import { summaryTable } from "../../../../src/dev/replay-bench/main/report/table.js";
import { runReportCommand } from "../../../../src/dev/replay-bench/main/report.js";
import { run } from "./run-fixture.js";

void test("one run from a real box stops the page being written", async (t) => {
  const dir = t.testdir({});
  const page = join(dir, "page");
  await mkdir(page);
  const file = join(dir, "runs.jsonl");
  await writeFile(file, [run({}), run({ origin: "recorded" })].map((record) => JSON.stringify(record)).join("\n"));
  await t.checkThrows(() => runReportCommand(["--runs", file, "--page", page]), "RecordedRunOnPageError");
  // The made-up run is not written either: a partial page would hide the refusal.
  t.check(await readdir(page), []);
});

void test("a line that is not a run names its place", async (t) => {
  // An origin outside the two known ones must not reach the page's check.
  const line = JSON.stringify({ ...run({}), origin: "unknown" });
  await t.checkThrows(() => parseRunLine(line, "runs.jsonl:4"), "InvalidRunLineError: runs.jsonl:4: not a valid run record");
});

void test("the same run given twice is refused", async (t) => {
  const line = JSON.stringify(run({}));
  const dir = t.testdir({ "a.jsonl": line, "b.jsonl": line });
  await t.checkThrows(() => readRuns([dir]), "DuplicateRunError");
});

void test("a file named beside its own directory is read once", async (t) => {
  const record = run({});
  const dir = t.testdir({ "a.jsonl": `${JSON.stringify(record)}\n` });
  t.check(await readRuns([dir, join(dir, "a.jsonl")]), [record]);
});

void test("the page's data has no home directory in it", async (t) => {
  const json = pageJson(buildPageData([run({ error: `no such file ${homedir()}/box/a.md` })], "opus"));
  const { runs } = JSON.parse(json);
  t.check(String(runs[0].error), "no such file ~/box/a.md");
  // A long error keeps only its end, which can cut the path in the middle.
  const cut = pageJson(buildPageData([run({ error: `s/${basename(homedir())}/box/a.md` })], "opus"));
  t.check(String(JSON.parse(cut).runs[0].error), "s/…/box/a.md");
});

void test("the table says what is missing", async (t) => {
  const [, row] = summaryTable(summarize([run({ costUsd: null, turns: [] })])).split("\n");
  // No price reads as words, not $0; no answer reads as a problem.
  t.check(row ?? "", str`chat-lookup  opus   1 (too few to conclude from)${any(String)}no listed price  1/1     missing answers: 1`);
});
