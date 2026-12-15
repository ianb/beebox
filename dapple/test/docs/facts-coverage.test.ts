// The facts base covers the API a sketch can call: every DrawTools member and every
// helper module is named in some fact. Until rollout (plan:dapple-doc-staging,
// track 5) this file also checked, block by block, that the base held all of
// the retired TEA.md and BRUSHES.md; that passed against their last copies
// (commit 10381688e) before they were deleted.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadFacts, squash } from "./facts-base.js";
import { interfaceBody, memberNames, read } from "./tea-members.js";

const facts = loadFacts();
const texts = facts.map((f) => squash(f.text));

test("every DrawTools member is named as d.<name> in some fact", () => {
  const named = new Set(facts.flatMap((f) => [...f.text.matchAll(/\bd\.(\w+)/gu)].map((m) => m[1])));
  const missing = memberNames(interfaceBody(read("src/core/tea.ts"), "DrawTools")).filter((name) => !named.has(name));
  assert.deepEqual(missing, [], "DrawTools members no fact names");
});

test("every helper module is named in some fact", () => {
  const list = /export const HELPERS = \[([^\]]+)\]/u.exec(read("src/core/helper-modules.ts"))?.[1] ?? "";
  const helpers = [...list.matchAll(/"(\w+)"/gu)].map((m) => m[1] ?? "");
  assert.ok(helpers.length >= 5, "HELPERS parse");
  const missing = helpers.filter((h) => !texts.some((t) => t.includes(`/${h}`)));
  assert.deepEqual(missing, [], "helper modules no fact names as /<name>");
});
