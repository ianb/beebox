// # Procedure cards: agent entry keys
//
// An agent entry takes `prompt`, `model`, and `max-turns`
// (`src/schemas/procedure.ts`). Any other key is a validation error, so a
// misspelling cannot be dropped and leave the run on the default. A key that
// differs from a known one only by case, hyphens, or underscores names the
// key it meant.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { ProcedureSchema } from "../../src/schemas/procedure.js";

const issues = (agent: Record<string, unknown>) => {
  const parsed = ProcedureSchema.frontmatterSchema.safeParse({
    type: "procedure",
    name: "p",
    steps: [{ id: "work", run: { agents: [agent] } }],
  });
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
  t.check(issues({ prompt: "Do it.", timeout: 60 }), "steps.0.run.agents.0: unknown key `timeout` in agent entry; an agent entry takes prompt, model, max-turns");
});
