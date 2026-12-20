// Runtime messages and source comments cite the produced sketch docs by name:
// a message as "(dapple docs, draw-symbols)" (the same text reaches box
// authors, whose copy is dapple-draw-symbols.md), a comment as
// docs/draw-symbols.md. Each cited name must be a produced file, and nothing
// in src/ may cite the retired TEA.md or BRUSHES.md.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { anchors } from "./facts-base.js";
import { dappleRoot, read } from "./tea-members.js";

const sources = readdirSync(new URL("src/", dappleRoot), { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".ts") || f.endsWith(".tsx"))
  .map((f) => ({ path: `src/${f}`, text: read(`src/${f}`) }));

const produced = (name: string): boolean => existsSync(new URL(`docs/${name}.md`, dappleRoot));

test("every '(dapple docs, <topic>)' citation names a produced doc", () => {
  let cited = 0;
  for (const { path, text } of sources) {
    for (const [, list = ""] of text.matchAll(/dapple docs, ([a-z-]+(?:(?:, | and )[a-z-]+)*)\)/gu)) {
      for (const name of list.split(/, | and /u)) {
        cited += 1;
        assert.ok(produced(name), `${path}: cites "dapple docs, ${name}", but docs/${name}.md does not exist`);
      }
    }
  }
  assert.ok(cited >= 2, `found ${cited} citations; the pattern missed some`);
});

test("every docs/<name>.md a source comment names exists", () => {
  for (const { path, text } of sources) {
    for (const [, name = ""] of text.matchAll(/\bdocs\/([a-z-]+)\.md\b/gu)) {
      assert.ok(produced(name), `${path}: names docs/${name}.md, which does not exist`);
    }
  }
});

test("no source cites the retired TEA.md or BRUSHES.md", () => {
  const stale = sources.filter(({ text }) => /\b(?:TEA|BRUSHES)\.md\b/u.test(text)).map(({ path }) => path);
  assert.deepEqual(stale, []);
});

test("doc sections named in help, warnings and source comments exist", () => {
  for (const { path, text } of sources) {
    for (const [, file = "", anchor = ""] of text.matchAll(/\b(docs\/[a-z-]+\.md|USING\.md)#([a-z0-9-]+)/gu)) {
      assert.ok(anchors(read(file)).has(anchor), path + " cites missing section " + file + "#" + anchor);
    }
  }
});
