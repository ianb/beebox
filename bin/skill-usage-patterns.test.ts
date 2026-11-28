/**
 * Tests for the failure catalog in `bin/lib/skill-usage-patterns.ts`.
 *
 *   node --import tsx --test bin/skill-usage-patterns.test.ts
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { FAILURE_PATTERNS, matchingLabels } from "./lib/skill-usage-patterns.ts";

const GUARD = "worktree isolation guard blocked a command";

test("the isolation-guard row counts both session and worker refusals", () => {
  for (const subject of ["session", "agent"]) {
    const text = `Error: This ${subject} is isolated in the worktree /w/x, but this command is too complex to verify.`;
    assert.ok(matchingLabels(text, FAILURE_PATTERNS).includes(GUARD), subject);
  }
});
