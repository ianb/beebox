// # What a run does when a source starts failing, finishes or vanishes
//
// One response per failing stretch, never one per run: a login gets one
// notice, a changed site wakes a repair agent, a short outage gets nothing.
// Sources that share a login wait for it together. See plan:web-data-sources
// (Track E).

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, containing } from "@ianbicking/tap-check/check";
import { execSync } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { runSourceCreate, runSourceStart } from "../../../../src/cli/commands/source/create.js";
import type { LaunchRecipe } from "../../../../src/core/sources/recipe.js";
import { tellPerson } from "../../../../src/core/sources/respond/tell.js";
import type { AcceptDrop, RunFailure, RunOk, RunResult } from "../../../../src/core/sources/result.js";
import { isWaiting, runSource } from "../../../../src/core/sources/run/core.js";
import { sourcePaths } from "../../../../src/core/sources/paths.js";
import { loadStore, readRuns } from "../../../../src/core/sources/store/core.js";
import { makeTmpBox, type TmpBox } from "../../../helpers/test-helpers.js";
import { fakeRecipe, fakeSender, okResult, posting, POSTING_SCHEMA, ran, writeRecordSchema, writeSourceCard, type FakeSender } from "../../../helpers/source-fixtures.js";

const LOGGED_OUT: RunFailure = { kind: "auth-required", reason: "logged-out", fixableBy: "person" };
const CHANGED: RunFailure = { kind: "changed", detail: "no postings table on the page" };
const DOWN: RunFailure = { kind: "unreachable", detail: "HTTP 503 from jobs.example" };
const at = (day: number, hour: number) => `2026-03-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00.000Z`;
const BASE = ["recipe: jobs", "schema: posting", "returns: full-set"];

async function boxWith(t: Test, sources: Record<string, string[]>): Promise<{ box: TmpBox; sender: FakeSender }> {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await writeRecordSchema(box.root, { name: "posting", schema: POSTING_SCHEMA });
  for (const [name, frontmatter] of Object.entries(sources)) await writeSourceCard(box.root, { name, frontmatter });
  return { box, sender: fakeSender() };
}

/** Run `name` once with the given result; returns "ran", "waiting", or the error message. */
async function run(box: TmpBox, { name, result, now, sender }: { name: string; result: RunResult; now: string; sender: FakeSender }): Promise<string> {
  const recipe = fakeRecipe();
  recipe.next(result);
  try {
    const outcome = await runSource(box.root, { name, launch: recipe.launch, send: sender.send, now });
    return isWaiting(outcome) ? outcome.waiting : "ran";
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

const read = (box: TmpBox, rel: string) => fs.readFile(path.join(box.root, rel), "utf8");

void test("a logout is one notice per episode; a notice that reaches no channel is sent by the next run", async (t) => {
  const { box, sender } = await boxWith(t, { portal: [...BASE, "session: school-portal"] });
  const step = (result: RunResult, now: string) => run(box, { name: "portal", result, now, sender });
  await step(okResult([posting("a", "Field trip form")]), at(1, 8));

  sender.reachable = false;
  t.check(await step(LOGGED_OUT, at(1, 9)), 'source "portal" did not run: the run was stored, but a notice reached no channel (school-portal logged the box out); the next run sends it again');
  sender.reachable = true;
  t.check(await step(LOGGED_OUT, at(1, 10)), "ran");
  t.check(await step(LOGGED_OUT, at(1, 11)), "ran");
  t.check(sender.sent, ["school-portal logged the box out"]);

  // Logging in closes the episode; the next logout is a new one.
  await step(okResult([posting("a", "Field trip form")]), at(2, 8));
  await step(LOGGED_OUT, at(3, 8));
  t.check(sender.sent, ["school-portal logged the box out", "school-portal logged the box out"]);
});

void test("sources that share a session wait while one is logged out, and the person hears once", async (t) => {
  const { box, sender } = await boxWith(t, { announcements: [...BASE, "session: school-portal"], grades: [...BASE, "session: school-portal"], weather: BASE });
  const ok = okResult([]);
  t.check(await run(box, { name: "announcements", result: LOGGED_OUT, now: at(1, 8), sender }), "ran");
  // Within the hour the peer does not try; a source with no session is not held.
  t.check(await run(box, { name: "grades", result: ok, now: at(1, 8), sender }), "waiting for login (session school-portal)");
  t.check(await run(box, { name: "weather", result: ok, now: at(1, 8), sender }), "ran");
  t.check((await readRuns(sourcePaths(box.root, "grades").storeDir)).map((r) => [r.kind, r.detail]), [["skipped", "waiting for login (session school-portal)"]]);
  // After an hour the peer tries, finds the same login wall, and sends no second notice.
  t.check(await run(box, { name: "grades", result: LOGGED_OUT, now: at(1, 10), sender }), "ran");
  t.check(sender.sent, ["school-portal logged the box out"]);
  // The person logs in: the next source to run reads the site, and then nothing waits.
  t.check(await run(box, { name: "grades", result: ok, now: at(1, 12), sender }), "ran");
  t.check(await run(box, { name: "announcements", result: ok, now: at(1, 12), sender }), "ran");
});

void test("a changed site wakes a repair agent once; a second break within a day tells the person", async (t) => {
  const { box, sender } = await boxWith(t, { jobs: BASE });
  const step = (result: RunResult, now: string) => run(box, { name: "jobs", result, now, sender });
  await step(okResult([posting("a", "Designer")]), at(1, 8));
  await step(CHANGED, at(1, 9));
  await step(CHANGED, at(1, 10));
  t.check(await read(box, "_config/schedules/repair-source-jobs-20260301T0900.scheduled-script.card"), `---
at: 2026-03-01T09:00:00.000Z
once: true
description: Repairs the recipe of the source jobs
runs: bbx procedure run source-repair --directive "_config/sources/jobs.source.card"
reason:
  ref: /_config/sources/jobs.source.card
---
`);
  t.check(execSync("git log -1 --format=%s", { cwd: box.root }).toString().trim(), "Source jobs: repair requested");
  t.check(sender.sent, []);
  // Repaired, then broken again the same day: no second wake.
  await step(okResult([posting("a", "Designer")]), at(1, 11));
  await step(CHANGED, at(1, 12));
  t.check(sender.sent, ["jobs stopped working: the site changed"]);
  t.check((await loadStore(sourcePaths(box.root, "jobs").storeDir)).meta.lastRepairAt, at(1, 9));
});

// A recipe that can see its read is wrong and cannot fix it asks for an agent (a paged list that
// comes back short must not be stored as "the rest are gone"). Same wake as a changed site, same once-a-day limit.
void test("a recipe that cannot trust its read wakes the agent for that target, and its records stand", async (t) => {
  const { box, sender } = await boxWith(t, { jobs: BASE });
  const step = (result: RunResult, now: string) => run(box, { name: "jobs", result, now, sender });
  const acme = { ...posting("a", "Designer"), target: "acme" };
  await step(okResult([acme], { coverage: { targets: { acme: "ok" } } }), at(1, 8));
  const SHORT: RunFailure = { kind: "needs-review", detail: "acme: 3 postings where the last read had 40" };
  await step(okResult([], { coverage: { targets: { acme: SHORT } } }), at(1, 9));
  t.check(await read(box, "_config/schedules/repair-source-jobs-20260301T0900.scheduled-script.card"), `---
at: 2026-03-01T09:00:00.000Z
once: true
description: Repairs the recipe of the source jobs
runs: bbx procedure run source-repair --directive
  "_config/sources/jobs.source.card target acme"
reason:
  ref: /_config/sources/jobs.source.card
---
`);
  const store = await loadStore(sourcePaths(box.root, "jobs").storeDir);
  t.check(store.records.map((r) => [r.id, r.gone]), [["a", undefined]]);
  // Still wrong after the day's one wake: the person is told.
  await step(okResult([acme], { coverage: { targets: { acme: "ok" } } }), at(1, 10));
  await step(okResult([], { coverage: { targets: { acme: SHORT } } }), at(1, 11));
  t.check(sender.sent, ["jobs (acme) read something it could not trust"]);
});

void test("an outage is quiet for a day, then one notice; responses: none silences a kind", async (t) => {
  const { box, sender } = await boxWith(t, { jobs: BASE, quiet: [...BASE, "responses:", "  auth-required: none"] });
  const step = (result: RunResult, now: string) => run(box, { name: "jobs", result, now, sender });
  await step(DOWN, at(1, 8));
  await step(DOWN, at(1, 20));
  t.check(sender.sent, []);
  await step(DOWN, at(2, 9));
  await step(DOWN, at(2, 10));
  t.check(sender.sent, ["jobs cannot be read"]);
  await run(box, { name: "quiet", result: LOGGED_OUT, now: at(1, 8), sender });
  t.check(sender.sent, ["jobs cannot be read"]);
});

void test("a failed target gets its own response, named for the target", async (t) => {
  const { box, sender } = await boxWith(t, { jobs: BASE });
  const blocked: RunFailure = { kind: "blocked", detail: "HTTP 403 from globex.example" };
  await run(box, { name: "jobs", result: okResult([{ ...posting("a", "Designer"), target: "acme" }], { coverage: { targets: { acme: "ok", globex: blocked } } }), now: at(1, 8), sender });
  t.check(sender.sent, ["jobs (globex) is being blocked by the site"]);
});

void test("a finished source and a vanished one stop being scheduled, in one commit each", async (t) => {
  const { box, sender } = await boxWith(t, {});
  const dir = path.join(box.root, "src", "tricks", "scripts", "jobs");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, "index.ts"), "// a recipe\n");
  const { log } = console;
  console.log = () => { /* the create confirmation */ };
  try {
    await runSourceCreate(box.root, { name: "parcel", options: { recipe: "jobs", param: [], every: "1h", retainAge: "90d", schema: "posting", returns: "full-set" } });
    await runSourceCreate(box.root, { name: "blog", options: { recipe: "jobs", param: [], every: "1h", retainAge: "90d", schema: "posting", returns: "full-set" } });
    // The parcel stays as created (building): a source can finish before anyone starts it.
    await runSourceStart(box.root, "blog");
  } finally {
    console.log = log;
  }

  // A watch over the parcel must outlive the source: it has the last change ("delivered") still to deliver.
  const watchCard = "_config/schedules/parcel-watch.scheduled-script.card";
  await fs.writeFile(path.join(box.root, watchCard), '---\ncron: "5 * * * *"\nruns: bbx source watch parcel --each -- true\n---\n');
  await run(box, { name: "parcel", result: okResult([posting("p", "Delivered")], { finished: { reason: "delivered" } }), now: at(1, 8), sender });
  t.check(await read(box, watchCard), '---\ncron: "5 * * * *"\nruns: bbx source watch parcel --each -- true\n---\n');
  t.check(await read(box, "_config/sources/parcel.source.card"), "---\nrecipe: jobs\nschema: posting\nreturns: full-set\nretention:\n  records:\n    age: 90d\noperating: finished\noperating-reason: delivered\n---\n");
  t.check((await read(box, "_config/schedules/source-parcel.scheduled-script.card")).split("\n"), containing(["enabled: false"]));
  t.check(execSync("git log -1 --format=%s", { cwd: box.root }).toString().trim(), "Source parcel: finished");
  // A finished source does not run again.
  t.check(await run(box, { name: "parcel", result: okResult([]), now: at(1, 9), sender }), 'source "parcel" did not run: it is finished; set operating: active on the card to run it again');

  await run(box, { name: "blog", result: { kind: "gone", detail: "HTTP 410 from blog.example" }, now: at(1, 8), sender });
  t.check(sender.sent, ["blog: what it reads no longer exists"]);
  t.check((await read(box, "_config/sources/blog.source.card")).split("\n").filter((line) => line.startsWith("operating")), ["operating: gone", "operating-reason: HTTP 410 from blog.example"]);
  t.check((await fs.readdir(path.join(box.root, "_config/schedules"))).filter((file) => file.startsWith("repair-source-")), []);
});

void test("a vanished source is marked gone only once the person has been told, or asked not to be", async (t) => {
  const { box, sender } = await boxWith(t, { blog: BASE, silent: [...BASE, "responses:", "  gone: none"] });
  const gone: RunFailure = { kind: "gone", detail: "HTTP 410 from blog.example" };
  const status = async (name: string) => (await read(box, `_config/sources/${name}.source.card`)).split("\n").filter((line) => line.startsWith("operating:"));
  sender.reachable = false;
  t.check(await run(box, { name: "blog", result: gone, now: at(1, 8), sender }), 'source "blog" did not run: the run was stored, but a notice reached no channel (blog: what it reads no longer exists); the next run sends it again');
  // Still active, so the next scheduled run can send the notice.
  t.check(await status("blog"), []);
  sender.reachable = true;
  t.check(await run(box, { name: "blog", result: gone, now: at(1, 9), sender }), "ran");
  t.check({ sent: sender.sent, status: await status("blog") }, { sent: ["blog: what it reads no longer exists"], status: ["operating: gone"] });
  // `gone: none` silences the notice, not the ending.
  t.check(await run(box, { name: "silent", result: gone, now: at(1, 8), sender }), "ran");
  t.check({ sent: sender.sent, status: await status("silent") }, { sent: ["blog: what it reads no longer exists"], status: ["operating: gone"] });
});

void test("an old logout of a peer does not silence a new one", async (t) => {
  const session = [...BASE, "session: school-portal"];
  const { box, sender } = await boxWith(t, { announcements: session, grades: session });
  const ok = okResult([]);
  // A logs out and the person is told. The person logs in; B reads the site. A has not run since.
  await run(box, { name: "announcements", result: LOGGED_OUT, now: at(1, 8), sender });
  t.check(await run(box, { name: "grades", result: ok, now: at(1, 10), sender }), "ran");
  // Days later B is logged out: a new login episode. A's stale state must not make B wait or stay silent.
  t.check(await run(box, { name: "grades", result: ok, now: at(5, 8), sender }), "ran");
  t.check(await run(box, { name: "grades", result: LOGGED_OUT, now: at(5, 9), sender }), "ran");
  t.check(sender.sent, ["school-portal logged the box out", "school-portal logged the box out"]);
});

void test("validators from a rejected page are not remembered", async (t) => {
  const { box, sender } = await boxWith(t, { jobs: BASE });
  const launchWith = (result: RunResult, etag: string) => async () => ({ defaults: {}, result, http: { "https://jobs.example/list": { etag } } });
  const http = async () => (await loadStore(sourcePaths(box.root, "jobs").storeDir)).meta.http;
  await runSource(box.root, { name: "jobs", launch: launchWith(okResult([posting("a", "Designer")]), "v1"), send: sender.send, now: at(1, 8) });
  t.check(await http(), { "https://jobs.example/list": { etag: "v1" } });
  // The URL starts serving something the recipe rejects, with a new ETag. Remembering it would let a later 304 pass as "unchanged".
  await runSource(box.root, { name: "jobs", launch: launchWith(CHANGED, "v2"), send: sender.send, now: at(1, 9) });
  t.check(await http(), { "https://jobs.example/list": { etag: "v1" } });
});

void test("a source still being built answers to its builder: no notice and no repair wake", async (t) => {
  const { box, sender } = await boxWith(t, { jobs: [...BASE, "operating: building"] });
  // The builder's first tries fail, the way they do while a recipe is being written.
  t.check(await run(box, { name: "jobs", result: CHANGED, now: at(1, 8), sender }), "ran");
  t.check(await run(box, { name: "jobs", result: LOGGED_OUT, now: at(1, 9), sender }), "ran");
  t.check(sender.sent, []);
  t.check((await fs.readdir(path.join(box.root, "_config", "schedules")).catch(() => [])).filter((file) => file.startsWith("repair-source-")), []);
  // The store still records what happened, so the builder sees it in status.
  t.check((await readRuns(sourcePaths(box.root, "jobs").storeDir)).map((r) => r.kind), ["changed", "auth-required"]);
});

// A woken agent may die (a model limit, a restart). Nothing used to look again.
void test("a repair nobody finished is told to the person a day later, once; one the agent answered is not", async (t) => {
  const { box, sender } = await boxWith(t, { jobs: BASE, loans: BASE });
  const step = (name: string, { result, now }: { result: RunResult; now: string }) => run(box, { name, result, now, sender });
  for (const name of ["jobs", "loans"]) {
    await step(name, { result: okResult([posting("a", "Designer")]), now: at(1, 8) });
    await step(name, { result: CHANGED, now: at(1, 9) });
  }
  // The agent for loans could not repair it and said so.
  t.check(await tellPerson(box.root, { name: "loans", title: "The library page is gone", body: "I found no new one.", now: at(1, 10), send: sender.send }), true);
  for (const now of [at(1, 20), at(2, 8), at(2, 10), at(3, 10)]) for (const name of ["jobs", "loans"]) await step(name, { result: CHANGED, now });
  t.check(sender.sent, ["The library page is gone", "jobs stopped working: the site changed"]);
  t.check((await fs.readdir(path.join(box.root, "_config/schedules"))).filter((file) => file.startsWith("repair-source-")), ["jobs", "loans"].map((name) => `repair-source-${name}-20260301T0900.scheduled-script.card`));
});

void test("telling the person answers only what an agent was woken for, and only when it reached them", async (t) => {
  const { box, sender } = await boxWith(t, { jobs: BASE });
  const step = (targets: Record<string, RunFailure | "ok">, now: string) => run(box, { name: "jobs", result: okResult([], { coverage: { targets } }), now, sender });
  const told = async () => Object.values((await loadStore(sourcePaths(box.root, "jobs").storeDir)).meta.targets).map((target) => target.episode?.notifiedAt !== undefined);
  await step({ A: "ok", B: "ok" }, at(1, 8));
  // B goes down while the agent works on A: nobody was woken for B.
  await step({ A: CHANGED, B: "ok" }, at(1, 9));
  await step({ A: CHANGED, B: DOWN }, at(1, 10));
  sender.reachable = false;
  t.check(await tellPerson(box.root, { name: "jobs", title: "A moved", body: "It has a new address.", now: at(1, 11), send: sender.send }), false);
  t.check(await told(), [false, false]);
  sender.reachable = true;
  await tellPerson(box.root, { name: "jobs", title: "A moved", body: "It has a new address.", now: at(1, 11), send: sender.send });
  t.check(await told(), [true, false]);
});

// Before, the first part got the agent and the others fell back to a notice each.
void test("parts that fail in one run share one agent", async (t) => {
  const { box, sender } = await boxWith(t, { jobs: BASE });
  const step = (targets: Record<string, RunFailure | "ok">, now: string) => run(box, { name: "jobs", result: okResult([], { coverage: { targets } }), now, sender });
  await step({ "North shop": "ok", globex: "ok" }, at(1, 8));
  await step({ "North shop": CHANGED, globex: CHANGED }, at(1, 9));
  const schedules = (await fs.readdir(path.join(box.root, "_config/schedules"))).filter((file) => file.startsWith("repair-source-"));
  t.check([schedules.length, sender.sent], [1, []]);
  t.check(await read(box, `_config/schedules/${schedules[0] ?? ""}`), any(String).includes(String.raw`targets \"North shop\", \"globex\"`));
});

// The sequence a partly believed run must get right: what is stored, what the recipe is told next time, who is
// woken, and what a watch hears, at each step.
void test("one part loses most of its records while another changes; the drop is accepted; the next run agrees", async (t) => {
  const { box, sender } = await boxWith(t, { jobs: BASE });
  const recipe = fakeRecipe();
  const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => ({ ...posting(`${prefix}${String(i + 1)}`, "x"), target: prefix }));
  const step = async ([a, b]: [number, number], opts: { now: string; extra?: Partial<RunOk>; acceptDrop?: AcceptDrop }) => {
    recipe.next(okResult([...ids("A", a), ...ids("B", b)], { coverage: { targets: { A: "ok", B: "ok" } }, ...opts.extra }));
    const outcome = ran(await runSource(box.root, { name: "jobs", launch: recipe.launch, send: sender.send, now: opts.now, ...(opts.acceptDrop === undefined ? {} : { acceptDrop: opts.acceptDrop }) }));
    const { meta } = await loadStore(sourcePaths(box.root, "jobs").storeDir);
    const kinds = outcome.changes.map((change) => change.kind);
    return { added: kinds.filter((k) => k === "added").length, gone: kinds.filter((k) => k === "gone").length, A: meta.targets["A"]?.episode?.failure.kind ?? "ok", cursor: recipe.requests.at(-1)?.cursor, woken: meta.lastRepairAt };
  };
  t.check(await step([9, 2], { now: at(1, 8), extra: { cursor: "one" } }), { added: 0, gone: 0, A: "ok", cursor: undefined, woken: undefined });
  // A shows 3 of 9, B has a new one. `finished` must not end a source with an unread part.
  t.check(await step([3, 3], { now: at(1, 9), extra: { cursor: "two", finished: { reason: "done" } } }), { added: 1, gone: 0, A: "needs-review", cursor: "one", woken: at(1, 9) });
  t.check((await read(box, "_config/sources/jobs.source.card")).includes("operating: finished") ? "finished" : "running", "running");
  // The agent counted 3 on the site. The recipe is asked again from where it last was believed.
  t.check(await step([3, 3], { now: at(1, 10), acceptDrop: { target: "A", remaining: 3 }, extra: { cursor: "two" } }), { added: 0, gone: 6, A: "ok", cursor: "one", woken: at(1, 9) });
  t.check(await step([3, 3], { now: at(2, 8) }), { added: 0, gone: 0, A: "ok", cursor: "two", woken: at(1, 9) });
  t.check(sender.sent, []);
});

void test("while a record is missing the recipe reads the whole list: no cursor, no validators", async (t) => {
  const { box, sender } = await boxWith(t, { jobs: BASE });
  const recipe = fakeRecipe();
  const etag = { "https://jobs.example/": { etag: "v1" } };
  const launch: LaunchRecipe = async (request) => ({ ...(await recipe.launch(request)), http: etag });
  const asked: boolean[] = [];
  for (const [i, names] of [["a", "b"], ["a"], ["a", "b"], ["a", "b"]].entries()) {
    recipe.next(okResult(names.map((id) => posting(id, id)), { cursor: "c" }));
    await runSource(box.root, { name: "jobs", launch, send: sender.send, now: at(i + 1, 8) });
    const request = recipe.requests.at(-1);
    asked.push(request?.cursor !== undefined && Object.keys(request.http).length > 0);
  }
  // Without this, a site that answers 304 forever would leave b missing forever. The 4th run follows one that settled it.
  t.check(asked, [false, true, false, true]);
});
