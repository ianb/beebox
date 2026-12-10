// # Sources under `bbx validate`, in views, and in the trash
//
// The box-wide source checks (`src/core/sources/validate.ts`) name what is
// missing and what fixes it. A view that matches a source card does not get
// the store's files listed. A trashed source keeps its marks in git and its
// records out of git.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { execSync } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { executeTrash } from "../../../src/core/commands/trash/command.js";
import { createCollectorContext } from "../../../src/core/command-runner.js";
import { appendMark } from "../../../src/core/sources/marks.js";
import { sourcePaths } from "../../../src/core/sources/paths.js";
import { runSource } from "../../../src/core/sources/run/core.js";
import { checkSources } from "../../../src/core/sources/validate.js";
import { loadViewCards } from "../../../src/core/views/cards.js";
import { makeTmpBox, type TmpBox } from "../../helpers/test-helpers.js";
import { fakeRecipe, okResult, posting, POSTING_SCHEMA, quietSend, writeRecordSchema, writeSourceCard } from "../../helpers/source-fixtures.js";

async function box(t: Test): Promise<TmpBox> {
  const made = await makeTmpBox();
  t.teardown(() => made.cleanup());
  await writeRecordSchema(made.root, { name: "posting", schema: POSTING_SCHEMA });
  const dir = path.join(made.root, "src", "tricks", "scripts", "jobs");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, "index.ts"), "// a recipe\n");
  return made;
}

const schedule = (made: TmpBox, { name, lines }: { name: string; lines: string[] }) =>
  fs.writeFile(path.join(made.root, "_config", "schedules", `${name}.scheduled-script.card`), `---\n${lines.join("\n")}\n---\n`);

void test("a sound source with a schedule has no problems", async (t) => {
  const made = await box(t);
  await writeSourceCard(made.root, { name: "jobs", frontmatter: ["recipe: jobs", "schema: posting", "returns: full-set"] });
  await writeSourceCard(made.root, { name: "blog", frontmatter: ["recipe: feed", "params:", "  url: https://garden.example/feed.xml", "on-demand: true"] });
  await schedule(made, { name: "source-jobs", lines: ['cron: "5 * * * *"', "runs: bbx source run jobs"] });
  t.check(await checkSources(made.root), { errors: [], warnings: [] });
});

void test("a missing recipe, bad params and a missing schema are errors that name the card", async (t) => {
  const made = await box(t);
  await writeSourceCard(made.root, { name: "a", frontmatter: ["recipe: nope", "on-demand: true"] });
  await writeSourceCard(made.root, { name: "b", frontmatter: ["recipe: feed", "params:", "  url: not a url", "on-demand: true"] });
  await writeSourceCard(made.root, { name: "c", frontmatter: ["recipe: jobs", "schema: missing", "on-demand: true"] });
  t.check(await checkSources(made.root), {
    errors: [
      '_config/sources/a.source.card: recipe "nope" is not a built-in and src/tricks/scripts/nope/index.ts does not exist; write the recipe or fix recipe:',
      "_config/sources/b.source.card: params do not fit the feed recipe (url: Invalid URL)",
      '_config/sources/c.source.card: record schema "missing": not a built-in (feed-item) and _config/sources/schemas/missing.schema.json does not exist',
    ],
    warnings: [],
  });
});

void test("a source nothing runs, and a schedule that runs a missing or stopped source, are warnings", async (t) => {
  const made = await box(t);
  await writeSourceCard(made.root, { name: "unscheduled", frontmatter: ["recipe: jobs", "schema: posting"] });
  await writeSourceCard(made.root, { name: "off", frontmatter: ["recipe: jobs", "schema: posting"] });
  await writeSourceCard(made.root, { name: "stopped", frontmatter: ["recipe: jobs", "schema: posting", "operating: stopped"] });
  await schedule(made, { name: "source-off", lines: ['cron: "5 * * * *"', "runs: bbx source run off", "enabled: false"] });
  await schedule(made, { name: "source-stopped", lines: ['cron: "5 * * * *"', "runs: bbx source run stopped"] });
  await schedule(made, { name: "source-ghost", lines: ['cron: "5 * * * *"', "runs: bbx source run ghost"] });
  t.check(await checkSources(made.root), {
    errors: [],
    warnings: [
      '_config/sources/off.source.card: active, and no enabled schedule runs "bbx source run off"; add one, set on-demand: true, or stop it with bbx source stop off',
      '_config/sources/unscheduled.source.card: active, and no enabled schedule runs "bbx source run unscheduled"; add one, set on-demand: true, or stop it with bbx source stop unscheduled',
      '_config/schedules/source-ghost.scheduled-script.card: runs the source "ghost", which does not exist; remove the schedule or create the source',
      '_config/schedules/source-stopped.scheduled-script.card: runs the source "stopped", which is not active; disable the schedule or set operating: active on the source',
    ],
  });
});

/** A source with one run and one mark, committed. */
async function runAndMark(made: TmpBox): Promise<void> {
  await writeSourceCard(made.root, { name: "jobs", frontmatter: ["recipe: jobs", "schema: posting", "returns: full-set", "on-demand: true"] });
  const recipe = fakeRecipe();
  recipe.next(okResult([posting("p1", "Designer")]));
  await runSource(made.root, { name: "jobs", launch: recipe.launch, send: quietSend, now: "2026-03-01T08:00:00.000Z" });
  await appendMark(sourcePaths(made.root, "jobs").marks, { id: "p1", mark: "starred", at: "2026-03-01T09:00:00.000Z" });
  execSync("git add -A && git commit -q -m sources", { cwd: made.root });
}

void test("a view that matches a source card sees its marks file, not the store", async (t) => {
  const made = await box(t);
  await runAndMark(made);
  const { cards } = await loadViewCards(made.root, ["_config/sources/*.source.card"]);
  t.check(cards.map((card) => [card.path, (card.attachments ?? []).map((file) => file.path)]), [
    ["_config/sources/jobs.source.card", ["_config/sources/jobs.attach/marks.jsonl"]],
  ]);
});

void test("the store is outside git, and stays outside after the source is trashed", async (t) => {
  const made = await box(t);
  await runAndMark(made);
  const tracked = () => execSync("git ls-files", { cwd: made.root }).toString().split("\n").filter((file) => file.includes("jobs."));
  t.check(tracked(), ["_config/sources/jobs.attach/marks.jsonl", "_config/sources/jobs.source.card"]);

  const { ctx } = createCollectorContext(made.root);
  await executeTrash(ctx, { paths: ["_config/sources/jobs.source.card"] });
  execSync("git add -A && (git diff --cached --quiet || git commit -q -m trashed)", { cwd: made.root });
  // The records moved with the attach folder and are still ignored there: only the card and the marks are in git.
  const after = tracked();
  t.check(after.map((file) => path.basename(file)).toSorted(), ["jobs.source.card", "marks.jsonl"]);
  t.check(execSync("git status --porcelain --untracked-files=all", { cwd: made.root }).toString(), "");
  const trashedAttach = path.dirname(after.find((file) => file.endsWith("marks.jsonl")) ?? "");
  t.check((await fs.readdir(path.join(made.root, trashedAttach, "data"))).toSorted(), [".gitignore", "changes.jsonl", "records.jsonl", "runs.jsonl", "state.json"]);
});
