// `vibe-check lint --hook` finds the edited files in either harness's payload:
// Claude Code's `file_path`, or the patch text of Codex's `apply_patch`, which
// it once ignored, so a Codex edit was never linted.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const HOOK = join(import.meta.dirname, "..", "vibe-check.ts");

/** A project whose `eslint` fails and prints where it ran and what it was given. */
function project(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "lint-hook-")));
  for (const dir of [root, join(root, "sub")]) {
    mkdirSync(join(dir, "node_modules", ".bin"), { recursive: true });
    writeFileSync(join(dir, "package.json"), "{}");
    const eslint = join(dir, "node_modules", ".bin", "eslint");
    writeFileSync(eslint, '#!/bin/sh\necho "eslint in $PWD: $@"\nexit 1\n');
    chmodSync(eslint, 0o755);
  }
  for (const file of ["a.ts", "b c.tsx", "moved.ts", "sub/d.ts"]) writeFileSync(join(root, file), "");
  return root;
}

function runHook(payload: unknown, env?: NodeJS.ProcessEnv): string {
  const result = spawnSync(process.execPath, [HOOK, "lint", "--hook"], { input: JSON.stringify(payload), encoding: "utf8", env: env ?? process.env });
  assert.equal(result.status, 0, result.stderr);
  if (result.stdout === "") return "";
  const output: { hookSpecificOutput: { additionalContext: string } } = JSON.parse(result.stdout);
  return output.hookSpecificOutput.additionalContext;
}

test("an apply_patch edit lints each file it wrote, once per package", () => {
  const root = project();
  try {
    const command = [
      "*** Begin Patch",
      "*** Update File: a.ts",
      "+*** Add File: not-a-header.ts",
      "*** Add File: b c.tsx",
      "*** Update File: old.ts",
      "*** Move to: moved.ts",
      "*** Delete File: gone.ts",
      "*** Update File: notes.md",
      "*** Update File: sub/d.ts",
      "*** End Patch",
    ].join("\n");
    assert.deepEqual(runHook({ cwd: root, tool_input: { command } }).split("\n").filter((line) => line.startsWith("eslint in")), [
      `eslint in ${root}: --no-warn-ignored ${root}/a.ts ${root}/b c.tsx ${root}/moved.ts`,
      `eslint in ${root}/sub: --no-warn-ignored ${root}/sub/d.ts`,
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a file_path edit is linted; a document, a plain command and a broken payload are not", () => {
  const root = project();
  try {
    assert.match(runHook({ cwd: root, tool_input: { file_path: join(root, "a.ts") } }), /^Lint errors in .*a\.ts \(edit was saved/);
    assert.equal(runHook({ cwd: root, tool_input: { file_path: join(root, "notes.md") } }), "");
    assert.equal(runHook({ cwd: root, tool_input: { command: "ls" } }), "");
    assert.equal(runHook(null), "");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an eslint that could not start is reported with the reason, not as empty lint errors", () => {
  const root = project();
  try {
    // An empty PATH: no npx.
    const report = runHook({ cwd: root, tool_input: { file_path: join(root, "a.ts") } }, { ...process.env, PATH: root });
    assert.equal(report, `Lint did not complete for ${root}/a.ts (edit was saved): spawnSync npx ENOENT`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
