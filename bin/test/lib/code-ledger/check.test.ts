import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { checkSlice, type CheckInput } from "../../../lib/code-ledger/check.js";
import { rowSchema, type FileFacts, type Row } from "../../../lib/code-ledger/schema.js";

function fileFacts(path: string, over?: Partial<FileFacts>): FileFacts {
  return { path, slice: "s", lines: 3, importers: [], testImporters: 0, namedBy: [], reach: [], testOnlyExports: [], created: "", lastChange: "", commits: 0, ...over };
}

function row(over: Partial<Row> & { path: string }): Row {
  return { does: "Adds two numbers for the caller.", features: ["math"], verdict: "keep", ...over };
}

function problems(rows: Row[], over?: Partial<CheckInput>): string[] {
  const text = new Map([
    ["a.ts", "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten"],
    ["b.ts", 'import "./a.js"'],
  ]);
  return checkSlice({
    slice: "s",
    rows,
    allRows: new Map(rows.map((item) => [item.path, item])),
    facts: { commit: "c", commitDate: "", tests: [], excluded: [], files: [fileFacts("a.ts", { importers: ["b.ts"] }), fileFacts("b.ts")] },
    features: [{ id: "math", name: "Math", kind: "platform", does: "Adds.", surfaces: [] }],
    text,
    paths: new Set(text.keys()),
    search: () => ["b.ts"],
    ...over,
  });
}

const dead = { verdict: "delete", category: "dead", why: "Nothing calls it now." } as const;

test("coverage: every file has exactly one row", async (t) => {
  t.check(problems([row({ path: "a.ts" }), row({ path: "b.ts" })]), []);
  t.check(problems([row({ path: "a.ts" }), row({ path: "a.ts" })]), ["a.ts: two rows", "b.ts: no row"]);
});

test("a quote may sit up to three lines from its citation", async (t) => {
  const quoted = (at: string): string[] =>
    problems([row({ path: "a.ts", evidence: [{ at, quote: "five" }] }), row({ path: "b.ts" })]);
  t.check(quoted("a.ts:5"), []);
  t.check(quoted("a.ts:8"), []);
  t.check(quoted("a.ts:9"), ["a.ts: quote is not at a.ts:9: five"]);
});

test("a recorded search must give the same files again", async (t) => {
  const evidence = [{ search: "a.js", in: ["."], hits: [] }];
  t.check(problems([row({ path: "a.ts", evidence }), row({ path: "b.ts" })]), [
    'a.ts: search "a.js" differs when run again: not listed b.ts; listed but absent none',
  ]);
});

test("deleting a file that a kept file imports needs an explanation", async (t) => {
  const evidence = [{ at: "a.ts:1", quote: "one\ntwo" }];
  t.check(problems([row({ path: "a.ts", ...dead, evidence }), row({ path: "b.ts" })]), [
    "a.ts: delete, but b.ts imports it; explain in callers",
  ]);
  t.check(problems([row({ path: "a.ts", ...dead, evidence }), row({ path: "b.ts", ...dead, evidence })]), []);
});

test("overlapping cuts are refused, since their lines would count twice", async (t) => {
  const cut = (lines: [number, number]): NonNullable<Row["cuts"]>[number] => ({ ...dead, lines, evidence: [{ at: "a.ts:1", quote: "one\ntwo" }] });
  t.check(problems([row({ path: "a.ts", cuts: [cut([1, 4]), cut([4, 6])] }), row({ path: "b.ts" })]), [
    "a.ts: cut 4-6 overlaps the one before it",
  ]);
});

test("a judgment that belongs to the boxholder can only ask", async (t) => {
  const parsed = rowSchema.safeParse({ ...row({ path: "a.ts" }), ...dead, category: "settled", evidence: [{ at: "a.ts:1", quote: "one two" }] });
  t.check(parsed.error?.issues.map((issue) => issue.message), ["category settled must have verdict ask"]);
});
