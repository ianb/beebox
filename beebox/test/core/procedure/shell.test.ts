// # A procedure shell step gets the agent profile plus its run's context
//
// The step runs box-authored script text, so its environment is the agent
// allowlist (`buildScriptEnv`), never the caller's whole env. The per-run
// context a caller sets in its own env for the step (the triage bucket, the
// chat that started the run) is passed by name. What the step sees of each
// credential is pinned in `test/credential-visibility/every-consumer.test.ts`.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { parseFrontmatterObject } from "../../../src/cards/frontmatter.js";
import { runShell } from "../../../src/core/procedure/shell.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";

const ScanSteps = z.object({ steps: z.array(z.object({ precheck: z.object({ shells: z.array(z.string()) }).optional() })) });

const NAMES = ["TRIAGE_ITEMS", "BBX_CHAT_SESSION_ID", "BBX_CHAT_SESSION_ID_FILE", "CODEX_THREAD_ID", "BBX_HUB_SECRET", "SOME_UNLISTED_VARIABLE"];

void test("A procedure shell step gets the agent profile plus its run's context", async (t) => {
  const box = await makeTmpBox();
  const saved = Object.fromEntries(NAMES.map((name) => [name, process.env[name]]));
  t.teardown(async () => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) Reflect.deleteProperty(process.env, name);
      else process.env[name] = value;
    }
    await box.cleanup();
  });
  for (const name of NAMES) process.env[name] = `set-${name}`;

  const script = NAMES.map((name) => `printf '%s=%s\\n' ${name} "\${${name}:-absent}"`).join("\n");
  const result = await runShell(box.root, script);

  t.check(result.stdout.split("\n"), [
    "TRIAGE_ITEMS=set-TRIAGE_ITEMS",
    "BBX_CHAT_SESSION_ID=set-BBX_CHAT_SESSION_ID",
    "BBX_CHAT_SESSION_ID_FILE=set-BBX_CHAT_SESSION_ID_FILE",
    "CODEX_THREAD_ID=set-CODEX_THREAD_ID",
    "BBX_HUB_SECRET=absent",
    "SOME_UNLISTED_VARIABLE=absent",
  ]);
});

// ## The stock retrospective's precheck tells "nothing to do" from "failed"
//
// The script comes from the shipped card. A shell function stands in for `bbx`
// and returns the chosen status. A failure that read as "nothing to do" would
// stop a box's retrospectives without a word.
void test("The stock retrospective's precheck skips only when nothing is ready", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const card = await readFile(new URL("../../../templates/procedures/process-retrospective.procedure.card", import.meta.url), "utf-8");
  const { steps } = ScanSteps.parse(parseFrontmatterObject(card));
  const precheck = steps[0]?.precheck?.shells[0] ?? "";

  const withStatus = async (status: number) => {
    const { exitCode, skipped } = await runShell(box.root, `bbx() { return ${String(status)}; }\n${precheck}`);
    return { exitCode, skipped };
  };
  t.check(await withStatus(0), { exitCode: 0, skipped: false });
  t.check(await withStatus(3), { exitCode: 75, skipped: true });
  t.check(await withStatus(1), { exitCode: 1, skipped: false });

  // The real command on a box with no chats agrees about the status.
  const real = await runShell(box.root, precheck);
  t.check({ exitCode: real.exitCode, skipped: real.skipped }, { exitCode: 75, skipped: true });
});
