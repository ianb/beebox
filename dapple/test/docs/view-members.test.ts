// Every member of the sketch's `DrawTools` is documented: a produced sketch doc
// (docs/*.md) names it as `d.<name>`, so a new call cannot ship undocumented. And no
// member of `DrawTools` or `UpdateTools` hands a sketch a GPU object.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { dappleRoot, interfaceBody, memberNames, read } from "./tea-members.js";

const tea = read("src/core/tea.ts");
/** Every `d.<name>` the sketch docs mention. */
const docs = readdirSync(new URL("docs/", dappleRoot)).filter((f) => f.endsWith(".md"));
const documented = new Set(docs.flatMap((f) => [...read(`docs/${f}`).matchAll(/\bd\.(\w+)/gu)].map((m) => m[1])));

test("every DrawTools member is named as d.<name> in docs/", () => {
  const names = memberNames(interfaceBody(tea, "DrawTools"));
  assert.ok(names.length > 40, `found ${names.length} DrawTools members; the parser missed some`);
  const missing = names.filter((name) => !documented.has(name));
  assert.deepEqual(missing, [], `DrawTools members with no d.<name> in docs/: ${missing.join(", ")}`);
});

test("no DrawTools or UpdateTools member is typed with a GPU object", () => {
  for (const name of ["DrawTools", "UpdateTools"]) {
    const gpu = interfaceBody(tea, name).match(/\bGPU\w*/gu) ?? [];
    assert.deepEqual(gpu, [], `${name} mentions ${gpu.join(", ")}`);
  }
});
