import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { PathIndex, walk } from "../../../lib/code-ledger/reach.js";
import { removableFor } from "../../../lib/code-ledger/removable.js";
import type { FileFacts, Row } from "../../../lib/code-ledger/schema.js";

test("a file named by path is found, and a comment does not count", async (t) => {
  const index = new PathIndex(["p/src/scripts/build.ts", "p/src/poll.ts", "p/deploy/deploy.sh", "p/a/core.ts", "p/b/core.ts"]);
  t.check([...index.namedIn("p/deploy/deploy.sh", 'node "$DIR/src/scripts/build.ts"\n# see src/poll.ts')], ["p/src/scripts/build.ts"]);
  t.check([...index.namedIn("p/src/scripts/build.ts", 'entry: "../poll.js"')], ["p/src/poll.ts"]);
  // Two files share the name, so the bare name identifies neither.
  t.check([...index.namedIn("p/deploy/deploy.sh", "run core.ts")], []);
});

test("the walk crosses imports and names alike", async (t) => {
  const edges = new Map([
    ["deploy.sh", new Set(["build.ts"])],
    ["build.ts", new Set(["poll.ts"])],
  ]);
  t.check([...walk({ edges }, ["deploy.sh"])].toSorted(), ["build.ts", "deploy.sh", "poll.ts"]);
});

test("removing two features frees a file that neither frees alone", async (t) => {
  const file = (path: string, importers: string[]): FileFacts => ({
    path, importers, slice: "s", lines: 10, testImporters: 0, namedBy: [], reach: [], testOnlyExports: [], created: "", lastChange: "", commits: 0,
  });
  const row = (path: string, features: string[]): Row => ({ path, features, does: "Does one job here.", verdict: "keep" });
  const input = {
    rows: [row("x.ts", ["x"]), row("both.ts", ["x", "y"]), row("app.ts", ["z"])],
    facts: {
      commit: "", commitDate: "", excluded: [],
      files: [file("x.ts", ["app.ts"]), file("both.ts", ["x.ts"]), file("app.ts", [])],
      tests: [
        { path: "x.test.ts", lines: 5, imports: ["x.ts"] },
        { path: "mixed.test.ts", lines: 7, imports: ["x.ts", "app.ts"] },
      ],
    },
  };
  const one = removableFor({ ...input, removed: new Set(["x"]) });
  t.check([one.lines, one.testLines, one.edits], [10, 5, ["app.ts"]]);
  t.check(removableFor({ ...input, removed: new Set(["x", "y"]) }).lines, 20);
});
