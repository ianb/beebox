import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { idlePaths, priceLedger } from "../../../lib/code-ledger/price.js";
import { usageOf, type SurfaceUsage } from "../../../lib/code-ledger/usage.js";
import type { Decision, Facts, FileFacts, Row } from "../../../lib/code-ledger/schema.js";

const file = (path: string, importers: string[]): FileFacts => ({
  path,
  slice: "s",
  lines: 3,
  importers,
  testImporters: 0,
  namedBy: [],
  reach: [],
  testOnlyExports: [],
  created: "",
  lastChange: "",
  commits: 1,
});
const base = { does: "Does one small thing for a test.", evidence: [{ at: "a.ts:1", quote: "line" }] };
const rows: Row[] = [
  { ...base, path: "x/call.ts", features: ["call"], verdict: "keep" },
  { ...base, path: "x/old.ts", features: ["core"], verdict: "ask", category: "dead", why: "Code of a finished migration" },
  {
    ...base,
    path: "x/core.ts",
    features: ["core"],
    verdict: "keep",
    cuts: [
      { lines: [1, 2], verdict: "delete", category: "dead", why: "Nothing calls it", evidence: base.evidence },
      { lines: [2, 3], verdict: "delete", category: "dead", why: "Nothing calls it", evidence: base.evidence },
      { lines: [4, 5], verdict: "ask", category: "dead", why: "Reads what the Migration replaced", evidence: base.evidence },
      { lines: [5, 5], verdict: "ask", category: "hedge", why: "A guard for a rare case", evidence: base.evidence },
    ],
  },
];
const facts: Facts = {
  commit: "c",
  commitDate: "d",
  excluded: [],
  files: rows.map((row) => file(row.path, row.path === "x/call.ts" ? ["x/core.ts"] : [])),
  tests: [
    { path: "t/call.test.ts", lines: 7, imports: ["x/call.ts"] },
    { path: "t/both.test.ts", lines: 9, imports: ["x/call.ts", "x/core.ts"] },
  ],
};
const text = new Map([
  ["x/call.ts", "one\n\ntwo\nthree"],
  ["x/old.ts", "one\ntwo"],
  ["x/core.ts", "one\ntwo\nthree\nfour\nfive"],
]);
const decision = (id: string, rest: Partial<Decision>): Decision => ({ id, title: id, question: "?", evidence: "", ...rest });
const price = (decisions: Decision[]): ReturnType<typeof priceLedger> => priceLedger({ rows, facts, decisions, text });

test("overlapping findings count a line once, and blank lines never", async (t) => {
  const prices = price([decision("call", { features: ["call"] })]);
  t.check(prices.deleteLines, 3);
  t.check(prices.decisions[0], { id: "call", lines: 3, testLines: 7, files: ["x/call.ts"], cuts: [], edits: ["x/core.ts"] });
});

test("a path decision takes only the open findings its words match", async (t) => {
  const prices = price([decision("old", { paths: ["x/"], whyHas: ["migration"] })]);
  t.check(prices.decisions[0], { id: "old", lines: 4, testLines: 0, files: ["x/old.ts"], cuts: ["x/core.ts:4-5"], edits: [] });
  t.check(prices.other.findings, []);
});

test("a named path that selects nothing is reported", async (t) => {
  const decisions = [decision("old", { paths: ["x/old", "x/call"] })];
  t.check(idlePaths(decisions, price(decisions)), ["decision old: no open finding under x/call"]);
});

test("two decisions on the same lines do not add up twice", async (t) => {
  const prices = price([decision("a", { paths: ["x/old"] }), decision("b", { paths: ["x/old"] })]);
  t.check(prices.decisionLines, 2);
  t.check(prices.other.findings.length, 2);
});

test("usage is null where no log can say, and zero where one can", async (t) => {
  const raw = {
    boxes: 2,
    cards: { doc: [3, 1, "2026-12-01"] },
    verbs: { triage: [2], "engine triage": [1, 1] },
    access: { calls: { "chatPresence.set": 4 }, routes: { "/api/browse/*": 0 }, first: "a", until: "b" },
  };
  const of = (surface: string): SurfaceUsage | null => usageOf(surface, raw);
  t.check(of("card:doc"), { uses: 4, boxes: 2 });
  t.check(of("card:place"), { uses: 0, boxes: 0 });
  t.check(of("verb:triage"), { uses: 4, boxes: 2 });
  t.check(of("trpc:chat-presence.set"), { uses: 4, boxes: null });
  t.check(of("http:/api/browse/*"), { uses: 0, boxes: null });
  t.check(of("http:/api/unlisted"), null);
  t.check(of("page:/chats"), null);
});
