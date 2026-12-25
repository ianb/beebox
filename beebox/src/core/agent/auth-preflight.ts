/**
 * Claude-auth preflight for agent runs.
 *
 * A missing or expired Claude Code login otherwise surfaces as an opaque
 * `success: false` from the Agent SDK stream (see `run.ts`). This checks auth
 * up front — before a reactor run's agent turns and before an interactive chat
 * session's first SDK run — and fails with an actionable message instead.
 *
 * `claude auth status` shells out with a 10s timeout, so a confirmed login is
 * cached for a generous TTL: a wakeup cycle processing many jobs (each a
 * separate agent turn) probes at most once, not per job. A negative result is
 * never cached, so a fresh `claude auth login` is picked up on the next run.
 */

import {
  AUTH_PROBE_INCONCLUSIVE,
  createClaudeCliService,
  type ClaudeCliService,
} from "../../services/claude-cli.js";
import {
  createCodexCliService,
  redactCodexCliDetail,
  type CodexCliService,
} from "../../services/codex-cli/core.js";
import { providerEnvAdditions } from "../provider-env/core.js";
import { addedModelKey, piModelMissing } from "../provider-env/openrouter-chat.js";
import { isThirdPartyModel, type AgentEngine } from "../../shared/agent-models.js";
import { ProviderSetupError } from "../provider-setup-error.js";
import { invariant } from "../../shared/invariant.js";

/** The single actionable message shown when Claude Code has no active login. */
const CLAUDE_NOT_LOGGED_IN_MESSAGE =
  "Claude Code is not logged in — run `claude auth login` on this machine, or grant the `claude-oauth-token` secret to this box";

/** Thrown by {@link checkClaudeAuth} when the CLI reports no active login. */
export class ClaudeAuthError extends Error {
  constructor() {
    super(CLAUDE_NOT_LOGGED_IN_MESSAGE);
    this.name = "ClaudeAuthError";
  }
}

const CODEX_NOT_LOGGED_IN_MESSAGE =
  "Codex is not logged in — run `codex login --device-auth` as the Bee Box service user";

class CodexReadinessError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "CodexReadinessError";
  }
}

export class CodexAuthError extends CodexReadinessError {
  constructor() {
    super(CODEX_NOT_LOGGED_IN_MESSAGE);
    this.name = "CodexAuthError";
  }
}

class CodexCliUnavailableError extends CodexReadinessError {
  readonly detail: string;

  constructor(detail: string) {
    const safeDetail = redactCodexCliDetail(detail);
    super("Codex CLI is unavailable — reinstall Bee Box's package dependencies", { cause: new Error(safeDetail) });
    this.name = "CodexCliUnavailableError";
    this.detail = safeDetail;
  }
}

// A confirmed login is cached this long. Generous — auth rarely changes mid
// process, and the health probe (live, uncached) is the surface for spotting a
// logout promptly. This cache only exists to keep run-path probes cheap.
const POSITIVE_TTL_MS = 10 * 60 * 1000;

// Keyed by box root: a process that runs several boxes (the scheduler daemon
// on a single-user host) must not let one box's token answer for another
// (review round 7, codex gpt-6-sol, 2026-10-25). No box root is its own key.
const cachedOkAt = new Map<string, number>();
/** Checks under way, by the same key: a send just after its chat opened waits for the one the opening started. */
const running = new Map<string, Promise<void>>();
let cachedCodexOkAt: number | null = null;

/**
 * A probe that returns no usable answer is retried once before we act on it.
 * `claude auth status` intermittently comes back empty on a machine that is
 * genuinely logged in — observed twice in roughly eight local procedure
 * invocations — and one retry clears it.
 */
async function probeAuth(claudeCli: ClaudeCliService): Promise<Record<string, unknown>> {
  const first = await claudeCli.authStatus();
  if (first[AUTH_PROBE_INCONCLUSIVE] !== true) return first;
  return claudeCli.authStatus();
}

export interface CheckClaudeAuthOptions {
  /**
   * CLI service for the probe. Omit in production — a real
   * `createClaudeCliService()` is constructed. Tests inject a fake.
   */
  claudeCli?: ClaudeCliService | undefined;
  /** The box whose long-lived token, when granted, the probe runs with (`core/claude-oauth-token.ts`). */
  boxRoot?: string | undefined;
  /** Injectable clock (ms). Defaults to `Date.now`; tests override for TTL. */
  now?: (() => number) | undefined;
}

/** Clear the positive-result cache. Tests only. */
export function resetClaudeAuthCache(): void {
  cachedOkAt.clear();
  running.clear();
}

export function resetCodexAuthCache(): void {
  cachedCodexOkAt = null;
}

export async function checkCodexAuth(options?: {
  codexCli?: CodexCliService | undefined;
  now?: (() => number) | undefined;
}): Promise<void> {
  const now = options?.now ?? Date.now;
  const at = now();
  if (cachedCodexOkAt !== null && at - cachedCodexOkAt < POSITIVE_TTL_MS) return;
  const status = await (options?.codexCli ?? createCodexCliService()).authStatus();
  switch (status.kind) {
    case "logged-in":
      cachedCodexOkAt = at;
      return;
    case "logged-out":
      throw new CodexAuthError();
    case "unavailable":
      {
        const error = new CodexCliUnavailableError(status.detail);
        console.warn("[codex-auth] readiness probe failed:", error);
        throw error;
      }
    case "inconclusive":
      console.warn(
        `[codex-auth] status probe was inconclusive; letting Codex report its runtime state: ${redactCodexCliDetail(status.detail)}`,
      );
      return;
  }
}

/**
 * Verify Claude Code has an active login. Resolves when logged in (caching the
 * positive result); throws {@link ClaudeAuthError} when not.
 */
export async function checkClaudeAuth(options?: CheckClaudeAuthOptions): Promise<void> {
  const now = options?.now ?? Date.now;
  const at = now();
  const cacheKey = options?.boxRoot ?? "";
  const okAt = cachedOkAt.get(cacheKey);
  if (okAt !== undefined && at - okAt < POSITIVE_TTL_MS) return;

  const underWay = running.get(cacheKey);
  if (underWay !== undefined) return underWay;
  const claudeCli = options?.claudeCli ?? createClaudeCliService({ boxRoot: options?.boxRoot });
  const check = confirmLogin(claudeCli, () => { cachedOkAt.set(cacheKey, at); }).finally(() => {
    if (running.get(cacheKey) === check) running.delete(cacheKey);
  });
  running.set(cacheKey, check);
  return check;
}

async function confirmLogin(claudeCli: ClaudeCliService, onConfirmed: () => void): Promise<void> {
  const status = await probeAuth(claudeCli);
  if (status["loggedIn"] === true) {
    onConfirmed();
    return;
  }
  if (status[AUTH_PROBE_INCONCLUSIVE] === true) {
    // Still no answer after a retry. Proceed rather than fail: this preflight
    // exists only to turn an opaque SDK auth failure into a clear message, so
    // when it cannot tell, the SDK call right behind it is the better judge —
    // it reports a real missing login precisely, and a false positive here
    // kills a run that would have succeeded. Not cached: the next call reprobes.
    console.warn(
      "Claude auth probe returned no usable answer twice; proceeding and letting " +
        "the agent invocation report auth state itself.",
    );
    return;
  }
  throw new ClaudeAuthError();
}

/**
 * Chat-session preflight. A backend that talks to the real SDK
 * (`requiresClaudeAuth`) needs an active login; on a missing one, emit `"error"`
 * on `session` — the same channel a mid-run failure uses, which the send route
 * turns into a turn-buffer failure — and return `false` so the caller aborts
 * the run. Fakes leave `requiresClaudeAuth` unset and always proceed. Returns
 * `true` when the run may proceed.
 */
/**
 * Refuse the run: the session's listeners see the error. A sender with no
 * listener (quick chat) would otherwise leave only "Run not ready after start"
 * in the server log, so the reason is logged too.
 */
function refuse(session: { emit(event: "error", error: Error): boolean }, error: Error): false {
  console.error(`[chat-preflight] run refused: ${error.message}`);
  session.emit("error", error);
  return false;
}

/**
 * A pi chat's setup: a model from the added list and a usable OpenRouter key,
 * the two things pi readiness reports as `needs-default-model` and `needs-key`.
 */
async function piSetupRefusal(params: { boxRoot?: string | undefined; model?: string | undefined }): Promise<ProviderSetupError | null> {
  invariant(params.boxRoot !== undefined, "preflightChatBackend: a pi chat requires boxRoot");
  if (params.model === undefined) return piModelMissing();
  try {
    await addedModelKey({ boxRoot: params.boxRoot, model: params.model, purpose: "chat-preflight" });
    return null;
  } catch (e) {
    if (e instanceof ProviderSetupError) return e;
    throw e;
  }
}

export async function preflightChatBackend(params: {
  backend: {
    requiresClaudeAuth?: boolean | undefined;
    requiresCodexAuth?: boolean | undefined;
  };
  engine?: AgentEngine | undefined;
  /** The model this turn will run — a third-party model is gated on its provider setup. */
  model?: string | undefined;
  /** Box root for the provider check. Required when `model` is a third-party id. */
  boxRoot?: string | undefined;
  session: { emit(event: "error", error: Error): boolean };
  /** CLI service for the probe. Omit in production; tests inject a fake. */
  claudeCli?: ClaudeCliService | undefined;
  codexCli?: CodexCliService | undefined;
}): Promise<boolean> {
  if (params.engine === "pi") {
    const refusal = await piSetupRefusal(params);
    return refusal === null || refuse(params.session, refusal);
  }
  if (params.engine === "codex") {
    if (params.backend.requiresCodexAuth !== true) return true;
    try {
      await checkCodexAuth({ codexCli: params.codexCli });
      return true;
    } catch (error) {
      if (error instanceof CodexReadinessError) return refuse(params.session, error);
      throw error;
    }
  }
  // A third-party-model turn (an added OpenRouter model) is gated on its
  // provider setup, not on a Claude login: `claude auth status` reports token
  // presence and says nothing about whether that endpoint will accept it.
  if (isThirdPartyModel(params.model)) {
    invariant(params.boxRoot !== undefined, "preflightChatBackend: a third-party model requires boxRoot");
    try {
      await providerEnvAdditions({ boxRoot: params.boxRoot, model: params.model, purpose: "chat-preflight" });
      return true;
    } catch (e) {
      if (e instanceof ProviderSetupError) return refuse(params.session, e);
      throw e;
    }
  }
  if (params.backend.requiresClaudeAuth !== true) return true;
  try {
    await checkClaudeAuth({ claudeCli: params.claudeCli, boxRoot: params.boxRoot });
    return true;
  } catch (e) {
    if (e instanceof ClaudeAuthError) return refuse(params.session, e);
    throw e;
  }
}
