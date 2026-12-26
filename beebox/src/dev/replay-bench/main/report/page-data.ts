/** What the cost and speed page reads. The page is committed, so only made-up cases may enter it. */

import { homedir } from "node:os";
import { basename } from "node:path";
import type { RunRecord } from "../../types.js";
import { compareWithBaseline, ENOUGH_RUNS, spread, summarize, type Comparison, type Spread, type Summary } from "./summary.js";

export type PageRun = Pick<
  RunRecord,
  "runId" | "caseId" | "caseTitle" | "jobType" | "armId" | "model" | "timed" | "silenceExpected" | "history" | "turns" | "costUsd" | "diff" | "checks" | "error"
>;

export interface PageData {
  measuredFrom: string;
  measuredTo: string;
  /** Over the runs whose times count; null when there are none. */
  load: Spread | null;
  enoughRuns: number;
  baselineId: string;
  comparisons: Comparison[];
  summaries: Summary[];
  runs: PageRun[];
}

class RecordedRunOnPageError extends Error {
  constructor(runIds: string[]) {
    super(`Refusing to write the page: ${runIds.length} of these runs replay a real box (first: ${runIds[0] ?? "?"}). Nothing was written.`);
    this.name = "RecordedRunOnPageError";
  }
}

function pageRun(run: RunRecord): PageRun {
  const { runId, caseId, caseTitle, jobType, armId, model, timed, silenceExpected, history, turns, costUsd, diff, checks, error } = run;
  return { runId, caseId, caseTitle, jobType, armId, model, timed, silenceExpected, history, turns, costUsd, diff, checks, error };
}

/** Throws when any run is not synthetic; it never leaves one out and goes on. */
export function buildPageData(runs: RunRecord[], baselineId: string): PageData {
  const refused = runs.filter((run) => run.origin !== "synthetic");
  if (refused.length > 0) throw new RecordedRunOnPageError(refused.map((run) => run.runId));
  const starts = runs.map((run) => new Date(run.startedAt).toISOString()).toSorted();
  return {
    measuredFrom: starts[0] ?? "",
    measuredTo: starts.at(-1) ?? "",
    load: spread(runs.filter((run) => run.timed).map((run) => run.loadAverage)),
    enoughRuns: ENOUGH_RUNS,
    baselineId,
    comparisons: compareWithBaseline(runs, baselineId),
    summaries: summarize(runs),
    runs: runs.map(pageRun),
  };
}

/**
 * The file's text, with this machine's home directory cut from any path a run
 * printed. A long error keeps only its end, so a path can start in the middle.
 */
export function pageJson(data: PageData): string {
  const text = JSON.stringify(data, null, 1).replaceAll(homedir(), "~").replaceAll(`/${basename(homedir())}/`, "/…/");
  return `${text}\n`;
}
