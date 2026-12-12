/**
 * bbx source test <Name>: run the recipe against its recorded responses.
 *
 * A trick recipe keeps fixture cases in `fixtures/<case>/` beside its
 * `index.ts`: `responses.json` maps each URL the recipe fetches to a recorded
 * response, and `expect.json` gives the result kind and record ids the recipe
 * must produce, what the recipe is given (stored ids, cursor, the time), and
 * optionally another case whose fingerprints it must match. Nothing is stored and the site is never reached: a URL the
 * case does not list fails the fetch. See plan:web-data-sources (Track C).
 */

import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { loadSource, SourceNotFoundError } from "../../../core/sources/declare.js";
import { ExpectSchema, type FixtureExpect } from "../../../core/sources/define/fixtures.js";
import { builtinRecipe } from "../../../core/sources/recipes.js";
import { isKeep, RunResultSchema, type RunResult } from "../../../core/sources/result.js";
import { getBoxTimeISO } from "../../../lib/time.js";
import { errnoCode, errorMessage } from "../../../shared/error-guards.js";
import { trickEntryPoint } from "../../../core/sources/trick-path.js";
import { launchTrick } from "./recipe-launch.js";

interface CaseInput {
  boxRoot: string;
  source: string;
  recipe: string;
  params: Record<string, unknown>;
  caseDir: string;
}

/** A fixture case that cannot be judged: its `expect.json` or the recipe's result is not readable. */
class CaseError extends Error {
  constructor(readonly problem: { in: "expect" | "result"; detail: string }) {
    super(problem.in === "expect" ? `expect.json is missing or invalid: ${problem.detail}` : `the result is invalid: ${problem.detail}`);
    this.name = "CaseError";
  }
}

async function readExpect(caseDir: string): Promise<FixtureExpect> {
  try {
    return ExpectSchema.parse(JSON.parse(await fs.readFile(path.join(caseDir, "expect.json"), "utf8")));
  } catch (e) {
    throw new CaseError({ in: "expect", detail: errorMessage(e) });
  }
}

/** Run the recipe for one case with what its `expect.json` gives it. */
async function caseResult({ boxRoot, source, recipe, params, caseDir }: CaseInput, expect: FixtureExpect): Promise<RunResult> {
  const filesDir = await fs.mkdtemp(path.join(os.tmpdir(), "bbx-source-test-"));
  try {
    const request = { boxRoot, source, recipe, params, known: expect.known ?? {}, http: {}, filesDir, now: expect.now ?? getBoxTimeISO(boxRoot), ...(expect.cursor === undefined ? {} : { cursor: expect.cursor }) };
    const run = await launchTrick(request, caseDir);
    const result = RunResultSchema.safeParse(run.result);
    if (!result.success) throw new CaseError({ in: "result", detail: result.error.message });
    return result.data;
  } finally {
    await fs.rm(filesDir, { recursive: true, force: true });
  }
}

/** Each returned record's fingerprint by id; a `keep` has the fingerprint the case gave as stored. */
function fingerprints(result: RunResult, expect: FixtureExpect): Map<string, string | null> {
  const out = new Map<string, string | null>();
  if (result.kind !== "ok") return out;
  for (const record of result.records) out.set(record.id, isKeep(record) ? (expect.known?.[record.id] ?? null) : (record.fingerprint ?? null));
  return out;
}

/** An id a result returns twice, or null. A map of fingerprints would hide the first one. */
function repeatedId(result: RunResult): string | null {
  if (result.kind !== "ok") return null;
  const seen = new Set<string>();
  for (const { id } of result.records) {
    if (seen.has(id)) return id;
    seen.add(id);
  }
  return null;
}

/** Null when the two cases agree on every id both return; else the first difference. */
async function fingerprintProblem(input: CaseInput, { result, expect, other }: { result: RunResult; expect: FixtureExpect; other: string }): Promise<string | null> {
  const otherDir = path.join(path.dirname(input.caseDir), other);
  if (otherDir === input.caseDir) return "sameFingerprintsAs names this case itself";
  const otherExpect = await readExpect(otherDir);
  const otherResult = await caseResult({ ...input, caseDir: otherDir }, otherExpect);
  const repeated = repeatedId(result) ?? repeatedId(otherResult);
  if (repeated !== null) return `record id ${repeated} is returned twice, so its fingerprint cannot be compared`;
  const theirs = fingerprints(otherResult, otherExpect);
  const ours = fingerprints(result, expect);
  const shared = [...ours.keys()].filter((id) => theirs.has(id));
  if (shared.length === 0) return `no record id is in both this case and "${other}", so no fingerprint was compared`;
  for (const id of shared) {
    const [mine, their] = [ours.get(id), theirs.get(id)];
    if (mine === null || their === null) return `record ${id} has no fingerprint to compare with "${other}"`;
    if (mine !== their) return `record ${id} has fingerprint ${String(mine)}, and ${String(their)} in "${other}"`;
  }
  return null;
}

/** Null when the case passes; else what differed. */
async function runCase(input: CaseInput): Promise<string | null> {
  try {
    const expect = await readExpect(input.caseDir);
    const result = await caseResult(input, expect);
    if (result.kind !== expect.kind) return `kind is ${result.kind}, expected ${expect.kind}`;
    if (result.kind !== "ok") return expect.sameFingerprintsAs === undefined ? null : "sameFingerprintsAs needs kind ok: a failure returns no records to compare";
    const ids = result.records.map((record) => record.id);
    if (expect.ids !== undefined && JSON.stringify(ids) !== JSON.stringify(expect.ids)) return `ids are ${JSON.stringify(ids)}, expected ${JSON.stringify(expect.ids)}`;
    return expect.sameFingerprintsAs === undefined ? null : await fingerprintProblem(input, { result, expect, other: expect.sameFingerprintsAs });
  } catch (e) {
    return errorMessage(e);
  }
}

async function caseDirs(fixturesDir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(fixturesDir, { withFileTypes: true });
    return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).toSorted();
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return [];
    throw e;
  }
}

export async function runSourceTest(boxRoot: string, { name, recipe: candidate }: { name: string; recipe?: string | undefined }): Promise<number> {
  let recipe: string;
  let params: Record<string, unknown>;
  try {
    const source = await loadSource(boxRoot, name);
    // `--recipe` tests a candidate (a repair) with the source's own params, before it replaces the live recipe.
    recipe = candidate ?? source.fields.recipe;
    params = source.fields.params ?? {};
  } catch (e) {
    if (!(e instanceof SourceNotFoundError)) throw e;
    console.error(`Error: ${e.message}`);
    return 1;
  }
  if (builtinRecipe(recipe) !== undefined) {
    console.log(`${name}: recipe "${recipe}" is built in; its fixtures are tested with the engine.`);
    return 0;
  }
  const found = await trickEntryPoint(boxRoot, recipe);
  if (found === null) {
    console.error(`Error: no recipe named "${recipe}": src/tricks/scripts/${recipe}/index.ts does not exist`);
    return 1;
  }
  const fixturesDir = path.join(path.dirname(found.entryPoint), "fixtures");
  const cases = await caseDirs(fixturesDir);
  if (cases.length === 0) {
    console.error(`Error: recipe "${recipe}" has no fixture cases. Add src/tricks/scripts/${recipe}/fixtures/<case>/responses.json and expect.json.`);
    return 1;
  }
  let failed = 0;
  for (const caseName of cases) {
    const problem = await runCase({ boxRoot, source: name, recipe, params, caseDir: path.join(fixturesDir, caseName) });
    if (problem !== null) failed += 1;
    console.log(problem === null ? `pass ${caseName}` : `FAIL ${caseName}: ${problem}`);
  }
  return failed === 0 ? 0 : 1;
}
