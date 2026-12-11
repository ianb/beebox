/**
 * What the builder's procedure output says: whether the agent finished or
 * was cut off at its turn limit, the turns it used, and the engine files it
 * read beyond the guide (`node_modules/beebox/dist` or `src`).
 */

export type BuildOutcome = "finished" | "cut-off" | "failed";

export interface BuildSummary {
  outcome: BuildOutcome;
  /** The turn limit the step ran with, from the agent launch line. */
  maxTurns: number | null;
  turns: number | null;
  /** Engine paths named in the agent's tool calls, in first-seen order. Tool lines are cut short in the log, so a path can be partial. */
  engineReads: string[];
}

const ENGINE_PATH = /node_modules\/beebox\/(?:dist|src)(?:\/[^\s"&');<>`|…]*)?/g;

export function summarizeBuildLog(log: string): BuildSummary {
  const maxTurns = /\bmaxTurns=(\d+)/.exec(log);
  const done = /\[done in (\d+) turn\(s\)/.exec(log);
  const cutOff = log.includes("error_max_turns");
  const engineReads: string[] = [];
  for (const line of log.split("\n")) {
    if (!line.startsWith("→ ")) continue;
    for (const match of line.matchAll(ENGINE_PATH)) {
      if (!engineReads.includes(match[0])) engineReads.push(match[0]);
    }
  }
  let outcome: BuildOutcome = "failed";
  if (cutOff) outcome = "cut-off";
  else if (done !== null) outcome = "finished";
  return {
    outcome,
    maxTurns: maxTurns?.[1] === undefined ? null : Number(maxTurns[1]),
    turns: done?.[1] === undefined ? null : Number(done[1]),
    engineReads,
  };
}
