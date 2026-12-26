// # Where a missing text file went
//
// An open email's text turned into "404 Not Found" when the box filed the
// thread elsewhere: `card.get` could say where a card went, and nothing could
// for a text file (journey K-dentist, 2026-12-23, row 3).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdir, rename } from "node:fs/promises";
import { makeTmpBox } from "../../../../helpers/test-helpers.js";
import { trpcContext } from "../../../../helpers/trpc-context.js";
import { filesRouter } from "../../../../../src/webapp/trpc/routers/files/router.js";

void test("a text file moved with its folder is found; a file still there is not moved", async (t) => {
  const box = await makeTmpBox({ git: true });
  t.teardown(() => box.cleanup());
  const caller = filesRouter.createCaller(trpcContext({ boxRoot: box.root, isAuthenticatedOwner: true }));
  await box.write("_content/inbox/Visit.attach/body.txt", "Your appointment is on Saturday at 10. Bring the insurance card.\n");
  box.commitAll("seed");
  t.check(await caller.movedTo({ path: "_content/inbox/Visit.attach/body.txt" }), null);

  await mkdir(box.path("_content/people"), { recursive: true });
  await rename(box.path("_content/inbox/Visit.attach"), box.path("_content/people/Visit.attach"));
  t.check(await caller.movedTo({ path: "/_content/inbox/Visit.attach/body.txt" }), { path: "_content/people/Visit.attach/body.txt" });
  box.commitAll("move");
  t.check(await caller.movedTo({ path: "_content/inbox/Visit.attach/body.txt" }), { path: "_content/people/Visit.attach/body.txt" });
});

// A deleted file is in the trash; its page must not open the trash as if the
// file had been filed there.
void test("a text file moved to the trash has no new place", async (t) => {
  const box = await makeTmpBox({ git: true });
  t.teardown(() => box.cleanup());
  const caller = filesRouter.createCaller(trpcContext({ boxRoot: box.root, isAuthenticatedOwner: true }));
  await box.write("_content/inbox/Visit.attach/body.txt", "Your appointment is on Saturday at 10. Bring the insurance card.\n");
  box.commitAll("seed");
  await mkdir(box.path("_bookkeeping/trash"), { recursive: true });
  await rename(box.path("_content/inbox/Visit.attach"), box.path("_bookkeeping/trash/Visit.attach"));
  box.commitAll("trash");
  t.check(await caller.movedTo({ path: "_content/inbox/Visit.attach/body.txt" }), null);
});

// The same namespace fence as every other file read.
void test("a path outside the box namespace is refused", async (t) => {
  const box = await makeTmpBox({ git: true });
  t.teardown(() => box.cleanup());
  const caller = filesRouter.createCaller(trpcContext({ boxRoot: box.root, isAuthenticatedOwner: true }));
  await t.checkThrows(async () => (await caller.movedTo({ path: "_content/../package.json" })), "TRPCError: Invalid card path");
});
