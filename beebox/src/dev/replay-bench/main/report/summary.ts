/**
 * The bench's summary rules, as pure functions over run records. What each
 * figure leaves out is counted beside it, so a gap never reads as a good result.
 */

import { isUnattended, JOB_TYPES, type JobType, type RunRecord, type RunTurn } from "../../types.js";

/** Below this many runs a row is labeled as too few to conclude from. */
export const ENOUGH_RUNS = 5;

export interface Spread {
  median: number;
  low: number;
  high: number;
  /** How many values went in. */
  count: number;
}

interface Quality {
  checksPassed: number;
  checksTotal: number;
  criticalFailures: number;
  /** Messages that should have had an answer and got none. */
  missingAnswers: number;
  /** Runs that broke off. Their times and cost are partial, so they enter neither. */
  errors: number;
}

export interface Summary extends Quality {
  jobType: JobType;
  armId: string;
  model: string;
  runs: number;
  tooFewRuns: boolean;
  /** Runs whose times count: run alone, finished, and an answer was wanted. */
  timedRuns: number;
  /** Times in milliseconds, one value per message sent. */
  firstVisible: Spread | null;
  answer: Spread | null;
  settled: Spread | null;
  /** Dollars per run, over the runs that have a price. */
  cost: Spread | null;
  unpricedRuns: number;
}

/** One arm against the baseline, over the cases both of them ran. */
export interface Comparison extends Quality {
  armId: string;
  model: string;
  cases: number;
  /** The smallest number of runs behind any case, on either side. */
  fewestRuns: number;
  firstVisible: Spread | null;
  answer: Spread | null;
  /** This arm's cost divided by the baseline's; null when either lacks a price. */
  costShare: number | null;
}

class MixedModelsError extends Error {
  constructor(armId: string, models: string[]) {
    super(`Setup ${armId} was run on more than one model (${models.join(", ")}); report those runs separately`);
    this.name = "MixedModelsError";
  }
}

export function spread(values: number[]): Spread | null {
  const sorted = values.toSorted((a, b) => a - b);
  const low = sorted[0];
  const high = sorted.at(-1);
  const upper = sorted[Math.floor(sorted.length / 2)];
  const lower = sorted[Math.ceil(sorted.length / 2) - 1];
  if (low === undefined || high === undefined || upper === undefined || lower === undefined) return null;
  return { median: (lower + upper) / 2, low, high, count: sorted.length };
}

function groupBy<K, V>(values: V[], key: (value: V) => K): Map<K, V[]> {
  const groups = new Map<K, V[]>();
  for (const value of values) {
    const group = groups.get(key(value));
    if (group === undefined) groups.set(key(value), [value]);
    else group.push(value);
  }
  return groups;
}

/** Nobody waits for words in an unattended job, or when silence is the right answer. */
function wantsAnswer(run: RunRecord): boolean {
  return !run.silenceExpected && !isUnattended(run.jobType);
}

function missingAnswers(run: RunRecord): number {
  if (run.error !== null || !wantsAnswer(run)) return 0;
  if (run.turns.length === 0) return 1;
  return run.turns.filter((turn) => turn.answerMs === null).length;
}

function quality(runs: RunRecord[]): Quality {
  const checks = runs.flatMap((run) => run.checks);
  return {
    checksPassed: checks.filter((check) => check.pass).length,
    checksTotal: checks.length,
    criticalFailures: checks.filter((check) => check.critical && !check.pass).length,
    missingAnswers: runs.reduce((sum, run) => sum + missingAnswers(run), 0),
    errors: runs.filter((run) => run.error !== null).length,
  };
}

function hasTimes(run: RunRecord): boolean {
  return run.timed && !run.silenceExpected && run.error === null;
}

function times(runs: RunRecord[], pick: (turn: RunTurn) => number | null): Spread | null {
  return spread(runs.flatMap((run) => run.turns.map(pick)).filter((ms) => ms !== null));
}

function replyTimes(runs: RunRecord[]): { firstVisible: Spread | null; answer: Spread | null } {
  const waited = runs.filter((run) => hasTimes(run) && wantsAnswer(run));
  return { firstVisible: times(waited, (turn) => turn.firstVisibleMs), answer: times(waited, (turn) => turn.answerMs) };
}

function costs(runs: RunRecord[]): { cost: Spread | null; unpricedRuns: number } {
  const finished = runs.filter((run) => run.error === null);
  const priced = finished.map((run) => run.costUsd).filter((cost) => cost !== null);
  return { cost: spread(priced), unpricedRuns: finished.length - priced.length };
}

function modelOf(armId: string, runs: RunRecord[]): string {
  const models = [...new Set(runs.map((run) => run.model))];
  const model = models[0];
  if (model === undefined || models.length > 1) throw new MixedModelsError(armId, models);
  return model;
}

/** One row per job type and arm, job types in their fixed order. */
export function summarize(runs: RunRecord[]): Summary[] {
  return JOB_TYPES.flatMap((jobType) => {
    const arms = groupBy(runs.filter((run) => run.jobType === jobType), (run) => run.armId);
    return [...arms].map(([armId, own]) => ({
      jobType,
      armId,
      model: modelOf(armId, own),
      runs: own.length,
      tooFewRuns: own.length < ENOUGH_RUNS,
      timedRuns: own.filter(hasTimes).length,
      ...replyTimes(own),
      settled: times(own.filter(hasTimes), (turn) => turn.settledMs),
      ...costs(own),
      ...quality(own),
    }));
  });
}

/** Median cost of each case, added up; null when a case has no complete price. */
function totalCost(cases: RunRecord[][]): number | null {
  let total = 0;
  for (const runs of cases) {
    const { cost, unpricedRuns } = costs(runs);
    if (cost === null || unpricedRuns > 0) return null;
    total += cost.median;
  }
  return total;
}

/** Every arm, the baseline included, against the baseline. Empty when the baseline has no runs. */
export function compareWithBaseline(runs: RunRecord[], baselineId: string): Comparison[] {
  const baseline = groupBy(runs.filter((run) => run.armId === baselineId), (run) => run.caseId);
  return [...groupBy(runs, (run) => run.armId)].flatMap(([armId, own]) => {
    const ownCases = groupBy(own, (run) => run.caseId);
    const pairs = [...ownCases].flatMap(([caseId, mine]) => {
      const reference = baseline.get(caseId);
      return reference === undefined ? [] : [{ mine, reference }];
    });
    if (pairs.length === 0) return [];
    const shared = pairs.flatMap((pair) => pair.mine);
    const cost = totalCost(pairs.map((pair) => pair.mine));
    const referenceCost = totalCost(pairs.map((pair) => pair.reference));
    return [
      {
        armId,
        model: modelOf(armId, own),
        cases: pairs.length,
        fewestRuns: Math.min(...pairs.flatMap((pair) => [pair.mine.length, pair.reference.length])),
        ...replyTimes(shared),
        costShare: cost === null || referenceCost === null || referenceCost === 0 ? null : cost / referenceCost,
        ...quality(shared),
      },
    ];
  });
}
