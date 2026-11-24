// # Codex SDK boundary
//
// Only the shared Codex session adapter imports the official SDK. Product callers
// consume Bee Box contracts. The raw app-server compatibility client is only
// available to transcript administration, and the raw transport only to it.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { globSync } from "glob";
import * as fs from "node:fs";
import * as path from "node:path";
import { resultFromCodexTurn } from "../../src/core/agent/codex-run/result.js";
import { prepareCodexEnvironment } from "../../src/services/codex-sdk-session/core.js";

function importers(fragment: string): string[] {
  return globSync("src/**/*.ts").filter((file) => fs.readFileSync(file, "utf8").includes(fragment)).toSorted();
}

void test("line 19", async (t) => {
  t.check(importers('from "@openai/codex-sdk"'), [
    "src/services/codex-sdk-session/core.ts",
  ]);

  t.check(importers('codex-history-server.js"'), [
    "src/core/chat/session/codex-transcript/core.ts",
  ]);

  // The raw app-server transport has exactly its two intended clients: the
  // history/admin client and (plan:codex-chat-app-server) the chat backend,
  // which lives beside it in `codex-app-server/`. Nothing else reaches it.
  t.check(importers('codex-app-server/transport.js"'), [
    "src/services/codex-history-server.ts",
  ]);

  t.check(fs.existsSync(path.join("src", "services", "codex-app-server.ts")), false);
});

// The adapter passes the caller's exact BBX environment to the SDK, dropping
// only explicitly undefined entries required by the SDK's stricter type.
void test("The adapter passes the caller's exact BBX environment to the SDK, dropping on...", async (t) => {
  const exactEnv = {
    PATH: "/repo/beebox/bin:/usr/bin",
    BBX_SERVER_URL: "http://127.0.0.1:3210",
    BBX_AGENT_TOKEN: "agent-token",
    OMIT: undefined,
  };
  t.check(prepareCodexEnvironment(exactEnv), {
    PATH: "/repo/beebox/bin:/usr/bin",
    BBX_SERVER_URL: "http://127.0.0.1:3210",
    BBX_AGENT_TOKEN: "agent-token",
  });
});

// A failed Codex turn with no assistant response is an invocation failure (the
// shape used by startup/model rejection), while a failure after assistant output
// keeps partial-progress semantics:
void test("A failed Codex turn with no assistant response is an invocation failure (the...", async (t) => {
  const rejected = resultFromCodexTurn({
    threadId: "rejected",
    output: "",
    resultText: "",
    status: "failed",
    error: "Model is not supported",
  });
  const partial = resultFromCodexTurn({
    threadId: "partial",
    output: "I changed a file.",
    resultText: "I changed a file.",
    status: "failed",
    error: "Turn failed after partial work",
  });
  const toolOnly = resultFromCodexTurn({
    threadId: "tool-only",
    output: "",
    resultText: "",
    status: "failed",
    error: "Turn failed after editing a file",
    hadAssistantActivity: true,
  });
  t.check(
    {
      rejected: rejected.success ? false : rejected.invocationFailure === true,
      partial: partial.success ? false : partial.invocationFailure === true,
      toolOnly: toolOnly.success ? false : toolOnly.invocationFailure === true,
    },
    {
    rejected: true,
    partial: false,
    toolOnly: false,
  },
  );
});
