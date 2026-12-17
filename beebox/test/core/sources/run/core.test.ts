// # runSource: the run's own failures, and what a run leaves in the box
//
// `runSource` (`src/core/sources/run/core.ts`) throws only when the run's
// machinery fails; a site failure is a recorded outcome. The store it writes
// is outside git.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import { execSync } from "node:child_process";
import { runSourceRun, type SourceRunOptions } from "../../../../src/cli/commands/source/run.js";
import { runSource } from "../../../../src/core/sources/run/core.js";
import { loadStore } from "../../../../src/core/sources/store/core.js";
import { sourcePaths } from "../../../../src/core/sources/paths.js";
import { makeTmpBox, type TmpBox } from "../../../helpers/test-helpers.js";
import { fakeRecipe, okResult, quietSend, ran, posting, POSTING_SCHEMA, writeRecordSchema, writeSourceCard } from "../../../helpers/source-fixtures.js";

const NOW = "2026-03-01T08:00:00.000Z";

async function boxWith(t: Test, frontmatter: string[]): Promise<TmpBox> {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await writeRecordSchema(box.root, { name: "posting", schema: POSTING_SCHEMA });
  await writeSourceCard(box.root, { name: "jobs", frontmatter });
  return box;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

void test("a run stores records outside git", async (t) => {
  const box = await boxWith(t, ["recipe: jobs", "schema: posting", "returns: full-set"]);
  const recipe = fakeRecipe();
  recipe.next(okResult([posting("p1", "Designer")]));
  await runSource(box.root, { name: "jobs", launch: recipe.launch, send: quietSend, now: NOW });
  t.check((await loadStore(sourcePaths(box.root, "jobs").storeDir)).records, [{ id: "p1", data: { title: "Designer" }, firstSeen: NOW, lastSeen: NOW }]);
  const status = execSync("git status --porcelain --untracked-files=all -- _config/sources", { cwd: box.root }).toString().trim().split("\n");
  t.check(status, ["?? _config/sources/.gitkeep", "?? _config/sources/jobs.source.card", "?? _config/sources/schemas/posting.schema.json"]);
});

void test("a dry run stores nothing and reports the changes", async (t) => {
  const box = await boxWith(t, ["recipe: jobs", "schema: posting", "returns: full-set"]);
  const recipe = fakeRecipe();
  recipe.next(okResult([posting("p1", "Designer")]));
  await runSource(box.root, { name: "jobs", launch: recipe.launch, send: quietSend, now: NOW });
  recipe.next(okResult([posting("p2", "Engineer")]));
  const dry = ran(await runSource(box.root, { name: "jobs", launch: recipe.launch, send: quietSend, now: NOW, dryRun: true, recipe: "jobs-candidate" }));
  t.check(dry.changes.map((c) => c.kind), ["added"]);
  // The CLI's dry run also says which stored records this read did not return: for a windowed source that is the only sign a candidate reads less.
  recipe.next(okResult([posting("p2", "Engineer")]));
  const lines: string[] = [];
  const { log } = console;
  console.log = (...args) => { lines.push(args.join(" ")); };
  try {
    await runSourceRun(box.root, { name: "jobs", options: { dryRun: true }, env: {}, launch: recipe.launch, send: quietSend });
  } finally {
    console.log = log;
  }
  t.check(lines.slice(0, 3), ["jobs: ok, 1 read, 1 added, 0 changed, 0 left, 1 missing, 1 change line(s)", "targets: complete (the read has no separate targets)", 'missing from this read (the store holds them as current): ["p1"]']);
  t.check(recipe.requests[1]?.recipe, "jobs-candidate");
  t.check((await loadStore(sourcePaths(box.root, "jobs").storeDir)).records.map((r) => r.id), ["p1"]);
});

// A repaired recipe is kept only when both lists say "none", so a candidate that reads less must not look clean.
void test("the CLI's dry run of a candidate that reads too little names what it lacks; --accept-drop settles a real drop", async (t) => {
  const box = await boxWith(t, ["recipe: jobs", "schema: posting", "returns: full-set"]);
  const recipe = fakeRecipe();
  const ids = ["a", "b", "c", "d", "e"];
  recipe.next(okResult(ids.map((id) => posting(id, id))));
  await runSource(box.root, { name: "jobs", launch: recipe.launch, send: quietSend, now: NOW });
  const cli = async (options: SourceRunOptions): Promise<{ code: number; out: string[]; err: string[] }> => {
    recipe.next(okResult([posting("a", "a"), { id: "b", data: { title: 7 } }]));
    const out: string[] = [];
    const err: string[] = [];
    const { log, error } = console;
    console.log = (...args) => { out.push(args.join(" ")); };
    console.error = (...args) => { err.push(args.join(" ")); };
    try {
      return { code: await runSourceRun(box.root, { name: "jobs", options, env: {}, launch: recipe.launch, send: quietSend }), out, err };
    } finally {
      console.log = log;
      console.error = error;
    }
  };
  t.check((await cli({ dryRun: true })).out, [
    "jobs: needs-review (3 of 5 records are not in this read)",
    "not accepted: 3 of 5 records are not in this read",
    'missing from this read (the store holds them as current): ["c","d","e"]',
    any(String).startsWith('records that cannot be used: [{"id":"b","why":"title: '),
    any(String).includes('"status":"needs-review"'),
  ]);
  t.check(await cli({ acceptDrop: true }), { code: 2, out: [], err: ["Error: --accept-drop needs --remaining <n>: how many records the site shows now, as you counted them there"] });
  t.check(await cli({ acceptDrop: true, remaining: "4" }), { code: 1, out: [], err: ['Error: source "jobs" did not run: this read returned 1 record(s), fewer than the 4 given as --remaining. Nothing was stored. Look at the site again'] });
  const accepted = await cli({ acceptDrop: true, remaining: "1" });
  t.check([accepted.code, accepted.out.at(-1)], [0, "accepted: 3 record(s) are gone"]);
});

void test("a windowed source's dry run names only the records this read was first to drop, before retention", async (t) => {
  // Room for two records: a real run would prune what the candidate drops, and the evidence must still name it.
  const box = await boxWith(t, ["recipe: jobs", "schema: posting", "returns: recent", "retention: { records: { count: 2 } }"]);
  const recipe = fakeRecipe();
  const at = (n: number) => `2026-03-0${n}T08:00:00.000Z`;
  recipe.next(okResult([posting("a", "A"), posting("b", "B")]));
  await runSource(box.root, { name: "jobs", launch: recipe.launch, send: quietSend, now: at(1) });
  // The list moved on: a scrolled off, c arrived. The store has room for two, so a is forgotten.
  recipe.next(okResult([posting("b", "B"), posting("c", "C")]));
  await runSource(box.root, { name: "jobs", launch: recipe.launch, send: quietSend, now: at(2) });
  t.check((await loadStore(sourcePaths(box.root, "jobs").storeDir)).records.map((r) => r.id), ["b", "c"]);
  const missing = async (records: ReturnType<typeof posting>[]): Promise<string[]> => {
    recipe.next(okResult(records));
    const dry = ran(await runSource(box.root, { name: "jobs", launch: recipe.launch, send: quietSend, now: at(3), dryRun: true }));
    return dry.state.records.filter((r) => r.offSince === at(3)).map((r) => r.id);
  };
  // A candidate that returns the same list drops nothing; one that returns b and a stranger dropped c.
  t.check(await missing([posting("b", "B"), posting("c", "C")]), []);
  t.check(await missing([posting("b", "B"), posting("x", "X")]), ["c"]);
});

void test("a source that is not active, or declares no schema, does not run", async (t) => {
  const stopped = await boxWith(t, ["recipe: jobs", "schema: posting", "returns: full-set", "operating: stopped"]);
  const recipe = fakeRecipe();
  await t.check(runSource(stopped.root, { name: "jobs", launch: recipe.launch, send: quietSend, now: NOW }).catch(message),
    'source "jobs" did not run: it is stopped; set operating: active on the card to run it again');
  t.check(recipe.requests, []);

  const bare = await boxWith(t, ["recipe: jobs", "returns: full-set"]);
  recipe.next(okResult([]));
  await t.check(runSource(bare.root, { name: "jobs", launch: recipe.launch, send: quietSend, now: NOW }).catch(message),
    'source "jobs" did not run: neither the card nor the recipe says its schema; add schema: to the card');
  await t.check(runSource(bare.root, { name: "nope", launch: recipe.launch, send: quietSend, now: NOW }).catch(message),
    'no source named "nope" (_config/sources/nope.source.card does not exist); bbx source list shows the sources');
});

void test("a schema edit that stored records fail refuses the run and names both ways out", async (t) => {
  const box = await boxWith(t, ["recipe: jobs", "schema: posting", "returns: full-set"]);
  const recipe = fakeRecipe();
  recipe.next(okResult([posting("p1", "Designer")]));
  await runSource(box.root, { name: "jobs", launch: recipe.launch, send: quietSend, now: NOW });
  await writeRecordSchema(box.root, { name: "posting", schema: { ...POSTING_SCHEMA, required: ["title", "company"] } });
  recipe.next(okResult([{ id: "p1", data: { title: "Designer", company: "Acme" } }]));
  await t.check(runSource(box.root, { name: "jobs", launch: recipe.launch, send: quietSend, now: NOW }).catch(message),
    'source "jobs" did not run: its schema changed and 1 stored record(s) do not match it (company: Invalid input: expected string, received undefined). ' +
      "Nothing was stored. Restore the schema, or run with --rebaseline to archive the old store and start again");
});
