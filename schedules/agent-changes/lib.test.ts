import assert from "node:assert/strict";
import test from "node:test";
import { addToHistory, formatBriefing, hasWork, isAgentSurface, issueTitle, OWN_OUTPUT, pruneOld } from "./lib.ts";

test("isAgentSurface: a generator outside docs-gen counts", () => {
  assert.equal(isAgentSurface("beebox/src/core/views/doc/core.ts"), true);
  assert.equal(isAgentSurface("beebox/src/core/chat/voice-doc.ts"), true);
});

test("isAgentSurface: internal code and the frontend do not count", () => {
  assert.equal(isAgentSurface("beebox/src/frontend/src/App.tsx"), false);
  assert.equal(isAgentSurface("beebox/docs/implemented-plans/agent-changes.md"), false);
});

test("isAgentSurface: the curator's own doc does not wake it, though its neighbors do", () => {
  assert.equal(isAgentSurface(OWN_OUTPUT), false);
  assert.equal(isAgentSurface("beebox/docs/box/todos.md"), true);
});

test("hasWork: an unlanded branch is work with no new landings", () => {
  assert.equal(hasWork({ landings: [], closedIssues: [], unlanded: [] }), false);
  assert.equal(hasWork({ landings: [], closedIssues: [], unlanded: ["abc entry"] }), true);
});

test("issueTitle: reads a quoted title, and falls back to the path", () => {
  assert.equal(issueTitle({ path: "p.md", source: '---\ntitle: "A thing"\n---\n' }), "A thing");
  assert.equal(issueTitle({ path: "p.md", source: "no frontmatter" }), "p.md");
});

test("formatBriefing: names the unlanded commits only when there are some", () => {
  const base = { landings: [], closedIssues: [], previous: "a".repeat(40), head: "b".repeat(40) };
  assert.equal(formatBriefing({ ...base, unlanded: [] }).includes("bin/land"), false);
  assert.equal(formatBriefing({ ...base, unlanded: ["abc entry"] }).includes("bin/land"), true);
});

const line = (date: string, text: string) => `- ${date} (abc1234): ${text}`;

test("pruneOld: an entry leaves on the day after the window, and prose stays", () => {
  const text = ["# Title", "", line("2026-12-20", "new"), line("2026-11-26", "edge"), line("2026-11-25", "old")].join("\n");
  assert.equal(pruneOld({ text, today: "2026-12-26", days: 30 }), ["# Title", "", line("2026-12-20", "new"), line("2026-11-26", "edge")].join("\n"));
});

test("addToHistory: a new line joins its month, newest first, and a known line changes nothing", () => {
  const history = new Map([["2026-12", `# heading\n\n${line("2026-12-05", "kept")}\n`]]);
  const changed = addToHistory({ text: [line("2026-12-20", "added"), line("2026-12-05", "kept"), line("2026-11-30", "other month")].join("\n"), history });
  assert.deepEqual([...changed.keys()].toSorted(), ["2026-11", "2026-12"]);
  assert.deepEqual((changed.get("2026-12") ?? "").split("\n").filter((l) => l.startsWith("- ")), [line("2026-12-20", "added"), line("2026-12-05", "kept")]);
  assert.equal(addToHistory({ text: line("2026-12-05", "kept"), history }).size, 0);
});
