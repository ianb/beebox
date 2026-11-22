// Every member of the sketch's `View` is documented: a produced sketch doc
// (docs/*.md) names it as `v.<name>`, so a new call cannot ship undocumented. And no
// member of `View` or `Util` hands a sketch a GPU object.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { canvasLoopRoot, interfaceBody, memberNames, read } from "./tea-members.js";

const tea = read("src/core/tea.ts");
/** Every `v.<name>` the sketch docs mention. */
const docs = readdirSync(new URL("docs/", canvasLoopRoot)).filter((f) => f.endsWith(".md"));
const documented = new Set(docs.flatMap((f) => [...read(`docs/${f}`).matchAll(/\bv\.(\w+)/gu)].map((m) => m[1])));

test("every View member is named as v.<name> in docs/", () => {
  const names = memberNames(interfaceBody(tea, "View"));
  assert.ok(names.length > 40, `found ${names.length} View members; the parser missed some`);
  const missing = names.filter((name) => !documented.has(name));
  assert.deepEqual(missing, [], `View members with no v.<name> in docs/: ${missing.join(", ")}`);
});

test("no View or Util member is typed with a GPU object", () => {
  for (const name of ["View", "Util"]) {
    const gpu = interfaceBody(tea, name).match(/\bGPU\w*/gu) ?? [];
    assert.deepEqual(gpu, [], `${name} mentions ${gpu.join(", ")}`);
  }
});
