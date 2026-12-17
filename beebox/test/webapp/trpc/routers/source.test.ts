// # source router
//
// `source.summary` returns one source's state for its card page, named by the
// card's file stem. A name with no card is NOT_FOUND; a caller past no auth
// wall is refused.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { TRPCError } from "@trpc/server";
import { runSource } from "../../../../src/core/sources/run/core.js";
import { appRouter } from "../../../../src/webapp/trpc/routers.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";
import { fakeRecipe, fakeSender, okResult, posting, POSTING_SCHEMA, writeRecordSchema, writeSourceCard } from "../../../helpers/source-fixtures.js";
import { trpcContext } from "../../../helpers/trpc-context.js";

const codeOf = async (fn: () => Promise<unknown>): Promise<string> => {
  try {
    await fn();
    return "ok";
  } catch (e) {
    return e instanceof TRPCError ? e.code : String(e);
  }
};

void test("the summary of a source that has read once", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await writeRecordSchema(box.root, { name: "posting", schema: POSTING_SCHEMA });
  await writeSourceCard(box.root, { name: "Jobs", frontmatter: ["recipe: jobs", "schema: posting", "returns: full-set"] });
  const recipe = fakeRecipe();
  recipe.next(okResult([posting("a", "Designer"), posting("b", "Cook")]));
  await runSource(box.root, { name: "Jobs", launch: recipe.launch, send: fakeSender().send, now: "2026-03-03T08:00:00.000Z" });
  const caller = appRouter.createCaller(trpcContext({ boxRoot: box.root }));
  const summary = await caller.source.summary({ name: "Jobs" });
  t.check({ name: summary.name, status: summary.status, recipe: summary.recipe, latest: summary.latest, counts: summary.counts, runs: summary.runs.length }, {
    name: "Jobs", status: "active", recipe: "jobs", latest: "ok", counts: { active: 2, missing: 0, gone: 0 }, runs: 1,
  });
});

void test("an unknown name is not found; a name with a slash is refused; a locked caller is refused", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const caller = appRouter.createCaller(trpcContext({ boxRoot: box.root }));
  t.check(await codeOf(() => caller.source.summary({ name: "Nothing" })), "NOT_FOUND");
  t.check(await codeOf(() => caller.source.summary({ name: "../x" })), "BAD_REQUEST");
  const locked = appRouter.createCaller(trpcContext({ boxRoot: box.root, authed: false }));
  t.check(await codeOf(() => locked.source.summary({ name: "Jobs" })), "UNAUTHORIZED");
});
