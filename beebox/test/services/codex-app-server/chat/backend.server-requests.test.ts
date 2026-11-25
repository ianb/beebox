// # A chat's answers to app-server's requests
//
// Chat threads run with `approvalPolicy: "never"`, so a server request is a
// bug to see (plan:codex-chat-app-server, Track 1). Each is answered per
// method and logged: command and file-change approvals are declined, a
// permissions request is granted nothing for the turn, anything else is an
// explicit unsupported-method error.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { startChat } from "./harness.js";
import { consoleLines } from "../../../helpers/console-lines.js";

void test("Each server request method gets its own answer, and each is logged", async (t) => {
  const errors = consoleLines(t, "error");
  // The answers the backend wired into its connection.
  const chat = await startChat(t, {});
  const answer = chat.connection.options.onServerRequest;
  const methods = [
    "item/commandExecution/requestApproval",
    "item/fileChange/requestApproval",
    "item/permissions/requestApproval",
    "item/tool/requestUserInput",
  ];
  t.check(methods.map((method, id) => answer?.({ id, method, params: {} })), [
    { result: { decision: "decline" } },
    { result: { decision: "decline" } },
    { result: { permissions: {}, scope: "turn" } },
    { error: { code: -32601, message: "Bee Box chat does not support the server request item/tool/requestUserInput" } },
  ]);
  t.check(errors(), [
    '[codex-app-chat] Codex sent item/commandExecution/requestApproval although chat runs with approvalPolicy "never"; answered {"decision":"decline"}',
    '[codex-app-chat] Codex sent item/fileChange/requestApproval although chat runs with approvalPolicy "never"; answered {"decision":"decline"}',
    '[codex-app-chat] Codex sent item/permissions/requestApproval although chat runs with approvalPolicy "never"; answered {"permissions":{},"scope":"turn"}',
    '[codex-app-chat] Codex sent item/tool/requestUserInput although chat runs with approvalPolicy "never"; answered error: Bee Box chat does not support the server request item/tool/requestUserInput',
  ]);
});
