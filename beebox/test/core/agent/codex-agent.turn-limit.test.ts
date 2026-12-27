// # A Codex run stopped at its turn limit says so
//
// Codex has no turn limit, so Bee Box counts tool calls and aborts the run. The
// abort came back as "Codex turn was interrupted", the same as a person's stop,
// and a procedure step that was cut off showed no sign of it (issue
// 2026-12-10-procedure-agent-unknown-key-and-max-turns-completion). The error now
// has the wording the procedure engine looks for ("reached its turn limit").

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import * as auth from "../../../src/core/agent/auth-preflight.js";
import type { CodexSdkSessionOptions, CodexSdkTurnOptions } from "../../../src/services/codex-sdk-session/core.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";

void test("the error names the limit, and a finished run is not affected", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const { runCodexAgent } = await t.mockImport("../../../src/core/agent/codex-run/core.ts", {
    "../../../src/core/agent/auth-preflight.ts": { ...auth, checkCodexAuth: async () => {} },
    "../../../src/core/agent/ensure-codex-plugin.ts": { ensureCodexPluginInstalled: async () => {} },
  });
  /** A session whose turn makes `calls` tool calls, or stops when the run is aborted. */
  const session = (calls: number, edited?: string) => (_options: CodexSdkSessionOptions) => ({
    id: null,
    run: async ({ onEvent, signal }: CodexSdkTurnOptions) => {
      let made = 0;
      if (edited !== undefined) onEvent?.({ type: "item.completed", item: { id: "edit", type: "file_change", status: "completed", changes: [{ path: edited, kind: "update" }] } });
      while (made < calls && signal?.aborted !== true) {
        made += 1;
        onEvent?.({ type: "item.completed", item: { id: `c${String(made)}`, type: "command_execution", command: "true", aggregated_output: "", exit_code: 0, status: "completed" } });
      }
      const stopped = signal?.aborted === true;
      return {
        sessionId: "s", output: "", resultText: "", durationMs: 1, usage: null, items: [],
        status: stopped ? "interrupted" as const : "completed" as const, error: stopped ? "Codex turn was interrupted" : null,
      };
    },
  });
  const run = async (calls: number, edited?: string) => {
    const result = await runCodexAgent({ boxRoot: box.root, prompt: "work", systemPrompt: "", maxTurns: 2 }, session(calls, edited));
    return result.success ? "finished" : result.error;
  };
  t.check([await run(2), await run(5)], ["finished", "Codex run reached its turn limit (2 tool calls)"]);

  // An invalid edit does not hide that the run was cut off.
  await box.write("_content/Bad.question.card", "---\nstatus: 12\n---\n");
  const bad = `${box.root}/_content/Bad.question.card`;
  t.check([await run(1, bad), await run(5, bad)], [
    "Codex edits failed Bee Box validation",
    "Codex run reached its turn limit (2 tool calls); Codex edits failed Bee Box validation",
  ]);
});
