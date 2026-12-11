// Reading the builder's procedure output: finished or cut off at the turn
// limit, turns used, and engine files named in tool calls.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { summarizeBuildLog } from "../../../../src/dev/build-eval/cli/build-log.js";

void test("a finished build that read engine files", (t) => {
  const log = [
    "$ claude-agent-sdk query (model=default maxTurns=100)",
    "→ Bash(cat node_modules/beebox/box-docs/sources.md)",
    "→ Bash(cd /tmp/b/node_modules/beebox/dist/core/sources; cat defin…)",
    "  ↳ see node_modules/beebox/src/core/x.ts",
    "→ Read(/tmp/b/node_modules/beebox/src/core/sources/define/core.ts)",
    "[done in 37 turn(s), 209.4s]",
  ].join("\n");
  t.check(summarizeBuildLog(log), {
    outcome: "finished",
    maxTurns: 100,
    turns: 37,
    engineReads: ["node_modules/beebox/dist/core/sources", "node_modules/beebox/src/core/sources/define/core.ts"],
  });
  t.end();
});

void test("cut off at the turn limit", (t) => {
  const log = "$ claude-agent-sdk query (model=default maxTurns=20)\n[result error: error_max_turns]\n✓ Step completed: build\n";
  t.check(summarizeBuildLog(log), { outcome: "cut-off", maxTurns: 20, turns: null, engineReads: [] });
  t.check(summarizeBuildLog("Error: no procedure\n").outcome, "failed");
  t.end();
});
