/**
 * bbx source test <Name>: run the recipe against its recorded responses.
 *
 * A trick recipe keeps fixture cases in `fixtures/<case>/` beside its
 * `index.ts`: `responses.json` maps each URL the recipe fetches to a recorded
 * response, and `expect.json` gives the result kind and record ids the recipe
 * must produce. Nothing is stored and the site is never reached: a URL the
 * case does not list fails the fetch. See plan:web-data-sources (Track C).
 */

import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { loadSource, SourceNotFoundError } from "../../../core/sources/declare.js";
import { ExpectSchema, type FixtureExpect } from "../../../core/sources/define/fixtures.js";
import { builtinRecipe } from "../../../core/sources/recipes.js";
import { RunResultSchema } from "../../../core/sources/result.js";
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

/** Null when the case passes; else what differed. */
async function runCase({ boxRoot, source, recipe, params, caseDir }: CaseInput): Promise<string | null> {
  let expect: FixtureExpect;
  try {
    expect = ExpectSchema.parse(JSON.parse(await fs.readFile(path.join(caseDir, "expect.json"), "utf8")));
  } catch (e) {
    return `expect.json is missing or invalid: ${errorMessage(e)}`;
  }
  const filesDir = await fs.mkdtemp(path.join(os.tmpdir(), "bbx-source-test-"));
  try {
    const request = { boxRoot, source, recipe, params, known: expect.known ?? {}, http: {}, filesDir, ...(expect.cursor === undefined ? {} : { cursor: expect.cursor }) };
    const run = await launchTrick(request, caseDir);
    const result = RunResultSchema.safeParse(run.result);
    if (!result.success) return `the result is invalid: ${result.error.message}`;
    if (result.data.kind !== expect.kind) return `kind is ${result.data.kind}, expected ${expect.kind}`;
    if (result.data.kind !== "ok" || expect.ids === undefined) return null;
    const ids = result.data.records.map((record) => record.id);
    return JSON.stringify(ids) === JSON.stringify(expect.ids) ? null : `ids are ${JSON.stringify(ids)}, expected ${JSON.stringify(expect.ids)}`;
  } catch (e) {
    return errorMessage(e);
  } finally {
    await fs.rm(filesDir, { recursive: true, force: true });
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
