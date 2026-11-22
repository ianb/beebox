// Member names of the sketch's `View` and `Util`, parsed from src/core/tea.ts,
// for the doc checks (view-members.test.ts, facts.test.ts).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

export const canvasLoopRoot = new URL("../../", import.meta.url);

/** A file under canvas-loop/, as text. */
export const read = (path: string): string => readFileSync(new URL(path, canvasLoopRoot), "utf8");

/** The body of `export interface <name> … {` in `source`, to its closing brace at column 0. */
export function interfaceBody(source: string, name: string): string {
  const start = source.indexOf(`\nexport interface ${name}`);
  assert.ok(start !== -1, `interface ${name} in core/tea.ts`);
  const end = source.indexOf("\n}", start);
  return source.slice(start, end);
}

/** Member names declared at the interface's first level (two-space indent). */
export function memberNames(body: string): string[] {
  const names = [...body.matchAll(/^ {2}(?:readonly )?(\w+)\??[(:<]/gmu)].map((m) => m[1] ?? "");
  return [...new Set(names)];
}
