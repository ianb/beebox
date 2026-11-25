/**
 * Answers to the requests app-server sends a chat client
 * (plan:codex-chat-app-server, Track 1).
 *
 * Chat threads run with `approvalPolicy: "never"`, so none of these should
 * arrive; one that does is a bug to see, and each is logged. Command and
 * file-change approvals are declined, a permissions request is granted
 * nothing, and every other method gets an explicit unsupported-method error.
 * Shapes follow the generated `v2/*RequestApprovalResponse.ts` definitions.
 */

import type { ServerRequest, ServerRequestAnswer } from "../transport.js";
import { APPROVAL_ANSWERS } from "./requests.js";

/** JSON-RPC "method not found". */
const METHOD_NOT_FOUND = -32601;

function answerFor(method: string): ServerRequestAnswer {
  switch (method) {
    case "item/commandExecution/requestApproval":
      return { result: APPROVAL_ANSWERS.commandExecution };
    case "item/fileChange/requestApproval":
      return { result: APPROVAL_ANSWERS.fileChange };
    case "item/permissions/requestApproval":
      return { result: APPROVAL_ANSWERS.permissions };
    default:
      return { error: { code: METHOD_NOT_FOUND, message: `Bee Box chat does not support the server request ${method}` } };
  }
}

export function answerChatServerRequest(request: ServerRequest): ServerRequestAnswer {
  const answer = answerFor(request.method);
  const reply = "result" in answer ? JSON.stringify(answer.result) : `error: ${answer.error.message}`;
  console.error(`[codex-app-chat] Codex sent ${request.method} although chat runs with approvalPolicy "never"; answered ${reply}`);
  return answer;
}
