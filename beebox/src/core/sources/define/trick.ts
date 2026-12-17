/**
 * `defineSource` as a box trick calls it (`import { defineSource } from
 * "beebox/sources"`). The call runs the recipe: `bbx source run` starts the
 * trick with `BBX_SOURCE_INPUT` (a JSON request file) and reads the answer
 * from `BBX_SOURCE_RESULT`. Run by hand (`bbx trick <name> '<params json>'`)
 * it prints the result and stores nothing. See plan:web-data-sources
 * (Track C).
 */

import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { z } from "zod";
import { getBoxTimeISO } from "../../../lib/time.js";
import { errorMessage } from "../../../shared/error-guards.js";
import type { RecipeRequest } from "../recipe.js";
import { runDefinition, type SourceDefinition } from "./core.js";
import { NETWORK_RETRY, networkTransport } from "./fetch.js";
import { fixtureTransport } from "./fixtures.js";
import { boxRenderer, fixtureRenderer } from "./render.js";

export const SOURCE_ENV = { input: "BBX_SOURCE_INPUT", result: "BBX_SOURCE_RESULT" } as const;

/** The request file's shape: a `RecipeRequest`, plus the fixture case under `bbx source test`. */
const TrickInputSchema = z.object({
  boxRoot: z.string(),
  source: z.string(),
  recipe: z.string(),
  params: z.record(z.string(), z.unknown()),
  cursor: z.string().optional(),
  known: z.record(z.string(), z.string().nullable()),
  http: z.record(z.string(), z.object({ etag: z.string().optional(), lastModified: z.string().optional() })),
  filesDir: z.string(),
  now: z.string(),
  fixtureDir: z.string().optional(),
});
export type TrickInput = z.infer<typeof TrickInputSchema>;

async function byHandInput(argv: readonly string[]): Promise<TrickInput> {
  const params: unknown = argv[2] === undefined ? {} : JSON.parse(argv[2]);
  const boxRoot = process.env["BBX_BOX_ROOT"] ?? process.cwd();
  return TrickInputSchema.parse({
    boxRoot,
    source: "(by hand)",
    recipe: process.env["BBX_TRICK_NAME"] ?? "(trick)",
    params,
    known: {},
    http: {},
    filesDir: await fs.mkdtemp(path.join(os.tmpdir(), "bbx-source-files-")),
    now: getBoxTimeISO(boxRoot),
  });
}

async function main<P>(definition: SourceDefinition<P>): Promise<void> {
  const inputFile = process.env[SOURCE_ENV.input];
  const resultFile = process.env[SOURCE_ENV.result];
  const input = inputFile === undefined ? await byHandInput(process.argv) : TrickInputSchema.parse(JSON.parse(await fs.readFile(inputFile, "utf8")));
  const { fixtureDir, cursor, ...rest } = input;
  const request: RecipeRequest = { ...rest, ...(cursor === undefined ? {} : { cursor }) };
  const transport = fixtureDir === undefined ? networkTransport : await fixtureTransport(fixtureDir);
  const renderer = fixtureDir === undefined ? boxRenderer : fixtureRenderer(transport);
  const run = await runDefinition(definition, { request, transport, renderer, ...(fixtureDir === undefined ? { retry: NETWORK_RETRY } : {}) });
  if (resultFile === undefined) console.log(JSON.stringify(run.result, null, 2));
  else await fs.writeFile(resultFile, JSON.stringify(run));
}

/** Define a source recipe and run it for the request this process was started with. */
export function defineSource<P>(definition: SourceDefinition<P>): void {
  main(definition).catch((e: unknown) => {
    console.error(`Source recipe failed: ${errorMessage(e)}`);
    process.exitCode = 1;
  });
}
