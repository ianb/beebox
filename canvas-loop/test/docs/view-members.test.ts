// Every member of the sketch's `View` is documented: TEA.md or BRUSHES.md
// names it as `v.<name>`, so a new call cannot ship undocumented. And no
// member of `View` or `Util` hands a sketch a GPU object.
import assert from "node:assert/strict";
import { test } from "node:test";
import { interfaceBody, memberNames, read } from "./tea-members.js";

const tea = read("src/core/tea.ts");
/** Every `v.<name>` the two sketch docs mention. */
const documented = new Set([...`${read("TEA.md")}\n${read("BRUSHES.md")}`.matchAll(/\bv\.(\w+)/gu)].map((m) => m[1]));

test("every View member is named as v.<name> in TEA.md or BRUSHES.md", () => {
  const names = memberNames(interfaceBody(tea, "View"));
  assert.ok(names.length > 40, `found ${names.length} View members; the parser missed some`);
  const missing = names.filter((name) => !documented.has(name));
  assert.deepEqual(missing, [], `View members with no v.<name> in TEA.md or BRUSHES.md: ${missing.join(", ")}`);
});

test("no View or Util member is typed with a GPU object", () => {
  for (const name of ["View", "Util"]) {
    const gpu = interfaceBody(tea, name).match(/\bGPU\w*/gu) ?? [];
    assert.deepEqual(gpu, [], `${name} mentions ${gpu.join(", ")}`);
  }
});
