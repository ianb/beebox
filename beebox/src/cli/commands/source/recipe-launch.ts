/**
 * Running a trick as a source recipe. The trick gets a request file
 * (`BBX_SOURCE_INPUT`) and writes its answer to `BBX_SOURCE_RESULT`; its
 * changes to the box are never committed by the run. See
 * plan:web-data-sources (Track C).
 */

import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { z } from "zod";
import { SOURCE_ENV, type TrickInput } from "../../../core/sources/define/trick.js";
import { makeLauncher } from "../../../core/sources/launch.js";
import type { LaunchRecipe, RecipeRequest, RecipeRun } from "../../../core/sources/recipe.js";
import { boxCodePaths, getBoxShape } from "../../../lib/box-shape.js";
import { errnoCode } from "../../../shared/error-guards.js";
import { runTrick } from "../../lib/trick-launch.js";

type RecipeProblem = { kind: "unknown" } | { kind: "exited"; code: number } | { kind: "no-result" };

function problemText(recipe: string, problem: RecipeProblem): string {
  switch (problem.kind) {
    case "unknown":
      return `no recipe named "${recipe}": not a built-in, and src/tricks/scripts/${recipe}/index.ts does not exist`;
    case "exited":
      return `recipe "${recipe}" exited with status ${problem.code}; its output is above`;
    case "no-result":
      return `recipe "${recipe}" wrote no result; a source recipe calls defineSource from "beebox/sources"`;
  }
}

/** The recipe could not be run or did not answer. Exit 1; no site is blamed. */
export class RecipeLaunchError extends Error {
  constructor(recipe: string, problem: RecipeProblem) {
    super(problemText(recipe, problem));
    this.name = "RecipeLaunchError";
  }
}

const RecipeRunSchema = z.object({
  defaults: z.object({ schema: z.string().optional(), returns: z.enum(["recent", "full-set"]).optional(), uses: z.array(z.string()).optional() }),
  result: z.unknown(),
  http: z.record(z.string(), z.object({ etag: z.string().optional(), lastModified: z.string().optional() })).optional(),
});

export async function trickEntryPoint(boxRoot: string, recipe: string): Promise<{ tricksDir: string; entryPoint: string } | null> {
  const tricksDir = boxCodePaths(await getBoxShape(boxRoot)).tricksDir;
  const entryPoint = path.join(tricksDir, "scripts", recipe, "index.ts");
  try {
    await fs.access(entryPoint);
    return { tricksDir, entryPoint };
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return null;
    throw e;
  }
}

/** Run the trick for one request. `fixtureDir` answers its fetches from recorded responses. */
export async function launchTrick(request: RecipeRequest, fixtureDir?: string): Promise<RecipeRun> {
  const found = await trickEntryPoint(request.boxRoot, request.recipe);
  if (found === null) throw new RecipeLaunchError(request.recipe, { kind: "unknown" });
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "bbx-source-run-"));
  try {
    const inputFile = path.join(dir, "input.json");
    const resultFile = path.join(dir, "result.json");
    const input: TrickInput = { ...request, ...(fixtureDir === undefined ? {} : { fixtureDir }) };
    await fs.writeFile(inputFile, JSON.stringify(input));
    const code = await runTrick({
      boxRoot: request.boxRoot,
      tricksDir: found.tricksDir,
      name: request.recipe,
      entryPoint: found.entryPoint,
      args: [],
      extraEnv: { [SOURCE_ENV.input]: inputFile, [SOURCE_ENV.result]: resultFile },
    });
    if (code !== 0) throw new RecipeLaunchError(request.recipe, { kind: "exited", code });
    let text: string;
    try {
      text = await fs.readFile(resultFile, "utf8");
    } catch (e) {
      if (errnoCode(e) === "ENOENT") throw new RecipeLaunchError(request.recipe, { kind: "no-result" });
      throw e;
    }
    const run = RecipeRunSchema.parse(JSON.parse(text));
    return { defaults: definedOnly(run.defaults), result: run.result, ...(run.http === undefined ? {} : { http: run.http }) };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

function definedOnly(defaults: z.infer<typeof RecipeRunSchema>["defaults"]): RecipeRun["defaults"] {
  return {
    ...(defaults.schema === undefined ? {} : { schema: defaults.schema }),
    ...(defaults.returns === undefined ? {} : { returns: defaults.returns }),
    ...(defaults.uses === undefined ? {} : { uses: defaults.uses }),
  };
}

/** The launcher `bbx source run` uses: built-ins in process, tricks as subprocesses. */
export const launchRecipe: LaunchRecipe = makeLauncher({ launchTrick: (request) => launchTrick(request) });
