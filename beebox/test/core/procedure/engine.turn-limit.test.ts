// # Procedure Engine: agent turn limits
//
// An agent entry's turn limit is `max-turns`. Two ways it used to go wrong
// without a word: a misspelled key (`maxTurns`) was dropped, so the run used
// the default of 20; and an agent stopped at its limit left the step
// "completed" with nothing saying the work was cut short.
//
// A cut-off still does not fail the step by itself. The procedure guide's
// checklist pattern depends on that: an agent that runs out of turns leaves
// unchecked items, and a `validate` check is what blocks completion. The
// cut-off is logged and recorded on the run card as `run.cut-off-at-turns`.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, isoDate } from "@ianbicking/tap-check/check";
import type { AgentFactory } from "../../../src/core/procedure/engine-types.js";
import { startProcedure } from "../../../src/core/procedure/engine/core.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";
import { createFakeAgent, type FakeAgent } from "../fake-agent.js";
import { parseProcedureRun } from "../../../src/schemas/procedure-run.js";
import { errorMessage } from "../../../src/shared/error-guards.js";

const sessionId = any(String).startsWith("fake-");
const gitRef = any(String).matches(/^[\da-f]{40}$/);

const card = (agentEntry: string) => `---
name: long-task
steps:
  - id: work
    run:
      agents:
${agentEntry}
---
`;

// ## A misspelled key stops the run before any agent starts
//
// The engine names the key and the one it meant, so the run does not quietly
// fall back to 20 turns.
void test("A misspelled key stops the run before any agent starts", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await box.write("_config/procedures/long-task.procedure.card", card(`        - prompt: Do the long task.
          maxTurns: 100`));
  box.commitAll("Add procedure");

  let agentRuns = 0;
  const createAgent: AgentFactory = (opts) => createFakeAgent({
    name: opts.name,
    act: async () => {
      agentRuns++;
      return { success: true };
    },
  });
  const ctx = { boxRoot: box.root, writeLine: () => {}, write: () => {} };
  let message = "no error";
  try {
    await startProcedure({ ctx, procedureNameOrPath: "long-task", options: { createAgent } });
  } catch (e) {
    message = errorMessage(e);
  }
  t.check({ message, agentRuns }, {
    message: any(String).includes("steps.0.run.agents.0: unknown key `maxTurns` in agent entry (did you mean `max-turns`?)"),
    agentRuns: 0,
  });
});

// ## An agent stopped at its turn limit is logged and recorded
//
// The Claude harness reports the cut-off as the SDK subtype `error_max_turns`.
// The step completes, the log and the run card say the agent was cut off at
// the entry's `max-turns`, and the log says how to raise it.
void test("An agent stopped at its turn limit is logged and recorded", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await box.write("_config/procedures/long-task.procedure.card", card(`        - prompt: Do the long task.
          max-turns: 7`));
  box.commitAll("Add procedure");

  const agents: FakeAgent[] = [];
  const createAgent: AgentFactory = (opts) => {
    const agent = createFakeAgent({
      name: opts.name,
      act: async () => ({ success: false, error: "error_max_turns" }),
    });
    agents.push(agent);
    return agent;
  };
  const lines: string[] = [];
  const ctx = { boxRoot: box.root, writeLine: (line: string) => lines.push(line), write: () => {} };
  const result = await startProcedure({ ctx, procedureNameOrPath: "long-task", options: { createAgent } });

  const runs = await box.list("_bookkeeping/procedure/runs");
  const runDir = runs.split("\n").find((f) => f.includes("long-task_"));
  const run = parseProcedureRun(await box.read(`${String(runDir)}/run.procedure-run.card`));
  t.check({
    result,
    maxTurns: agents[0]?.invocations[0]?.options.maxTurns,
    log: lines.filter((l) => l.includes("cut off")),
    outcome: run?.outcome,
    step: run?.steps[0],
  }, {
    result: { ok: true, value: { status: "completed", procedure: "long-task", inconclusive: [] } },
    maxTurns: 7,
    log: [
      "⚠ Agent cut off at 7 turns before it finished; its work may be partial. Raise `max-turns` on the agent entry to allow more turns.",
      "✓ Step completed: work (agent cut off at 7 turns)",
    ],
    outcome: "completed",
    step: {
      id: "work",
      status: "completed",
      "started-at": isoDate(),
      "completed-at": isoDate(),
      run: { "session-id": sessionId, "git-ref": gitRef, "cut-off-at-turns": 7 },
    },
  });
});

// ## Other agent errors are not called a cut-off
//
// An agent that ends with a different error after doing some work keeps the
// existing behavior: the error is logged and nothing records a cut-off.
void test("Other agent errors are not called a cut-off", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await box.write("_config/procedures/long-task.procedure.card", card("        - prompt: Do the long task."));
  box.commitAll("Add procedure");

  const createAgent: AgentFactory = (opts) => createFakeAgent({
    name: opts.name,
    act: async () => ({ success: false, error: "error_during_execution" }),
  });
  const lines: string[] = [];
  const ctx = { boxRoot: box.root, writeLine: (line: string) => lines.push(line), write: () => {} };
  await startProcedure({ ctx, procedureNameOrPath: "long-task", options: { createAgent } });

  const runs = await box.list("_bookkeeping/procedure/runs");
  const runDir = runs.split("\n").find((f) => f.includes("long-task_"));
  const run = parseProcedureRun(await box.read(`${String(runDir)}/run.procedure-run.card`));
  t.check({
    log: lines.filter((l) => l.startsWith("✗") || l.startsWith("✓") || l.startsWith("⚠")),
    run: run?.steps[0]?.run,
  }, {
    log: ["✗ Agent failed: error_during_execution", "✓ Step completed: work", "✓ Procedure completed: long-task"],
    run: { "session-id": sessionId, "git-ref": gitRef },
  });
});
