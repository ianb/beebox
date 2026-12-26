// Unit test for box-entry.ts's entry->{contentDir, slug} resolution.
// Run with tsx (not collected by the tap doctest runner — dev-repo tooling):
//   node --import tsx --test workstreams-app/test/router/box-entry.test.ts

import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { resolveBoxEntries } from "../../src/router/box-entry.js";

test("each entry resolves to its absolute path, with the basename as slug, in order", async () => {
  assert.deepEqual(await resolveBoxEntries(["/boxes/test1", "boxes/own/"]), [
    { contentDir: "/boxes/test1", slug: "test1" },
    { contentDir: path.resolve("boxes/own"), slug: "own" },
  ]);
});
