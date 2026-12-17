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
import { failureDetail, isFailure, type AcceptDrop } from "../../../core/sources/result.js";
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
  /** A target's name, or true for a source without targets. */
  acceptDrop?: string | true | undefined;
  remaining?: string | undefined;
}

function summaryLine({ source, result, runEntry, changes }: RunSourceOutcome): string {
  if (isFailure(result)) return `${source.name}: ${result.kind} (${failureDetail(result)})`;
  if (runEntry.unchanged === true) return `${source.name}: ok, unchanged`;
  const counts = runEntry.counts ?? { returned: 0, added: 0, changed: 0, gone: 0, ended: 0, reappeared: 0 };
  const parts = [`${counts.returned} read`, `${counts.added} added`, `${counts.changed} changed`, `${counts.gone + counts.ended} left`, ...(counts.missing === undefined ? [] : [`${counts.missing} missing`])];
  const baseline = runEntry.baseline === true ? " (baseline)" : "";
  const warnings = (runEntry.warnings ?? []).map((w) => `\n  warning ${w.code}: ${w.message}`).join("");
  return `${source.name}: ok${baseline}, ${parts.join(", ")}, ${changes.length} change line(s)${warnings}`;
}

const listed = (items: readonly unknown[]): string => (items.length === 0 ? "none" : JSON.stringify(items));

/**
 * What a dry run read, for comparing a candidate recipe with the live one:
 * each target's outcome, the current records it did not return, and the
 * records that cannot be used. All as the recipe returned them, before the
 * rules that hold back a large drop or a bad record: those would make a
 * candidate that reads less look clean.
 */
function dryRunEvidence({ result, evidence }: RunSourceOutcome): string[] {
  if (evidence === undefined) return [];
  const lines: string[] = [];
  if (isFailure(result)) lines.push(`not accepted: ${failureDetail(result)}`);
  else if (result.coverage === "complete") lines.push("targets: complete (the read has no separate targets)");
  else {
    const outcomes = Object.entries(result.coverage.targets).map(([target, outcome]) => `${target}=${outcome === "ok" ? "ok" : `${outcome.kind} (${failureDetail(outcome)})`}`);
    lines.push(`targets: ${outcomes.join(", ")}`);
  }
  lines.push(`missing from this read (the store holds them as current): ${listed(evidence.absent)}`);
  lines.push(`records that cannot be used: ${listed(evidence.bad)}`);
  return lines;
}

/** The drop to accept, `undefined` for none, or a usage message. */
function acceptDropOf({ acceptDrop, remaining }: SourceRunOptions): AcceptDrop | string | undefined {
  if (acceptDrop === undefined) return remaining === undefined ? undefined : "--remaining goes with --accept-drop";
  if (remaining === undefined || !/^\d+$/.test(remaining)) return "--accept-drop needs --remaining <n>: how many records the site shows now, as you counted them there";
  return { remaining: Number(remaining), ...(acceptDrop === true ? {} : { target: acceptDrop }) };
}

/** What became of the drop, and whether it was settled. */
function acceptedLine({ accepted, result }: RunSourceOutcome, { target }: AcceptDrop): { line: string; settled: boolean } {
  if (accepted === undefined) {
    const outcome = isFailure(result) || result.coverage === "complete" || target === undefined ? result : result.coverage.targets[target];
    const why = outcome === undefined || outcome === "ok" || outcome.kind === "ok" ? "the site was not read" : `${outcome.kind} (${failureDetail(outcome)})`;
    return { line: `nothing was accepted: ${why}`, settled: false };
  }
  if (accepted === 0) return { line: "nothing to accept: this read no longer shows the drop", settled: true };
  return { line: `accepted: ${String(accepted)} record(s) are gone`, settled: true };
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
  const acceptDrop = acceptDropOf(options);
  if (typeof acceptDrop === "string") {
    console.error(`Error: ${acceptDrop}`);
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
      ...(acceptDrop === undefined ? {} : { acceptDrop }),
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
  if (acceptDrop !== undefined) {
    const { line, settled } = acceptedLine(outcome, acceptDrop);
    console.log(line);
    return settled ? 0 : 1;
  }
  if (!isFailure(outcome.result) && outcome.changes.length === 0) {
    const deferFile = env[MEMORY_ENV.deferFile];
    if (deferFile !== undefined && deferFile !== "") await writeDeferMarker(deferFile, "no-change");
    return CHECK_SKIP_CODE;
  }
  return 0;
}
