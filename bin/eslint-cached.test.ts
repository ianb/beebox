// The key that bin/eslint-cached.ts puts in eslint's cache name: it must move
// when any file a type-aware rule could read moves, and only then.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { sourceKey } from "./eslint-cached.js";

test("the cache key follows every source file on disk, staged or not, and ignores docs", () => {
  const root = mkdtempSync(join(tmpdir(), "eslint-cached-"));
  const git = (...args: string[]): void => {
    execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { stdio: "ignore" });
  };
  const write = (name: string, text: string): void => writeFileSync(join(root, name), text);
  try {
    git("init");
    write("B.ts", "export const f = (): void => {};\n");
    write("notes.md", "one\n");
    write(".gitignore", "ignored.ts\n");
    git("add", ".");
    git("commit", "-m", "start");
    const start = sourceKey(root);

    write("notes.md", "two\n");
    write("ignored.ts", "1;\n");
    assert.equal(sourceKey(root), start);

    // The reported case: only the imported file's type changes.
    write("B.ts", "export const f = async (): Promise<void> => {};\n");
    const edited = sourceKey(root);
    assert.notEqual(edited, start);
    // A second edit to a file that was already dirty.
    write("B.ts", "export const f = (): number => 1;\n");
    assert.notEqual(sourceKey(root), edited);
    write("B.ts", "export const f = (): void => {};\n");
    assert.equal(sourceKey(root), start);

    write("new.ts", "1;\n");
    assert.notEqual(sourceKey(root), start);
    rmSync(join(root, "new.ts"));
    assert.equal(sourceKey(root), start);

    // An install or a build changes the types without touching a tracked file.
    write(".git/info/exclude", "node_modules/\ndist/\n");
    mkdirSync(join(root, "node_modules/.pnpm"), { recursive: true });
    mkdirSync(join(root, "beebox/dist"), { recursive: true });
    write("node_modules/other.d.ts", "1;\n");
    write("beebox/dist/out.js", "1;\n");
    assert.equal(sourceKey(root), start);
    write("node_modules/.pnpm/lock.yaml", "one\n");
    const installed = sourceKey(root);
    assert.notEqual(installed, start);
    write("beebox/dist/out.d.ts", "export {};\n");
    assert.notEqual(sourceKey(root), installed);
    rmSync(join(root, "node_modules"), { recursive: true });
    rmSync(join(root, "beebox"), { recursive: true });
    assert.equal(sourceKey(root), start);

    rmSync(join(root, "B.ts"));
    assert.notEqual(sourceKey(root), start);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
