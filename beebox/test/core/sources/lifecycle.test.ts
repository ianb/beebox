// # A source's two cards: created together, stopped together
//
// `bbx source create` writes the source card and the schedule card that runs
// it and commits both; `bbx source stop` sets the status and disables the
// schedule, and the store stays. See plan:web-data-sources (Track B).

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import { execSync } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { runSourceCreate, runSourceStart, runSourceStop, type SourceCreateOptions } from "../../../src/cli/commands/source/create.js";
import { everyToCron } from "../../../src/core/sources/lifecycle.js";
import { checkSources } from "../../../src/core/sources/validate.js";
import { makeTmpBox, type TmpBox } from "../../helpers/test-helpers.js";

/** Run a command function with console output captured. */
async function quiet<T>(fn: () => Promise<T>): Promise<{ value: T; err: string[] }> {
  const err: string[] = [];
  const { log, error } = console;
  console.log = () => { /* captured: the commands print a confirmation */ };
  console.error = (...args) => { err.push(args.join(" ")); };
  try {
    return { value: await fn(), err };
  } finally {
    console.log = log;
    console.error = error;
  }
}

async function boxWithRecipe(t: Test): Promise<TmpBox> {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const dir = path.join(box.root, "src", "tricks", "scripts", "jobs");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, "index.ts"), "// a recipe\n");
  return box;
}

const create = (box: TmpBox, options: Partial<SourceCreateOptions>) =>
  quiet(() => runSourceCreate(box.root, { name: "jobs", options: { recipe: "jobs", param: [], ...("retainAll" in options ? {} : { retainAge: "90d" }), ...options } }));
const read = (box: TmpBox, rel: string) => fs.readFile(path.join(box.root, rel), "utf8");

void test("create writes and commits the source card and its schedule", async (t) => {
  const box = await boxWithRecipe(t);
  t.check(await create(box, { param: ["companies=[\"acme\"]", "base=https://example.com"], every: "6h", returns: "full-set", schema: "posting", body: "Marisol's job search." }), { value: 0, err: [] });
  t.check(await read(box, "_config/sources/jobs.source.card"), `---
recipe: jobs
params:
  companies:
    - acme
  base: https://example.com
schema: posting
returns: full-set
retention:
  records:
    age: 90d
operating: building
---
Marisol's job search.`);
  t.check(await read(box, "_config/schedules/source-jobs.scheduled-script.card"), `---
cron: 22 */6 * * *
description: Runs the source jobs
runs: bbx source run jobs
reason:
  ref: /_config/sources/jobs.source.card
---
`);
  t.check(execSync("git log -1 --format=%s%n%b --name-only", { cwd: box.root }).toString().trim().split("\n"), [
    "Source: jobs",
    "Created-By: bbx source create",
    "",
    "",
    "_config/schedules/source-jobs.scheduled-script.card",
    "_config/sources/jobs.source.card",
  ]);
  // A second source of the same name is refused, and nothing is overwritten.
  t.check(await create(box, { every: "1h" }), { value: 1, err: ['Error: a source or schedule named for "jobs" already exists; pick another name or edit the card'] });
});

void test("create refuses a missing recipe, a missing cadence and an invalid field", async (t) => {
  const box = await boxWithRecipe(t);
  t.check(await create(box, { recipe: "nope", every: "1h" }), {
    value: 1,
    err: ['Error: no recipe named "nope": not a built-in, and src/tricks/scripts/nope/index.ts does not exist. Write the recipe first.'],
  });
  t.check(await create(box, {}), { value: 2, err: ["Error: give exactly one of --every <duration>, --cron <expression> and --on-demand"] });
  t.check(await create(box, { every: "7m" }), {
    value: 2,
    err: ["Error: --every 7m is not a cadence cron can express; use a divisor of an hour or a day (15m, 1h, 6h, 1d) or --cron"],
  });
  t.check((await create(box, { every: "1h", returns: "everything" })).value, 2);
  // Retention has no default: create refuses without it, and with `--retain-all` beside a bound.
  const RETAIN = "Error: say how long a record is kept after it leaves the site: --retain-age <duration> (90d), --retain-count <n>, both (whichever keeps fewer), or --retain-all";
  t.check(await create(box, { every: "1h", retainAll: false }), { value: 2, err: [RETAIN] });
  t.check(await create(box, { every: "1h", retainAll: true, retainCount: "5" }), { value: 2, err: [RETAIN] });
  t.check((await create(box, { every: "1h", retainAll: false, retainCount: "many" })).value, 2);
});

void test("an on-demand source has no schedule; stop disables the schedule and keeps the card", async (t) => {
  const onDemand = await boxWithRecipe(t);
  t.check((await create(onDemand, { onDemand: true })).value, 0);
  t.check(await read(onDemand, "_config/sources/jobs.source.card"), "---\nrecipe: jobs\nretention:\n  records:\n    age: 90d\noperating: building\non-demand: true\n---\n");
  await t.check(fs.access(path.join(onDemand.root, "_config/schedules/source-jobs.scheduled-script.card")).then(() => "exists", () => "absent"), "absent");

  const box = await boxWithRecipe(t);
  await create(box, { every: "1h" });
  t.check(await quiet(() => runSourceStop(box.root, { name: "jobs", reason: "Marisol took a job" })), { value: 0, err: [] });
  t.check(await read(box, "_config/sources/jobs.source.card"), "---\nrecipe: jobs\nretention:\n  records:\n    age: 90d\noperating: stopped\noperating-reason: Marisol took a job\n---\n");
  t.check(await read(box, "_config/schedules/source-jobs.scheduled-script.card"), any(String).includes("enabled: false"));
  // Both changes are committed together.
  t.check(execSync("git status --porcelain -- _config/sources/jobs.source.card _config/schedules/source-jobs.scheduled-script.card", { cwd: box.root }).toString(), "");
});

void test("everyToCron spreads sources across the hour and refuses what cron cannot say", (t) => {
  t.check(["15m", "1h", "6h", "1d", "90m", "5h", "soon"].map((every) => everyToCron(every, "jobs")), ["*/15 * * * *", "22 * * * *", "22 */6 * * *", "22 10 * * *", null, null, null]);
  t.end();
});

void test("a built-in recipe's schema and list meaning are written on the card", async (t) => {
  const box = await boxWithRecipe(t);
  t.check((await quiet(() => runSourceCreate(box.root, { name: "garden", options: { recipe: "feed", param: ["url=https://garden.example/feed.xml"], onDemand: true, retainCount: "100" } }))).value, 0);
  // A view picks sources by `schema`, so the card must say it.
  t.check(await read(box, "_config/sources/garden.source.card"), `---
recipe: feed
params:
  url: https://garden.example/feed.xml
schema: feed-item
returns: recent
retention:
  records:
    count: 100
operating: building
on-demand: true
---
`);
});

void test("stopping a source also turns off the watches over it, and leaves other schedules alone", async (t) => {
  const box = await boxWithRecipe(t);
  await create(box, { every: "1h" });
  const schedules = path.join(box.root, "_config", "schedules");
  const card = (runs: string) => `---\ncron: "0 8 * * *"\nruns: ${runs}\n---\n`;
  await fs.writeFile(path.join(schedules, "jobs-watch.scheduled-script.card"), card("bbx source watch jobs --kind added --each -- true"));
  await fs.writeFile(path.join(schedules, "jobs-due.scheduled-script.card"), card("bbx source due jobs --field due --within 2d -- true"));
  await fs.writeFile(path.join(schedules, "other-watch.scheduled-script.card"), card("bbx source watch jobs-archive --each -- true"));
  await quiet(() => runSourceStop(box.root, { name: "jobs", reason: undefined }));
  const enabled = async (name: string) => !(await read(box, `_config/schedules/${name}.scheduled-script.card`)).includes("enabled: false");
  t.check(
    { own: await enabled("source-jobs"), watch: await enabled("jobs-watch"), due: await enabled("jobs-due"), other: await enabled("other-watch") },
    { own: false, watch: false, due: false, other: true },
  );
});

void test("a new source is building until it is started; start also resumes a stopped one", async (t) => {
  const box = await boxWithRecipe(t);
  await create(box, { every: "1h" });
  const card = () => read(box, "_config/sources/jobs.source.card");
  const lines = async () => (await card()).split("\n").filter((line) => line.startsWith("operating") || line.startsWith("active-since"));
  t.check(await lines(), ["operating: building"]);
  // Validate says so, in case the builder forgot.
  t.check((await checkSources(box.root)).warnings, [any(String).includes("still marked building")]);
  t.check((await quiet(() => runSourceStart(box.root, "jobs"))).value, 0);
  t.check(await lines(), ["operating: active", any(String).startsWith("active-since: ")]);
  t.check(execSync("git log -1 --format=%s", { cwd: box.root }).toString().trim(), "Source started: jobs");
  // Stop disables the schedule; start enables it again and keeps the first start time.
  const since = (await lines())[1] ?? "";
  await quiet(() => runSourceStop(box.root, { name: "jobs", reason: undefined }));
  t.check(await read(box, "_config/schedules/source-jobs.scheduled-script.card"), any(String).includes("enabled: false"));
  await quiet(() => runSourceStart(box.root, "jobs"));
  t.check(await lines(), ["operating: active", since]);
  t.check(await read(box, "_config/schedules/source-jobs.scheduled-script.card"), any(String).includes("enabled: true"));
});
