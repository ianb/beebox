// # Procedure cards: unknown keys
//
// A step, each phase and an agent entry take only the keys they know
// (`src/schemas/procedure.ts`). Any other key is a validation error, so a
// misspelling cannot be dropped and leave the run on the default. A key that
// differs from a known one only by case, hyphens, or underscores names the
// key it meant.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { ProcedureSchema } from "../../src/schemas/procedure.js";

const issues = (agent: Record<string, unknown>) => stepIssues({ run: { agents: [agent] } });

const stepIssues = (step: Record<string, unknown>) => {
  const parsed = ProcedureSchema.frontmatterSchema.safeParse({ type: "procedure", name: "p", steps: [{ id: "work", ...step }] });
  return parsed.success ? "valid" : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n");
};

void test("An agent entry with the known keys is valid", async (t) => {
  t.check(issues({ prompt: "Do it.", model: "efficient", "max-turns": 40 }), "valid");
});

void test("A near miss names the key it meant", async (t) => {
  t.check(issues({ prompt: "Do it.", maxTurns: 100 }), "steps.0.run.agents.0: unknown key `maxTurns` in agent entry (did you mean `max-turns`?)");
  t.check(issues({ prompt: "Do it.", max_turns: 100, Model: "strong" }), "steps.0.run.agents.0: unknown key `max_turns` in agent entry (did you mean `max-turns`?); unknown key `Model` in agent entry (did you mean `model`?)");
});

void test("Another unknown key lists the keys an entry takes", async (t) => {
  t.check(issues({ prompt: "Do it.", timeout: 60 }), "steps.0.run.agents.0: unknown key `timeout` in agent entry; allowed: prompt, model, max-turns");
});

// These were dropped too: a `validate` with `Severity: abort` ran as the default
// `warn`, so a check meant to stop the run did not.
void test("A step and its phases refuse unknown keys", async (t) => {
  t.check(stepIssues({ validate: { shells: ["false"], Severity: "abort" } }), "steps.0.validate: unknown key `Severity` in validate (did you mean `severity`?)");
  t.check(stepIssues({ precheck: { shells: ["true"], passOutput: true } }), "steps.0.precheck: unknown key `passOutput` in precheck (did you mean `pass-output`?)");
  t.check(stepIssues({ run: { shell: ["true"] } }), "steps.0.run: unknown key `shell` in run; allowed: shells, agents, instructions, whys");
  t.check(stepIssues({ Run: { shells: ["true"] } }), "steps.0: unknown key `Run` in step (did you mean `run`?)");
});
