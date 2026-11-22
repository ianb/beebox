// The facts base covers the reference files it replaces: pinned copies of
// TEA.md and BRUSHES.md (test/docs/fixtures/, at the commit the base was seeded
// from) must reach the base block by block before the files are retired
// (plan:canvas-loop-doc-staging, track 3). Seeding is verbatim, so the checks
// are mechanical: every block appears whole in some fact's text, or its number
// is listed in a fact's `source` and each of its top-level list items appears
// in some fact; every heading is some fact's source; every backticked string
// appears in some fact. Also: every View member and helper module is named.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FIXTURES, blocks, fixture, headings, identifiers, listItems, loadFacts, parseSource, slug, squash } from "./facts-base.js";
import { interfaceBody, memberNames, read } from "./tea-members.js";

const facts = loadFacts();
const texts = facts.map((f) => squash(f.text));
const inSomeFact = (s: string): boolean => texts.some((t) => t.includes(squash(s)));
const sources = facts.map((f) => parseSource(f.source)).filter((s) => s !== null);

for (const doc of FIXTURES) {
  const markdown = fixture(doc);

  test(`${doc}: every block is stated in some fact`, () => {
    const listed = new Set(sources.filter((s) => s.doc === doc).flatMap((s) => s.blocks));
    const missing: string[] = [];
    for (const b of blocks(markdown)) {
      if (squash(b.body) === "" || inSomeFact(b.body)) continue;
      const items = listItems(b.body).filter((it) => !inSomeFact(it));
      if (listed.has(b.n) && items.length === 0) continue;
      missing.push(`${doc}#${b.heading}/${b.n}${listed.has(b.n) ? ` (listed; ${items.length} items in no fact)` : ""}: ${squash(b.body).slice(0, 60)}`);
    }
    assert.deepEqual(missing, [], "blocks no fact states verbatim");
  });

  test(`${doc}: every listed block number is a block under the source's heading`, () => {
    const byN = new Map(blocks(markdown).map((b) => [b.n, b]));
    for (const f of facts) {
      const s = parseSource(f.source);
      if (s?.doc !== doc) continue;
      for (const n of s.blocks) assert.equal(byN.get(n)?.heading, s.anchor, `${f.file}.yaml ${f.id}: block ${n} is not under #${s.anchor}`);
    }
  });

  test(`${doc}: every heading is the source of some fact`, () => {
    const used = new Set(sources.filter((s) => s.doc === doc).map((s) => s.anchor));
    const missing = headings(markdown).map((h) => slug(h)).filter((a) => !used.has(a));
    assert.deepEqual(missing, [], `${doc} headings no fact names as its source`);
  });

  test(`${doc}: every backticked string appears in some fact`, () => {
    // Per block: a stray backtick in one block must not shift the pairing in the next.
    const ids = new Set(blocks(markdown).flatMap((b) => identifiers(b.body)));
    const missing = [...ids].filter((id) => !inSomeFact(id));
    assert.deepEqual(missing, [], `${doc} backticked strings in no fact`);
  });
}

test("every View member is named as v.<name> in some fact", () => {
  const named = new Set(facts.flatMap((f) => [...f.text.matchAll(/\bv\.(\w+)/gu)].map((m) => m[1])));
  const missing = memberNames(interfaceBody(read("src/core/tea.ts"), "View")).filter((name) => !named.has(name));
  assert.deepEqual(missing, [], "View members no fact names");
});

test("every helper module is named in some fact", () => {
  const list = /export const HELPERS = \[([^\]]+)\]/u.exec(read("src/core/helper-modules.ts"))?.[1] ?? "";
  const helpers = [...list.matchAll(/"(\w+)"/gu)].map((m) => m[1] ?? "");
  assert.ok(helpers.length >= 5, "HELPERS parse");
  const missing = helpers.filter((h) => !texts.some((t) => t.includes(`/${h}`)));
  assert.deepEqual(missing, [], "helper modules no fact names as /<name>");
});
