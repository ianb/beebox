// `cli page`'s pure parts: how sketch files become nav keys and labels, the
// entry module that imports them, and which checkouts get a dev-router URL.
import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import { defaultPageFile, devUrl, entrySource, pageEntries } from "../../src/browser/page-build.js";

test("a figure.ts is named by its directory (a version directory with its parent); repeats get a suffix", () => {
  assert.deepEqual(pageEntries(["/p/thimble-quay/figure.ts", "/p/forest/v3/figure.ts", "/ex/bounce/figure.ts", "/q/thimble-quay/figure.ts"]), [
    { key: "thimble-quay", label: "thimble-quay", path: "/p/thimble-quay/figure.ts" },
    { key: "forest-v3", label: "forest v3", path: "/p/forest/v3/figure.ts" },
    { key: "bounce", label: "bounce", path: "/ex/bounce/figure.ts" },
    { key: "thimble-quay-2", label: "thimble-quay", path: "/q/thimble-quay/figure.ts" },
  ]);
});

test("the entry imports each sketch by its path and lists it under its key", () => {
  const source = entrySource(pageEntries(["/p/a b/figure.ts"]), "/pkg/live-page.ts");
  assert.equal(
    source,
    ['import { livePage } from "/pkg/live-page.ts";', 'import * as s0 from "/p/a b/figure.ts";', "livePage([", '  { key: "a-b", label: "a b", module: s0 },', "]);", ""].join("\n"),
  );
});

test("a URL only for a checkout the router serves", () => {
  assert.equal(devUrl("/u/src/beebox-worktrees/canvas-brushes", "dapple-pages/x.html"), "http://localhost:3210/canvas-brushes/dev/dapple-pages/x.html");
  assert.equal(devUrl("/u/src/beebox", "dapple-pages/x.html"), "http://localhost:3210/main/dev/dapple-pages/x.html");
  assert.equal(devUrl("/tmp/clone", "dapple-pages/x.html"), undefined);
});

test("a standalone default page survives a default run", () => {
  assert.equal(defaultPageFile("orbit", "/standalone"), resolve("dapple-pages/orbit.html"));
});
