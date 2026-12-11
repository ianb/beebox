// # The guide names every part of the recipe interface
//
// A box agent writes a recipe from `docs/box/sources.md` alone. In the build
// evals, builders that could not find a field in the guide went to the type
// definition files for it. So each member of the interface a recipe touches
// (`src/core/sources/define/core.ts`, `define/fetch.ts`, the record in
// `result.ts`) must appear in the guide, in code style.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { containing } from "@ianbicking/tap-check/check";
import * as fs from "node:fs/promises";
import { RunResultSchema } from "../../../../src/core/sources/result.js";

const read = (rel: string) => fs.readFile(new URL(`../../../../${rel}`, import.meta.url), "utf8");

/** The member names of `export interface <name> { … }` in a source file. */
function members(source: string, name: string): string[] {
  const start = source.indexOf(`export interface ${name}`);
  if (start === -1) return [];
  const body = source.slice(start, source.indexOf("\n}", start));
  return [...body.matchAll(/^ {2}(\w+)[(:?]/gm)].map((match) => match[1] ?? "");
}

/** In the reference block or in code style: `ctx.warn`, `fingerprint`, `at?: string`, `{ id:`. */
function named(guide: string, name: string): boolean {
  return [`\`${name}`, `ctx.${name}`, ` ${name}?`, ` ${name}:`, ` ${name},`, ` ${name}(`, `{ ${name}`, `?${name}`].some((form) => guide.includes(form));
}

// Carried for the browser route, which is not built; a recipe has no use for it yet.
const NOT_FOR_RECIPES = new Set(["uses"]);

void test("each member of the recipe interface is in the guide", async (t) => {
  const guide = await read("docs/box/sources.md");
  const core = await read("src/core/sources/define/core.ts");
  const fetch = await read("src/core/sources/define/fetch.ts");
  const names = [
    ...["SourceContext", "OkOptions", "SourceDefinition"].flatMap((name) => members(core, name)),
    ...["FetchOptions", "Fetched"].flatMap((name) => members(fetch, name)),
    "id", "data", "target", "at", "fingerprint", "files",
  ].filter((name) => !NOT_FOR_RECIPES.has(name));
  // The parse found the interfaces: a rename must fail here, not pass with an empty list.
  t.check(members(core, "SourceContext"), containing(["saveFile", "cursor"]));
  t.check(members(fetch, "Fetched"), containing(["bytes"]));
  t.check([...new Set(names)].filter((name) => !named(guide, name)), []);
  // The failure kinds the guide lists are the ones a result accepts.
  const kinds = ["auth-required", "blocked", "changed", "rate-limited", "unreachable", "gone"];
  t.check(kinds.filter((kind) => !guide.includes(`"${kind}"`)), []);
  t.check(kinds.map((kind) => RunResultSchema.safeParse(kind === "auth-required" ? { kind, reason: "logged-out", fixableBy: "person" } : kind === "rate-limited" ? { kind } : { kind, detail: "x" }).success), kinds.map(() => true));
});
