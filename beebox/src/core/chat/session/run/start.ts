/**
 * Backend-start-options computation for ChatSession.
 *
 * Resolves the system prompt, the landmark context directory, and the env
 * for a fresh SDK run. Pulled out of `chat-session.ts` so that file stays
 * under the line budget. The context-dir cache lives on the ChatSession
 * instance; these helpers take its current value in and hand the resolved
 * value back, leaving the instance to store it.
 */

import { makeLog } from "../log.js";
import { checkInvariant } from "../../../../shared/invariant.js";
import * as path from "node:path";
import { getDirectoryForSession } from "../history.js";
import { buildTimezoneContext } from "../../../box/config.js";
import { resolveStartEngine } from "../engine.js";
import { buildScriptEnv } from "../../../script-env/core.js";
import { composeSendSnapshot, type HealthGate } from "../../../session-context.js";
import { advanceForSend, renderActivityHint } from "../../../activity/cursor.js";
import {
  chatSystemPrompt,
  NARRATION_OVERLAY,
  buildLandmarkSessionNote,
} from "../prompts.js";
import {
  buildContentBlocks,
  toBackendContent,
  type ChatSendInput,
} from "../messages.js";
import type { FeatureStore } from "./features.js";
import type { ChatBackendStartOptions, ChatContentBlock } from "../../../../services/claude-chat/core.js";
import type { ChatSessionOptions } from "../options.js";
import { buildLandmarkBoxContext } from "../landmark-context.js";
import { UnsafeAgentContextIncludeError } from "../../../agent-context-includes.js";
import { pendingRunEndedNote } from "../ended-note.js";
import { countPersonTurn, triggersHint } from "../../../triggers/hint.js";

const log = makeLog("ChatSession");

/** The pieces of ChatSession state these helpers read or update. */
interface StartContext {
  boxRoot: string;
  options: ChatSessionOptions;
  /** Current landmark-binding cache: `undefined` unresolved, `null` none. */
  resolvedContextDir: string | null | undefined;
  /**
   * The live session id if this run resumes a known session, else null.
   * Passed to the subprocess as `BBX_CHAT_SESSION_ID` so a mid-turn
   * `bbx chat screenshot` can target this exact conversation. A brand-new
   * session has no id yet, so the var is left unset (never a placeholder) —
   * its id reaches the subprocess after spawn via the backend-written
   * `BBX_CHAT_SESSION_ID_FILE` instead (see `session-id-file.ts`).
   */
  sessionId: string | null;
  /**
   * True while this session's coined id names a conversation the harness has
   * not created yet: the run is told to *use* the id (`coinedSessionId`)
   * rather than resume it. False once a transcript exists.
   */
  coinedRunPending: boolean;
}

/**
 * Resolve the system prompt for a new run. Uses the options override
 * if provided; otherwise falls back to the main-chat default
 * (chatSystemPrompt() + tzContext + NARRATION_OVERLAY).
 *
 * NARRATION_OVERLAY is always included — its rules are gated in the
 * prose on what the agent reads in the per-turn <chat-app> snapshot,
 * so toggling narration mid-session works without a subprocess restart.
 */
async function resolveSystemPrompt(ctx: StartContext): Promise<string> {
  if (ctx.options.systemPrompt !== undefined) {
    return ctx.options.systemPrompt(ctx.boxRoot);
  }
  const tzContext = await buildTimezoneContext(ctx.boxRoot);
  return chatSystemPrompt() + tzContext + NARRATION_OVERLAY;
}

/**
 * Resolve the directory this chat is bound to, or null if none.
 * Explicit `options.contextDir` wins. Otherwise we only consult
 * `chat-session-history` when the session was constructed with a known
 * id (a resume) — for fresh-new sessions a binding can't predate the id
 * assignment, so there's nothing to look up and we skip the I/O. The
 * resolved value is returned for the caller to cache on the instance.
 */
async function resolveContextDir(ctx: StartContext): Promise<string | null> {
  if (ctx.options.contextDir !== undefined) return ctx.options.contextDir;
  if (ctx.resolvedContextDir !== undefined) return ctx.resolvedContextDir;
  if (ctx.options.initialSessionId === undefined) return null;
  try {
    return await getDirectoryForSession(ctx.boxRoot, ctx.options.initialSessionId);
  } catch (e) {
    log("context-dir", `Lookup failed: ${e instanceof Error ? e.message : e}`);
    return null;
  }
}

/**
 * Decide the landmark context dir for a start, preferring the synchronous
 * paths (explicit option, already-cached value, or known-no-binding for a
 * fresh session) so the common case adds no microtask hop — tests rely on a
 * stable tick count between send/drain. Falls back to the async lookup.
 */
async function pickContextDir(ctx: StartContext): Promise<string | null> {
  if (ctx.options.contextDir !== undefined) return ctx.options.contextDir;
  if (ctx.resolvedContextDir !== undefined) return ctx.resolvedContextDir;
  if (ctx.options.initialSessionId === undefined) return null;
  return resolveContextDir(ctx);
}

/**
 * The landmark chat's box context, or "" when one of the root's includes
 * escapes the box. Any other failure still fails the start. The chat still starts, as it did before box
 * context existed, without the guide and briefing; the log names why.
 */
async function landmarkBoxContextOrEmpty(boxRoot: string): Promise<string> {
  try {
    return await buildLandmarkBoxContext(boxRoot);
  } catch (e) {
    if (!(e instanceof UnsafeAgentContextIncludeError)) throw e;
    log("start", `Landmark box context unavailable, starting without it: ${e.message} (${e.specifier})`);
    return "";
  }
}

/**
 * Compute the `ChatBackendStartOptions` for a fresh run (no resume id, no
 * model override) and the landmark binding it resolved to. The caller
 * stores `resolvedContextDir` back on the instance cache.
 */
export async function buildBackendStartOptions(
  ctx: StartContext,
): Promise<{ startOpts: ChatBackendStartOptions; resolvedContextDir: string | null }> {
  const baseSystemPrompt = await resolveSystemPrompt(ctx);
  const contextDir = await pickContextDir(ctx);
  const cwd = contextDir ? path.join(ctx.boxRoot, contextDir) : ctx.boxRoot;
  const engine = await resolveStartEngine(ctx.boxRoot, {
    sessionId: ctx.sessionId,
    requested: ctx.options.engine ?? null,
  });
  // A Claude landmark chat starts below the box root, where the root's `@`
  // includes (agent guide, briefing) do not load, so they ride the system
  // prompt. Codex already gets them: the Codex chat backend appends the root's includes.
  const landmarkBoxContext = contextDir && engine === "claude" ? await landmarkBoxContextOrEmpty(ctx.boxRoot) : "";
  const systemPrompt = contextDir
    ? baseSystemPrompt + landmarkBoxContext + buildLandmarkSessionNote(contextDir)
    : baseSystemPrompt;
  const baseEnv = await buildScriptEnv(ctx.boxRoot, {
    CLAUDECODE: undefined,
    // Only when a real id exists — a pending-new session must not advertise a
    // placeholder that a `bbx chat screenshot` would then fail to match. A new
    // session's id is instead published post-spawn via the backend's
    // BBX_CHAT_SESSION_ID_FILE (services/claude-chat.ts + session-id-file.ts).
    // A coined id counts as real from the start, so it rides here and the
    // post-spawn file is never allocated for it.
    ...(ctx.sessionId !== null ? { BBX_CHAT_SESSION_ID: ctx.sessionId } : {}),
  });
  const env: Record<string, string | undefined> = {
    ...baseEnv,
    ...ctx.options.extraEnv,
  };
  const startOpts: ChatBackendStartOptions = {
    engine,
    cwd,
    systemPrompt,
    includePartialMessages: ctx.options.includePartialMessages === true,
    env,
  };
  if (ctx.coinedRunPending && ctx.sessionId !== null) {
    // Claude-only by construction: the reservation refuses a non-Claude box,
    // so a coined session cannot reach the Codex backend. Belt-and-braces —
    // silently dropping the id would start the chat under a different one.
    if (!checkInvariant(engine === "claude", `coined session ${ctx.sessionId} resolved to engine ${engine}`)) {
      return { startOpts, resolvedContextDir: contextDir };
    }
    startOpts.coinedSessionId = ctx.sessionId;
  }
  if (contextDir) {
    startOpts.additionalDirectories = [ctx.boxRoot];
    startOpts.boxRoot = ctx.boxRoot;
  }
  return { startOpts, resolvedContextDir: contextDir };
}

/**
 * Build the backend content blocks for one user turn: prepend the chat-app
 * snapshot (feature flags, wall-clock time, and situational context —
 * box-local time always; last-activity and calendar only on the first
 * message of a brand-new conversation, when `sessionStart` is true), then
 * expand `[imageN]` tokens into image blocks. Pulled out of
 * `ChatSession.send` for the line budget.
 */
export async function composeTurnContent(
  boxRoot: string,
  { rawInput, features, sessionStart, healthGate, sessionId, chatId }: {
    rawInput: ChatSendInput;
    features: FeatureStore;
    sessionStart: boolean;
    healthGate?: HealthGate;
    /** Whose run-ended note (`../ended-note.ts`) to carry; it rides inside the snapshot so the person's message stays clean. */
    sessionId: string | null;
    /** The session's id for the activity cursor, whether or not a run is still closing. */
    chatId: string | null;
  },
): Promise<{ content: ChatContentBlock[]; dispatched: () => void }> {
  // Removed only once the turn is dispatched (`dispatched`): a failed start keeps it for the next turn.
  const runEnded = pendingRunEndedNote(boxRoot, sessionId);
  await features.ensureLoaded();
  // Omit-when-empty: `undefined` (not `""`) drops the attribute, since the
  // snapshot pipeline renders empty strings.
  const openCard = rawInput.openCard !== undefined && rawInput.openCard !== ""
    ? rawInput.openCard
    : undefined;
  // Person turns are counted before the cursor is attempted: the cursor advance can be skipped (below), the count cannot.
  if (rawInput.activityTurn !== undefined && chatId !== null) await countPersonTurn(boxRoot, chatId);
  const activityHint = await activityHintFor(boxRoot, { rawInput, chatId });
  const triggers = chatId === null ? { element: "", noticed: () => Promise.resolve() } : await triggersHint(boxRoot, chatId);
  const activityChildren = [activityHint, triggers.element, runEnded.element ?? ""].filter((child) => child !== "").join("\n");
  const snapshot = await composeSendSnapshot(boxRoot, {
    features: features.snapshot(),
    ...(rawInput.viewContext !== undefined ? { viewContext: rawInput.viewContext } : {}),
    sessionStart,
    ...(rawInput.channel !== undefined ? { channel: rawInput.channel } : {}),
    ...(openCard !== undefined ? { openCard } : {}),
    ...(activityChildren !== "" ? { activityChildren } : {}),
    ...(healthGate !== undefined ? { healthGate } : {}),
  });
  const input: ChatSendInput = {
    ...rawInput,
    text: `${snapshot}\n${rawInput.text}`,
  };
  const content = buildContentBlocks(input);
  const imgCount = (input.images ?? []).length;
  log("send", `Sending message (${input.text.length} chars, ${imgCount} image(s), ${content.length} block(s))`);
  const dispatched = (): void => {
    runEnded.clear();
    void triggers.noticed().catch((e: unknown) => { console.warn("[chat] could not mark expired triggers as noticed:", e); });
  };
  return { content: toBackendContent(content), dispatched };
}

/** The `<activity>` snapshot child for a person's turn; "" for any other turn or when the cursor cannot be advanced. */
async function activityHintFor(
  boxRoot: string,
  { rawInput, chatId }: { rawInput: ChatSendInput; chatId: string | null },
): Promise<string> {
  if (rawInput.activityTurn === undefined) return "";
  try {
    return renderActivityHint(await advanceForSend(boxRoot, { sessionId: chatId, pendingChat: rawInput.activityTurn.pendingChat }));
  } catch (e) {
    console.warn("[chat] could not advance the activity cursor in time; this turn carries no activity hint and its entries fall in the next window:", e);
    return "";
  }
}
