/** Hand-made run records for the report tests. */

import type { RunRecord, RunTurn } from "../../../../src/dev/replay-bench/types.js";

export function turn(over: Partial<RunTurn>): RunTurn {
  return { message: "What is on the list?", reply: "Milk.", modelCalls: 1, tools: [], firstVisibleMs: 1000, answerMs: 2000, settledMs: 3000, ...over };
}

let made = 0;

export function run(over: Partial<RunRecord>): RunRecord {
  made += 1;
  return {
    runId: `run-${made}`,
    startedAt: "2026-12-25T10:00:00.000Z",
    caseId: "list",
    caseTitle: "Read a list",
    jobType: "chat-lookup",
    origin: "synthetic",
    armId: "opus",
    engine: "claude",
    model: "claude-opus-5-6",
    timed: true,
    silenceExpected: false,
    history: [],
    loadAverage: 3,
    turns: [turn({})],
    tokens: { input: 1, output: 1, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0 },
    costUsd: 0.25,
    diff: "",
    checks: [{ name: "names milk", pass: true, critical: false, detail: "found" }],
    error: null,
    ...over,
  };
}
