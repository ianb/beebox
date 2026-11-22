// Structural checks on the facts base (canvas-loop/facts/*.yaml) and the docs
// produced from it (docs/start.md and, at threshold topic, docs/<name>.md), per
// facts/PRODUCE.md. They prove shape, sizes and that identifiers survive
// production; the fidelity pass checks meaning. The threshold is the one
// start.md was produced at (its header); FACTS_THRESHOLD, when set, must match it.
// Coverage of the retired reference files: facts-coverage.test.ts.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { AUDIENCES, EVIDENCE, FIXTURES, HELD, anchors, fixture, identifiers, isKind, kindNames, loadFacts, parseSource, squash, type Tier } from "./facts-base.js";
import { canvasLoopRoot, interfaceBody, memberNames, read } from "./tea-members.js";

const POINTED_DOCS = new Set(["TEA.md", "BRUSHES.md", "README.md"]);
const START_MAX = 12_000;
const TOPIC_MAX = 24_000;

const facts = loadFacts();
const byId = new Map(facts.map((f) => [f.id, f]));
const start = read("docs/start.md");
const startFlat = squash(start);
const declared = /^<!-- Produced from canvas-loop\/facts\/ at threshold (core|index|topic); edit the base, not this file\. -->$/mu.exec(start)?.[1];
const fixtureAnchors = new Map<string, Set<string>>(FIXTURES.map((d) => [d, anchors(fixture(d))]));
/** Produced topic files by name (without `.md`); empty below threshold topic. */
const topicFiles = new Map(
  readdirSync(new URL("docs/", canvasLoopRoot))
    .filter((f) => f.endsWith(".md") && f !== "start.md")
    .map((f) => [f.replace(/\.md$/u, ""), read(`docs/${f}`)]),
);

test("start.md declares the threshold it was produced at", () => {
  assert.ok(declared !== undefined, "docs/start.md needs its header line: <!-- Produced from canvas-loop/facts/ at threshold <t>; edit the base, not this file. -->");
  const env = process.env.FACTS_THRESHOLD;
  if (env !== undefined && env !== "") assert.equal(declared, env, "FACTS_THRESHOLD differs from start.md's header");
});

test("every fact has valid fields", () => {
  const seen = new Set<string>();
  for (const f of facts) {
    const where = `${f.file}.yaml ${f.id}`;
    assert.match(f.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/u, `${where}: id must be kebab-case`);
    assert.ok(!seen.has(f.id), `${where}: id is not unique`);
    seen.add(f.id);
    assert.ok(isKind(f.kind), `${where}: kind must be one of ${kindNames()}`);
    if (f.tier !== "topic") assert.ok(f.why !== undefined && f.why.trim() !== "", `${where}: why is required for tier ${f.tier}`);
    if (f.why?.startsWith(HELD) === true) assert.equal(f.tier, "omit", `${where}: a held fact ("${HELD}") stays tier omit until the follow-up`);
    for (const e of f.evidence) assert.ok(EVIDENCE.some((p) => e.startsWith(p)), `${where}: evidence "${e}" must start with ${EVIDENCE.join(" ")}`);
    for (const a of f.audience) assert.ok(AUDIENCES.has(a), `${where}: audience "${a}" must be author or box`);
    for (const n of f.needs) assert.ok(byId.has(n), `${where}: needs unknown fact ${n}`);
  }
});

test("every source names new or a heading of the pinned TEA.md or BRUSHES.md", () => {
  for (const f of facts) {
    const src = parseSource(f.source);
    if (src === null) continue;
    assert.ok(fixtureAnchors.get(src.doc)?.has(src.anchor), `${f.file}.yaml ${f.id}: ${f.source} names no heading`);
  }
});

test("needs has no cycle", () => {
  const done = new Set<string>();
  const visit = (id: string, path: string[]): void => {
    assert.ok(!path.includes(id), `needs cycle: ${[...path, id].join(" → ")}`);
    if (done.has(id)) return;
    for (const n of byId.get(id)?.needs ?? []) visit(n, [...path, id]);
    done.add(id);
  };
  for (const f of facts) visit(f.id, []);
});

test(`start.md is at most ${START_MAX} characters`, () => {
  assert.ok(start.length <= START_MAX, `docs/start.md is ${start.length} characters`);
});

test("core facts need only facts the start file states or indexes", () => {
  const allowed = new Set<Tier>(declared === "core" ? ["core"] : ["core", "index"]);
  for (const f of facts.filter((x) => x.tier === "core")) {
    for (const n of f.needs) {
      const tier = byId.get(n)?.tier;
      assert.ok(tier !== undefined && allowed.has(tier), `${f.file}.yaml ${f.id}: needs ${n} (tier ${tier}), which start.md does not carry`);
    }
  }
});

test("every core fact's backticked identifiers appear in start.md", () => {
  for (const f of facts.filter((x) => x.tier === "core")) {
    const missing = identifiers(f.text).filter((id) => !startFlat.includes(id));
    assert.deepEqual(missing, [], `${f.file}.yaml ${f.id}: identifiers missing from docs/start.md`);
  }
});

/** The start file's index lines, by facts file name: `- **<file>**: …`. */
function indexLines(): Map<string, string> {
  const lines = new Map<string, string>();
  for (const m of start.matchAll(/^- \*\*([a-z0-9-]+)\*\*.*$/gmu)) {
    const name = m[1] ?? "";
    assert.ok(!lines.has(name), `docs/start.md: two index lines for ${name}`);
    lines.set(name, m[0]);
  }
  return lines;
}

test("index lines: one per facts file with index facts, naming every index fact's identifiers", (t) => {
  if (declared === "core") return t.skip("threshold core has no index");
  const lines = indexLines();
  const withIndex = new Set(facts.filter((f) => f.tier === "index").map((f) => f.file));
  assert.deepEqual([...lines.keys()].toSorted(), [...withIndex].toSorted(), "index lines must match the facts files that hold index facts");
  for (const f of facts.filter((x) => x.tier === "index")) {
    const line = squash(lines.get(f.file) ?? "");
    const missing = identifiers(f.text).filter((id) => !line.includes(id));
    assert.deepEqual(missing, [], `${f.file}.yaml ${f.id}: identifiers missing from its index line`);
  }
});

test("threshold index: index lines point at TEA.md, BRUSHES.md or README.md sections that exist", (t) => {
  if (declared !== "index") return t.skip("only at threshold index");
  const live = new Map([...POINTED_DOCS].map((d) => [d, anchors(read(d))]));
  for (const [name, line] of indexLines()) {
    const pointers = [...line.matchAll(/\]\(\.\.\/([A-Z]+\.md)#([\w-]+)\)/gu)];
    assert.ok(pointers.length > 0, `index line ${name}: no ](../TEA.md#section) pointer`);
    for (const [, doc = "", anchor = ""] of pointers) {
      assert.ok(POINTED_DOCS.has(doc), `index line ${name}: points at ${doc}`);
      assert.ok(live.get(doc)?.has(anchor), `index line ${name}: ${doc}#${anchor} names no heading`);
    }
  }
});

test("threshold topic: each index line points at its own topic file", (t) => {
  if (declared !== "topic") return t.skip("only at threshold topic");
  for (const [name, line] of indexLines()) {
    assert.ok(line.includes(`](${name}.md)`), `index line ${name}: no ](${name}.md) pointer`);
  }
});

test("v.<name> and u.<name> on index lines are View and Util members", (t) => {
  if (declared === "core") return t.skip("threshold core has no index");
  const tea = read("src/core/tea.ts");
  const members = { v: new Set(memberNames(interfaceBody(tea, "View"))), u: new Set(memberNames(interfaceBody(tea, "Util"))) };
  for (const [name, line] of indexLines()) {
    for (const [, side = "", member = ""] of line.matchAll(/\b([vu])\.(\w+)/gu)) {
      const known = side === "v" ? members.v : members.u;
      assert.ok(known.has(member), `index line ${name}: ${side}.${member} is not a member of ${side === "v" ? "View" : "Util"}`);
    }
  }
});

test("below threshold topic, no topic file is produced", (t) => {
  if (declared === "topic") return t.skip("threshold topic");
  assert.deepEqual([...topicFiles.keys()], [], "docs/ holds topic files, but start.md was not produced at threshold topic");
});

test("threshold topic: one topic file per facts file with index or topic facts", (t) => {
  if (declared !== "topic") return t.skip("only at threshold topic");
  const want = new Set(facts.filter((f) => f.tier === "index" || f.tier === "topic").map((f) => f.file));
  assert.deepEqual([...topicFiles.keys()].toSorted(), [...want].toSorted());
  for (const [name, text] of topicFiles) assert.ok(text.length <= TOPIC_MAX, `docs/${name}.md is ${text.length} characters`);
});

test("threshold topic: every index and topic fact's identifiers appear in its topic file", (t) => {
  if (declared !== "topic") return t.skip("only at threshold topic");
  for (const f of facts.filter((x) => x.tier === "index" || x.tier === "topic")) {
    const flat = squash(topicFiles.get(f.file) ?? "");
    const missing = identifiers(f.text).filter((id) => !flat.includes(id));
    assert.deepEqual(missing, [], `${f.file}.yaml ${f.id}: identifiers missing from docs/${f.file}.md`);
  }
});

test("threshold topic: every backticked token in a produced file appears in a published fact", (t) => {
  if (declared !== "topic") return t.skip("only at threshold topic");
  const base = squash(facts.filter((f) => f.tier !== "omit").map((f) => f.text).join("\n"));
  for (const [name, text] of [["start", start], ...topicFiles] as const) {
    const invented = identifiers(text).filter((id) => !base.includes(id));
    assert.deepEqual(invented, [], `docs/${name}.md: backticked text that no published fact holds`);
  }
});

test("threshold topic: relative links resolve, and no produced file names a retired or missing doc", (t) => {
  if (declared !== "topic") return t.skip("only at threshold topic");
  const docsDir = new URL("docs/", canvasLoopRoot);
  for (const [name, text] of [["start", start], ...topicFiles] as const) {
    const where = `docs/${name}.md`;
    for (const [, target = ""] of text.matchAll(/\]\(([^)\s]+)\)/gu)) {
      if (/^[a-z]+:/u.test(target)) continue;
      const [path = "", anchor] = target.split("#");
      const file = path === "" ? new URL(`${name}.md`, docsDir) : new URL(path, docsDir);
      assert.ok(existsSync(file), `${where}: link ${target} names no file`);
      if (anchor !== undefined && file.pathname.endsWith(".md")) {
        const rel = file.pathname.slice(canvasLoopRoot.pathname.length);
        assert.ok(anchors(read(rel)).has(anchor), `${where}: link ${target} names no heading`);
      }
    }
    assert.doesNotMatch(text, /\b(?:TEA|BRUSHES)\.md\b/u, `${where}: names a retired reference file`);
    // A bare doc name (not a path such as out/transcript.md) must be a produced file.
    for (const [, doc = ""] of text.matchAll(/(?<![\w/.-])([a-z][a-z0-9-]*)\.md\b/gu)) {
      assert.ok(doc === "start" || topicFiles.has(doc), `${where}: names ${doc}.md, which is not a produced file`);
    }
  }
});
