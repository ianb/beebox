// # Which model a background job runs on
//
// A job that names no model takes the box's pin, else a tier for its kind of
// job. The harness never chooses (Track 5 of plan:fast-cheap-box).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import assert from "node:assert/strict";
import { loadJobModel, type JobKind } from "../../src/core/model-policy.js";
import { processBatchJobs } from "../../src/core/reactor/engine/batch-jobs.js";
import { startProcedure } from "../../src/core/procedure/engine/core.js";
import { captureMigrationSnapshot } from "../../src/core/migration-recovery.js";
import { repairMigration } from "../../src/core/migration-repair.js";
import { createCompileAgent } from "../../src/core/triage/compile.js";
import { researchItem } from "../../src/core/triage/auto/research.js";
import { compileInstructionSnapshot } from "../../src/core/triage/snapshot.js";
import type { Evidence } from "../../src/core/triage/evidence/core.js";
import { clearBoxConfigCache } from "../../src/core/box/config.js";
import { providerOf, modelTier } from "../../src/shared/agent-models.js";
import { MODEL_ID } from "../../src/shared/model-ids.js";
import { createFakeAgent, type FakeAgent } from "./fake-agent.js";
import { consoleLines } from "../helpers/console-lines.js";
import { makeTmpBox } from "../helpers/test-helpers.js";

type Box = Awaited<ReturnType<typeof makeTmpBox>>;

const JOBS: JobKind[] = ["procedure-step", "reactor-batch", "triage-compile", "triage-research", "migration-repair"];
const qwen = { id: "qwen/qwen3-coder", label: "Qwen3 Coder" };

/** Ids rotate; read a result as its provider and tier. */
const label = (model: string | null | undefined) => (typeof model === "string" ? `${providerOf(model)} ${modelTier(model) ?? model}` : "no model");

async function setConfig(box: Box, config: object): Promise<void> {
  await box.write("_config/box.json", JSON.stringify(config));
  clearBoxConfigCache(box.root);
}

async function answers(box: Box, config: object): Promise<string[]> {
  await setConfig(box, config);
  return Promise.all(JOBS.map(async (job) => label(await loadJobModel(box.root, job))));
}

void test("an unpinned box gives each kind of job its own tier, on either engine", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  t.check(await answers(box, {}), ["anthropic efficient", "anthropic balanced", "anthropic strong", "anthropic strong", "anthropic strong"]);
  t.check(await answers(box, { agentEngine: "codex" }), ["openai balanced", "openai balanced", "openai strong", "openai strong", "openai strong"]);
});

void test("the owner's pin wins for every job", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  t.check(new Set(await answers(box, { agentModel: MODEL_ID.haiku })), new Set(["anthropic efficient"]));
  // The other engine's pin runs at the same tier.
  t.check(new Set(await answers(box, { agentEngine: "codex", agentModel: MODEL_ID.fable })), new Set(["openai strongest"]));
});

void test("OpenRouter and pi boxes keep the owner's added model, and pi with none has no answer", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const added = { openrouterModels: [qwen] };
  t.check(new Set(await answers(box, { ...added, agentModel: qwen.id })), new Set([`openrouter ${qwen.id}`]));
  t.check(new Set(await answers(box, { ...added, agentEngine: "pi", agentModel: qwen.id })), new Set([`openrouter ${qwen.id}`]));
  // pi's own runner refuses this run and names the setting to change.
  t.check(new Set(await answers(box, { ...added, agentEngine: "pi" })), new Set(["no model"]));
});

const EVIDENCE: Evidence = {
  version: 1,
  source: { ref: "/_content/inbox/staged/note.txt", digest: "a".repeat(64), gitRevision: null, attachmentRef: null },
  status: "ready",
  parts: [{ ref: "/_content/inbox/staged/note.txt", digest: "a".repeat(64), mediaType: "text/plain", method: "text", toolVersion: "1", status: "ready", text: "A note.", omissions: [] }],
  recipe: { adapterVersion: 2, steps: [], maxTextChars: 1000 },
};

/** Runs each caller that starts a job, with a fake agent, and reads the model it was given. */
async function modelsPassed(box: Box): Promise<Record<JobKind, string>> {
  const started: FakeAgent[] = [];
  const createAgent = ({ name }: { name: string }): FakeAgent => {
    const agent = createFakeAgent({ name, act: () => Promise.resolve({ success: true }), structuredFailure: { error: "stop here" } });
    started.push(agent);
    return agent;
  };
  const passed = async (run: () => Promise<unknown>): Promise<string> => {
    started.length = 0;
    await run();
    const [invocation] = started.flatMap((agent) => agent.invocations);
    assert.ok(invocation, "the caller started no agent");
    return label(invocation.options.model);
  };
  const ctx = { boxRoot: box.root, write: () => {}, writeLine: () => {} };
  const instructions = await compileInstructionSnapshot(box.root, { raw: true });
  const { ref: recoveryRef } = await captureMigrationSnapshot(box.root, "probe");
  return {
    "procedure-step": await passed(() => startProcedure({ ctx, procedureNameOrPath: "plain", options: { createAgent } })),
    "reactor-batch": await passed(() => processBatchJobs({
      jobs: [{ card: { file: "j.job.card", priority: "normal", createdAt: null }, relPath: "jobs/j.job.card", content: "do a thing" }],
      boxRoot: box.root, dryRun: false, createAgent,
    })),
    "triage-compile": await passed(() => createCompileAgent(createAgent)({ boxRoot: box.root, snapshotFile: "snapshot.json" })),
    "triage-research": await passed(() => researchItem({ boxRoot: box.root, evidence: EVIDENCE, instructions, env: {}, createAgent })),
    "migration-repair": await passed(() => repairMigration({
      boxRoot: box.root, name: "probe", recoveryRef, failure: "invalid card", code: 1, retry: () => Promise.resolve(0),
      agent: createAgent({ name: "migration-repair" }),
    })),
  };
}

const PLAIN = `---
name: plain
description: A step that names no model
steps:
  - id: work
    description: Do the work
    run:
      agents:
        - prompt: Do the work.
---
`;

void test("every caller names a model on an unpinned box", async (t) => {
  const box = await makeTmpBox({ git: true });
  t.teardown(() => box.cleanup());
  await box.write("_config/procedures/plain.procedure.card", PLAIN);
  await box.commitAll("Add a procedure");
  // Research leaves an unanswered item unresolved and says so.
  const warnings = consoleLines(t, "warn");
  t.check(await modelsPassed(box), {
    "procedure-step": "anthropic efficient",
    "reactor-batch": "anthropic balanced",
    "triage-compile": "anthropic strong",
    "triage-research": "anthropic strong",
    "migration-repair": "anthropic strong",
  });
  t.check(warnings(), ["[triage] research left unresolved: stop here"]);
});

void test("a tier named in a procedure step wins, pinned box or not", async (t) => {
  const box = await makeTmpBox({ git: true });
  t.teardown(() => box.cleanup());
  await box.write("_config/procedures/named.procedure.card", PLAIN.replace("name: plain", "name: named").replace("- prompt:", "- model: strongest\n          prompt:"));
  await box.commitAll("Add a procedure");
  const modelUsed = async (config: object): Promise<string> => {
    await setConfig(box, config);
    const agent = createFakeAgent({ name: "step", act: () => Promise.resolve({ success: true }) });
    await startProcedure({ ctx: { boxRoot: box.root, write: () => {}, writeLine: () => {} }, procedureNameOrPath: "named", options: { createAgent: () => agent } });
    return label(agent.invocations[0]?.options.model);
  };
  t.check([await modelUsed({}), await modelUsed({ agentModel: MODEL_ID.opus })], ["anthropic strongest", "anthropic strongest"]);
});
