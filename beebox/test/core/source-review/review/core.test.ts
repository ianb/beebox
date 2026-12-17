// # `bbx engine source-review check | record | verify`
//
// `check` hands the agent a brief and remembers what it listed; `verify`
// fails until each listed source has an outcome from this review. See
// plan:source-runs-and-readers (Track G).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import { loadSourceReviewLatch, saveSourceReviewLatch } from "../../../../src/core/source-review/review/latch.js";
import { checkSourceReview, recordSourceReview, unsettledSources } from "../../../../src/core/source-review/review/core.js";
import { runSource } from "../../../../src/core/sources/run/core.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";
import { fakeRecipe, okResult, posting, quietSend, POSTING_SCHEMA, writeRecordSchema, writeSourceCard } from "../../../helpers/source-fixtures.js";

void test("a source that has failed for weeks is listed, needs an outcome, and is then left alone", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  t.teardown(() => { delete process.env.BBX_TIME; });
  await writeRecordSchema(box.root, { name: "posting", schema: POSTING_SCHEMA });
  for (const name of ["jobs", "fine"]) await writeSourceCard(box.root, { name, frontmatter: [`recipe: ${name}`, "schema: posting", "returns: full-set"] });
  const recipe = fakeRecipe();
  const at = (day: number): string => `2026-03-${String(day).padStart(2, "0")}T08:00:00.000Z`;
  const run = async (name: string, day: number) => runSource(box.root, { name, launch: recipe.launch, send: quietSend, now: at(day) });
  recipe.next(okResult([posting("a", "Designer")]));
  await run("fine", 1);
  recipe.next({ kind: "unreachable", detail: "HTTP 500" });
  await run("jobs", 1);

  process.env.BBX_TIME = at(10);
  t.check(await checkSourceReview(box.root), null);
  t.check(await unsettledSources(box.root), []);

  process.env.BBX_TIME = at(20);
  const brief = await checkSourceReview(box.root);
  t.check(brief, any(String).includes("failing: the whole source: unreachable since 2026-03-01"));
  t.check((brief ?? "").includes("source: fine") ? "lists a healthy source" : "lists only jobs", "lists only jobs");
  t.check(await unsettledSources(box.root), ["jobs"]);
  t.check(await recordSourceReview(box.root, { name: "fine", outcome: "leave", why: "not asked about" }), false);
  t.check(await recordSourceReview(box.root, { name: "jobs", outcome: "asked", why: "the site closed" }), true);
  t.check(await unsettledSources(box.root), []);

  process.env.BBX_TIME = at(28);
  t.check(await checkSourceReview(box.root), null);

  // A later outcome for another reason leaves this one settled.
  const latch = await loadSourceReviewLatch(box.root);
  await saveSourceReviewLatch(box.root, { ...latch, listed: { at: at(28), sources: { jobs: ["quiet"] } } });
  await recordSourceReview(box.root, { name: "jobs", outcome: "leave", why: "seasonal" });
  t.check((await loadSourceReviewLatch(box.root)).reviewed["jobs"], {
    failing: { at: at(20), outcome: "asked", why: "the site closed" },
    quiet: { at: at(28), outcome: "leave", why: "seasonal" },
  });
});
