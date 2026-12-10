/**
 * bbx source run <Name>: one run of a source.
 *
 * Exit codes separate the schedule's health from the site's. 0: the run
 * completed and its result was recorded, whether `ok` or a failure kind (a
 * logged-out site is the source's state, not a failing schedule). 75, with
 * the `no-change` defer marker: an `ok` run that added nothing to the change
 * log. 1: the run's own machinery failed. See plan:web-data-sources (Track C).
 */

import { CHECK_SKIP_CODE } from "../../../core/procedure/shell.js";
import { MEMORY_ENV, writeDeferMarker } from "../../../core/schedule/memory.js";
import type { LaunchRecipe } from "../../../core/sources/recipe.js";
import { failureDetail, isFailure } from "../../../core/sources/result.js";
import { isWaiting, runSource, SourceRunError, type RunSourceOutcome, type RunWaiting } from "../../../core/sources/run/core.js";
import { boxNoticeSender } from "../../../core/sources/respond/send.js";
import type { SendNotice } from "../../../core/sources/respond/deliver.js";
import { SourceNotFoundError } from "../../../core/sources/declare.js";
import { RecordSchemaError } from "../../../core/sources/record-schemas.js";
import { RecipeParamsError } from "../../../core/sources/define/core.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { getBoxTimeISO } from "../../../lib/time.js";
import { routedSender } from "../../lib/notify-route.js";
import { RecipeLaunchError } from "./recipe-launch.js";

export interface SourceRunOptions {
  dryRun?: boolean | undefined;
  recipe?: string | undefined;
  rebaseline?: boolean | undefined;
}

function summaryLine({ source, result, runEntry, changes }: RunSourceOutcome): string {
  if (isFailure(result)) return `${source.name}: ${result.kind} (${failureDetail(result)})`;
  if (runEntry.unchanged === true) return `${source.name}: ok, unchanged`;
  const counts = runEntry.counts ?? { returned: 0, added: 0, changed: 0, gone: 0, ended: 0, reappeared: 0 };
  const parts = [`${counts.returned} read`, `${counts.added} added`, `${counts.changed} changed`, `${counts.gone + counts.ended} left`];
  const baseline = runEntry.baseline === true ? " (baseline)" : "";
  const warnings = (runEntry.warnings ?? []).map((w) => `\n  warning ${w.code}: ${w.message}`).join("");
  return `${source.name}: ok${baseline}, ${parts.join(", ")}, ${changes.length} change line(s)${warnings}`;
}

/**
 * What a dry run read, for comparing a candidate recipe with the live one:
 * each target's outcome, and the stored records the last read returned that
 * this read did not. A `recent` source never prints `gone`, so the missing
 * list is the only sign that a candidate reads less.
 */
function dryRunEvidence({ result, state, runEntry }: RunSourceOutcome): string[] {
  if (isFailure(result) || result.unchanged === true) return [];
  const lines: string[] = [];
  if (result.coverage !== "complete") {
    const outcomes = Object.entries(result.coverage.targets).map(([target, outcome]) => `${target}=${outcome === "ok" ? "ok" : outcome.kind}`);
    lines.push(`targets: ${outcomes.join(", ")}`);
  }
  // Records that were current before this read: still active, or marked gone by this read itself.
  const earlier = state.records.filter((r) => (r.gone === undefined || r.gone.at === runEntry.at) && r.lastSeen < runEntry.at);
  const lastRead = earlier.map((r) => r.lastSeen).toSorted().at(-1);
  const missing = earlier.filter((r) => r.lastSeen === lastRead).map((r) => r.id);
  lines.push(`missing from this read (the last read returned them): ${missing.length === 0 ? "none" : JSON.stringify(missing)}`);
  return lines;
}

export interface SourceRunInput {
  name: string;
  options: SourceRunOptions;
  env: NodeJS.ProcessEnv;
  launch: LaunchRecipe;
  /** The notice sender; the box's notifications unless a test replaces it. */
  send?: SendNotice;
}

export async function runSourceRun(boxRoot: string, { name, options, env, launch, send }: SourceRunInput): Promise<number> {
  if (options.recipe !== undefined && options.dryRun !== true) {
    console.error("Error: --recipe runs a candidate recipe and stores nothing; give it with --dry-run");
    return 2;
  }
  let outcome: RunSourceOutcome | RunWaiting;
  try {
    outcome = await runSource(boxRoot, {
      name,
      launch,
      send: send ?? boxNoticeSender(name, routedSender(boxRoot)),
      now: getBoxTimeISO(boxRoot),
      ...(options.dryRun === true ? { dryRun: true } : {}),
      ...(options.recipe === undefined ? {} : { recipe: options.recipe }),
      ...(options.rebaseline === true ? { rebaseline: true } : {}),
    });
  } catch (e) {
    if ([SourceRunError, SourceNotFoundError, RecordSchemaError, RecipeLaunchError, RecipeParamsError].some((known) => e instanceof known)) {
      console.error(`Error: ${errorMessage(e)}`);
      return 1;
    }
    throw e;
  }
  if (isWaiting(outcome)) {
    console.log(`${name}: not run, ${outcome.waiting}`);
    return 0;
  }
  console.log(summaryLine(outcome));
  if (options.dryRun === true) {
    for (const line of dryRunEvidence(outcome)) console.log(line);
    for (const change of outcome.changes) console.log(JSON.stringify(change));
    return 0;
  }
  if (!isFailure(outcome.result) && outcome.changes.length === 0) {
    const deferFile = env[MEMORY_ENV.deferFile];
    if (deferFile !== undefined && deferFile !== "") await writeDeferMarker(deferFile, "no-change");
    return CHECK_SKIP_CODE;
  }
  return 0;
}
