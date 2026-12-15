// Member names of the sketch's `DrawTools` and `UpdateTools`, parsed from src/core/tea.ts,
// for the doc checks (view-members.test.ts, facts.test.ts).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

export const dappleRoot = new URL("../../", import.meta.url);

/** A file under dapple/, as text. */
export const read = (path: string): string => readFileSync(new URL(path, dappleRoot), "utf8");

/** The public tools are assembled from the shared and conditional members. */
export function interfaceBody(source: string, name: string): string {
  if (name === "DrawTools") return interfaceBody(source, "DrawingTools") + interfaceBody(source, "NoiseTools");
  if (name === "UpdateTools") return interfaceBody(source, "RuntimeTools") + interfaceBody(source, "EnvironmentTools");
  const start = source.indexOf(`\ninterface ${name}`);
  assert.ok(start !== -1, `interface ${name} in core/tea.ts`);
  const end = source.indexOf("\n}", start);
  return source.slice(start, end);
}

/** Member names declared at the interface's first level (two-space indent). */
export function memberNames(body: string): string[] {
  const names = [...body.matchAll(/^ {2}(?:readonly )?(\w+)\??[(:<]/gmu)].map((m) => m[1] ?? "");
  return [...new Set(names)];
}
