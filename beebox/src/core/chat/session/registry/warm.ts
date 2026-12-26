/**
 * Warm-slot management for the chat registry.
 *
 * A chat's first message pays subprocess spawn + harness initialize latency —
 * measured at roughly 0.6–2.0s of the time-to-first-token. Pre-warming a
 * subprocess against the options the next start would use removes it.
 *
 * Split from `registry.ts` for that file's line budget, and because this is
 * where per-chat (coined-id) warming lands: a warm subprocess has its session
 * id baked in at spawn, so a slot can only ever serve the chat it was warmed
 * for.
 */

import { makeLog } from "../log.js";
import { ChatSession, type ChatSessionOptions } from "../run/core.js";
import type { ChatBackend, ChatBackendStartOptions } from "../../../../services/claude-chat/core.js";
import { resolveSessionModel } from "../model.js";
import { providerEnvAdditions } from "../../../provider-env/core.js";
import type { AgentEngine } from "../../../box/config.js";
import { checkClaudeAuth, ClaudeAuthError } from "../../../agent/auth-preflight.js";
import { isThirdPartyModel } from "../../../../shared/agent-models.js";
import type { ClaudeCliService } from "../../../../services/claude-cli.js";

const log = makeLog("ChatSessionRegistry");

/**
 * Compute the start options a fresh session would use, without starting one.
 * The probe session is a throwaway: it never spawns, it only resolves the
 * system prompt, landmark binding, and env.
 */
async function probeStartOptions(opts: {
  boxRoot: string;
  backend: ChatBackend;
  baseOptions: ChatSessionOptions;
  coinedSessionId?: string | undefined;
  contextDir?: string | undefined;
  engine?: AgentEngine | undefined;
  model?: string | undefined;
}): Promise<ChatBackendStartOptions> {
  const probe = new ChatSession(opts.boxRoot, {
    ...opts.baseOptions,
    backend: opts.backend,
    sessionFile: null,
    bootstrap: undefined,
    ...(opts.coinedSessionId !== undefined
      ? { coinedSessionId: opts.coinedSessionId, initialSessionId: opts.coinedSessionId }
      : {}),
    ...(opts.contextDir !== undefined ? { contextDir: opts.contextDir } : {}),
    ...(opts.engine !== undefined ? { engine: opts.engine } : {}),
  });
  const start = await probe.buildBackendStartOptions();
  // The model is not part of `buildBackendStartOptions` — `startRun` adds it
  // when it opens the run — but `warmCompatible` compares it. Without this the
  // warm slot of any box with a pinned model is discarded on every send, and
  // the prewarm silently buys nothing. A prewarmed chat has made no choice of
  // its own yet, so it follows the box default by definition. A reserved chat
  // passes its already-decided model explicitly.
  const resolved = await resolveSessionModel(opts.boxRoot, {
    engine: start.engine ?? "claude",
    explicit: opts.model ?? null,
  });
  // A third-party prewarm bakes the provider env in at spawn — the warm
  // subprocess never re-resolves it at send time.
  const additions = await providerEnvAdditions({ boxRoot: opts.boxRoot, model: resolved.model, engine: start.engine ?? "claude", purpose: "chat-prewarm" });
  const model = resolved.model ?? undefined;
  if (additions === null) return model === undefined ? start : { ...start, model };
  return { ...start, model, env: { ...start.env, ...additions } };
}

/**
 * Warm a subprocess for one specific chat. A warm slot bakes its session id in
 * at spawn, so a reservation is the only moment a chat's own warm start can be
 * arranged — and it is better targeted than the speculative slot it shares a
 * budget with, because this chat is open on someone's screen.
 *
 * Fire-and-forget: warming is best-effort, and a chat that misses it just
 * cold-spawns on its first message.
 */
export function prewarmReservedChat(opts: {
  boxRoot: string;
  backend: ChatBackend;
  baseOptions: ChatSessionOptions;
  sessionId: string;
  contextDir: string | null;
  engine: AgentEngine;
  model?: string | undefined;
  /** The registry's lifetime; see {@link prewarmBackend}. */
  signal: AbortSignal;
}): void {
  void prewarmBackend({
    boxRoot: opts.boxRoot,
    backend: opts.backend,
    baseOptions: opts.baseOptions,
    signal: opts.signal,
    coinedSessionId: opts.sessionId,
    engine: opts.engine,
    ...(opts.model !== undefined ? { model: opts.model } : {}),
    ...(opts.contextDir !== null ? { contextDir: opts.contextDir } : {}),
  });
}

/**
 * Ask Claude Code about its login now, so the answer is cached when the first
 * message is sent. `claude auth status` starts a process of its own, and the
 * person would wait for it. A missing login is the send's to report.
 */
async function confirmLoginEarly(
  { backend, boxRoot, claudeCli }: { backend: ChatBackend; boxRoot: string; claudeCli?: ClaudeCliService | undefined },
  start: ChatBackendStartOptions,
): Promise<void> {
  if (backend.requiresClaudeAuth !== true || (start.engine ?? "claude") !== "claude" || isThirdPartyModel(start.model)) return;
  try {
    await checkClaudeAuth({ boxRoot, claudeCli });
  } catch (e) {
    if (!(e instanceof ClaudeAuthError)) throw e;
    log("prewarm", "No Claude login yet; the next send checks again");
  }
}

/**
 * Pre-warm a subprocess. Best-effort: a failure is logged and the next send
 * falls back to a cold spawn. `signal` is the registry's lifetime: the probe
 * awaits box files first, and a registry shut down meanwhile must not spawn a
 * subprocess afterwards, in a box directory that may already be gone.
 */
export async function prewarmBackend(opts: {
  boxRoot: string;
  backend: ChatBackend;
  baseOptions: ChatSessionOptions;
  coinedSessionId?: string | undefined;
  contextDir?: string | undefined;
  engine?: AgentEngine | undefined;
  model?: string | undefined;
  signal: AbortSignal;
  /** Tests inject a fake; omit in production. */
  claudeCli?: ClaudeCliService | undefined;
}): Promise<void> {
  if (opts.backend.prewarm === undefined) return;
  try {
    const start = await probeStartOptions(opts);
    if (opts.signal.aborted) return;
    await Promise.all([opts.backend.prewarm(start), confirmLoginEarly(opts, start)]);
  } catch (e) {
    log("prewarm", `Prewarm failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}
