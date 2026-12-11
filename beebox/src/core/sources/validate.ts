/**
 * Box-wide checks on sources for `bbx validate`: each source card names a
 * recipe and a record schema that exist, a built-in recipe's params fit, an
 * active source has a schedule that runs it, and no schedule runs a source
 * that is missing or not active. Each message names the card and the command
 * that fixes it. See plan:web-data-sources (Track B).
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { readCardFrontmatter } from "../card-io.js";
import { BOX_DIRS } from "../../lib/paths/core.js";
import { errnoCode, errorMessage } from "../../shared/error-guards.js";
import { loadSource, type DeclaredSource } from "./declare.js";
import { sourceRunCommand } from "./lifecycle.js";
import { loadRecordSchema, RecordSchemaError } from "./record-schemas.js";
import { builtinRecipe } from "./recipes.js";
import { listSourceNames } from "./summary.js";
import { trickEntryPoint } from "./trick-path.js";

export interface SourceProblems {
  errors: string[];
  warnings: string[];
}

interface Schedule {
  rel: string;
  runs: string;
  enabled: boolean;
}

const SCHEDULE_SUFFIX = ".scheduled-script.card";

async function schedules(boxRoot: string): Promise<Schedule[]> {
  const dir = path.join(boxRoot, BOX_DIRS.schedules);
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return [];
    throw e;
  }
  const out: Schedule[] = [];
  for (const name of names.filter((n) => n.endsWith(SCHEDULE_SUFFIX)).toSorted()) {
    const fields = readCardFrontmatter(await fs.readFile(path.join(dir, name), "utf8"));
    const runs = fields?.["runs"];
    if (typeof runs === "string") out.push({ rel: `${BOX_DIRS.schedules}/${name}`, runs, enabled: fields?.["enabled"] !== false });
  }
  return out;
}

/** The source names a schedule's command runs: every `bbx source run <Name>` in it. */
function sourcesRun(runs: string): string[] {
  return [...runs.matchAll(/bbx source run ([\w-]+)/g)].flatMap((match) => (match[1] === undefined ? [] : [match[1]]));
}

async function checkDeclaration(boxRoot: string, source: DeclaredSource): Promise<string[]> {
  const { fields } = source;
  const where = source.paths.cardRel;
  const errors: string[] = [];
  const builtin = builtinRecipe(fields.recipe);
  if (builtin === undefined && (await trickEntryPoint(boxRoot, fields.recipe)) === null) {
    errors.push(`${where}: recipe "${fields.recipe}" is not a built-in and src/tricks/scripts/${fields.recipe}/index.ts does not exist; write the recipe or fix recipe:`);
  }
  if (builtin !== undefined) {
    const problem = builtin.checkParams(fields.params ?? {});
    if (problem !== null) errors.push(`${where}: params do not fit the ${fields.recipe} recipe (${problem})`);
  }
  if (fields.schema !== undefined) {
    try {
      await loadRecordSchema(boxRoot, fields.schema);
    } catch (e) {
      if (!(e instanceof RecordSchemaError)) throw e;
      errors.push(`${where}: ${e.message}`);
    }
  }
  return errors;
}

export async function checkSources(boxRoot: string): Promise<SourceProblems> {
  const problems: SourceProblems = { errors: [], warnings: [] };
  const all = await schedules(boxRoot);
  const active = new Set<string>();
  const known = new Set<string>();
  for (const name of await listSourceNames(boxRoot)) {
    let source: DeclaredSource;
    try {
      source = await loadSource(boxRoot, name);
    } catch (e) {
      // The card lint reports a card that does not load; say only that the source checks skipped it.
      problems.warnings.push(`_config/sources/${name}.source.card: not checked as a source (${errorMessage(e).split("\n")[0] ?? ""})`);
      continue;
    }
    known.add(name);
    problems.errors.push(...(await checkDeclaration(boxRoot, source)));
    if (source.status === "building") problems.warnings.push(`${source.paths.cardRel}: still marked building, so its failures alert no one and its watches send nothing; when it works run bbx source start ${name}`);
    if (source.status !== "active" && source.status !== "building") continue;
    active.add(name);
    const scheduled = all.some((schedule) => schedule.enabled && sourcesRun(schedule.runs).includes(name));
    if (!scheduled && source.fields["on-demand"] !== true) {
      problems.warnings.push(`${source.paths.cardRel}: active, and no enabled schedule runs "${sourceRunCommand(name)}"; add one, set on-demand: true, or stop it with bbx source stop ${name}`);
    }
  }
  for (const schedule of all.filter((s) => s.enabled)) {
    for (const name of sourcesRun(schedule.runs)) {
      if (!known.has(name)) problems.warnings.push(`${schedule.rel}: runs the source "${name}", which does not exist; remove the schedule or create the source`);
      else if (!active.has(name)) problems.warnings.push(`${schedule.rel}: runs the source "${name}", which is not active; disable the schedule or set operating: active on the source`);
    }
  }
  return problems;
}
