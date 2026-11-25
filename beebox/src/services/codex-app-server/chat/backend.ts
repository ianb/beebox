/**
 * The Codex chat backend: one long-lived `codex app-server` per chat run, so
 * a sub-agent a turn starts keeps running after the turn
 * (plan:codex-chat-app-server, Track 3). The run itself is in `run.ts`.
 */

import { randomUUID } from "node:crypto";
import type { ChatBackend } from "../../claude-chat-types.js";
import { ensureCodexPluginInstalled } from "../../../core/agent/ensure-codex-plugin.js";
import { startCodexAppChatRun, type CodexAppChatDeps } from "./run.js";
import { AppServerTransport } from "../transport.js";

/** `turn/start` and `turn/interrupt` answer at once in the probe; two minutes unanswered means the connection is gone. */
const CONTROL_TIMEOUT_MS = 120_000;

/**
 * Tests replace the connection and the plugin install. With a replaced
 * connection the backend is a fake: it needs no Codex login, so
 * `requiresCodexAuth` is off and the session skips its auth probe.
 */
export function createCodexAppChatBackend(deps?: Partial<CodexAppChatDeps>): ChatBackend {
  const resolved: CodexAppChatDeps = {
    connect: deps?.connect ?? ((options) => new AppServerTransport(options)),
    ensurePlugin: deps?.ensurePlugin ?? ensureCodexPluginInstalled,
    now: deps?.now ?? Date.now,
    newId: deps?.newId ?? randomUUID,
    controlTimeoutMs: deps?.controlTimeoutMs ?? CONTROL_TIMEOUT_MS,
    carriedNotes: deps?.carriedNotes ?? new Map(),
  };
  return { requiresCodexAuth: deps?.connect === undefined, start: (opts) => startCodexAppChatRun(opts, resolved) };
}
