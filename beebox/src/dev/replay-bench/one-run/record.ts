/** Assembles one run's record: its turns, tokens, cost, diff and checks. */

import { homedir } from "node:os";
import { ENGINE_OWNED, git, uncommittedChanges } from "../box-state.js";
import { COMMON_CHECKS } from "../checks.js";
import type { BenchCase, CheckResult, Outcome, RunRecord, RunTurn } from "../types.js";
import type { SentTurn } from "./chat-job.js";
import { addUp, type ModelCall } from "./model-calls.js";
import { readTurn } from "./turn-events.js";

const DIFF_LIMIT = 24_000;

export type RunMeasures = Pick<RunRecord, "turns" | "tokens" | "costUsd" | "diff" | "checks">;

/** A record can be published, so it names no directory of this machine. */
function withoutLocalPaths<T>(value: T, boxRoot: string): T {
  const text = JSON.stringify(value).replaceAll(boxRoot, "/box").replaceAll(homedir(), "~");
  // eslint-disable-next-line no-restricted-syntax -- the same JSON value with two strings replaced inside its strings
  return JSON.parse(text) as T;
}

async function readableDiff(outcome: Outcome): Promise<string> {
  // Without this a new file nobody committed shows as a bare path, and the judges never see its text.
  await git(outcome.boxRoot, ["add", "--intent-to-add", "."]);
  const diff = await git(outcome.boxRoot, ["diff", "-M", outcome.baseCommit, "--", ".", ...ENGINE_OWNED.map((dir) => `:(exclude)${dir}`)]);
  const untracked = await uncommittedChanges(outcome);
  const whole = untracked.length === 0 ? diff : `${diff}\nNot committed:\n${untracked.join("\n")}\n`;
  return whole.length <= DIFF_LIMIT ? whole : `${whole.slice(0, DIFF_LIMIT)}\n[cut: ${String(whole.length - DIFF_LIMIT)} more characters]`;
}

export async function runChecks(checks: readonly BenchCase["checks"][number][], outcome: Outcome): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const { name, critical, run } of checks) results.push({ name, critical, ...(await run(outcome)) });
  return results;
}

export async function measureRun({ benchCase, outcome, sent, calls, callsAreTurns }: {
  benchCase: BenchCase;
  outcome: Omit<Outcome, "replies">;
  sent: SentTurn[];
  calls: ModelCall[];
  /** True when the engine reports a total per turn, so a count of calls is not known. */
  callsAreTurns: boolean;
}): Promise<RunMeasures> {
  const turns: RunTurn[] = sent.map((turn, index) => {
    const until = sent[index + 1]?.sentAt ?? Infinity;
    const own = calls.filter((call) => call.at >= turn.sentAt && call.at < until);
    return { message: turn.message, settledMs: turn.settledMs, modelCalls: callsAreTurns ? null : own.length, ...readTurn(turn.events) };
  });
  const whole = { ...outcome, replies: turns.map((turn) => turn.reply) };
  const measures = { turns, ...addUp(calls), diff: await readableDiff(whole), checks: await runChecks([...benchCase.checks, ...COMMON_CHECKS], whole) };
  return withoutLocalPaths(measures, outcome.boxRoot);
}
