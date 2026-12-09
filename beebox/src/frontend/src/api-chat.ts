import { errorMessage } from "@shared/error-guards";
import { startAwakeTimeout } from "@shared/awake-timeout.js";
import type { AttentionSnapshot } from "@shared/chat-composer-binding.js";
/**
 * Chat API surface: SSE streaming send, session/status/history queries, model
 * and feature toggles, and HQ audio transcription. Split out of api.ts to keep
 * that file under the line limit; api.ts re-exports everything here so callers
 * keep importing from "./api" unchanged.
 *
 * Deliberate-REST inventory (Track L.12e):
 * - `startChatTurn` — POST /api/chat/send. Not a tRPC candidate: per
 *   beebox/AGENTS.md this route needs the raw request's authenticated user plus
 *   the live per-box `ChatSessionRegistry`, and its result is delivered out
 *   of band over the `events.turnStream` tRPC *subscription*, not the HTTP
 *   response — a request/response procedure can't model that split.
 *
 * Already-tRPC, kept as thin wrappers (NOT REST — no fetch(), no HTTP route):
 * `getChatStatus`, `setChatModel`, `getChatFeatures`,
 * `setChatFeature`, `getChatHistory`, `getChatSessions`, `interruptChat`,
 * `restartChatSubprocess` all call `trpcClient.chat.*` directly. They exist
 * because their callers (xstate actors in `machines/`) invoke them
 * imperatively outside a React render — `trpc.chat.*.useQuery()` requires a
 * component; the vanilla `trpcClient` is the correct escape hatch, and these
 * wrappers just give it a stable, object-params call shape. There is no REST
 * duplication left to migrate for this group.
 */

import { z } from "zod";
import { RequestError } from "./lib/errors";
import { getApiBase } from "./api-core";
import { newMessageId } from "./components/chat/InteractiveChat-helpers";
import { trpcClient } from "./lib/trpc/client";
import { flushActivity } from "./lib/activity/page-queue";
import { mobileAuthHeaders } from "./lib/mobile-auth";
import type { ChatSendContext } from "@core/chat/card-activity.js";
import type { TranscriptState } from "@core/chat/session/availability.js";
import { chatSendReasonKind, recordChatSendEvent } from "./lib/chat-send-diagnostics";
import { maintenanceRetryDelayMs } from "./lib/maintenance-retry";
import { currentChatChannel } from "./lib/chat-channel";
import { parseChatAgentEngine, type AddedModel, type ChatAgentEngine } from "@shared/chat-models.js";

/** Longest a send waits for queued activity to reach the box. */
const ACTIVITY_FLUSH_MS = 1_000;

export interface SessionContentBlock {
  type: "text" | "tool_use" | "tool_result" | "thinking" | "image";
  text?: string;
  toolName?: string;
  toolId?: string;
  input?: Record<string, unknown>;
  inputSummary?: string;
  toolUseId?: string;
  resultSummary?: string;
  /** For image blocks: MIME type like "image/png" */
  mediaType?: string;
  /** For image blocks with base64 source: raw base64 (no data: prefix) */
  dataBase64?: string;
  /** For image blocks with URL source */
  imageUrl?: string;
  /**
   * For image blocks whose inline bytes the history read stripped: the
   * `<sessionId>/<entryUuid>/<index>` path to fetch them from under the box's
   * API base. `imageBlockSrc` turns it into a URL; the browser then loads it
   * lazily, so scrollback only pays for photos actually scrolled to.
   */
  imageRef?: string;
  /** For thinking blocks: the text is a progress update written for the user. */
  progressUpdate?: true;
  /**
   * Live stream only: the length of `streamText` when this block arrived, so
   * `buildStreamEntry` can put text written before a tool call ahead of it.
   */
  streamTextOffset?: number;
}

/**
 * An image attachment sent with a chat message, addressable by numeric id
 * via `[imageN]` tokens in the text.
 */
export interface ChatImageAttachment {
  id: number;
  mimeType: string;
  /** Raw base64 data (no data: URL prefix) */
  dataBase64: string;
  /**
   * Box-relative path of the uploaded ORIGINAL file (`_tmp/…`), when its
   * upload landed. `dataBase64` is the reduced inline copy; this is the file
   * the message's `<attachments>` block lists as `[image#N]: <path>`. It
   * travels on the emission and the native bridge, not in the `/chat/send`
   * body: the path reaches the agent through the message text.
   */
  path?: string;
}

export interface SessionEntry {
  uuid: string;
  type: "user" | "assistant" | "compaction" | "interrupted";
  timestamp: string;
  content: SessionContentBlock[];
  /** Display name of the sender (for user messages in multi-user chat) */
  user?: string;
  /** Email of the sender (for identity matching across devices) */
  userEmail?: string;
  /**
   * Client-only flag: this entry was queued because the agent was busy
   * and hasn't yet been confirmed by the server as delivered. Rendered
   * with a "sending" indicator. The client entry is replaced when server
   * history catches up (see reconcilePending in chatMachine).
   */
  pending?: boolean;
  /**
   * Client-only UUID baseline captured when an optimistic entry is created.
   * Reconciliation only treats server entries absent from this baseline as a
   * possible durable echo, so an older identical message cannot confirm a new
   * send. Kept on the entry so later snapshots retain the original baseline.
   */
  reconcileKnownUuids?: string[];
  /**
   * Client-only: transcript turns that echoed sends made before this one but
   * written after its baseline was taken. Placement only (`placePending` in
   * chatMachine); kept apart from the baseline, which would stop a merged
   * queued turn from confirming this send too.
   */
  sentAfterEchoes?: string[];
  /**
   * Client-only, on an undelivered entry: transcript turns a later send not
   * marked undelivered already retired against. Matching only; placement
   * never reads it, so the bubble stays where it was sent.
   */
  claimedEchoes?: string[];
  /** The client's id for the send, on the box's record of an accepted message (`chat.bootstrap`'s `pending`). */
  messageId?: string;
  /** The box accepted this message and the agent will never receive it (a queue dropped by a restart). */
  undelivered?: true;
  /** The send carried images, whose bytes the box's record does not keep. */
  hadImages?: true;
  /** A delivered task notice: when the CLI first queued it, if earlier records show it. */
  taskNoticeQueuedAt?: string;
  /**
   * Client-only: the box refused this queued send, so it recorded nothing.
   * Discarding it is local; there is no marker on the box to discard.
   */
  sendRefused?: true;
}

/** A client-created entry tracked until authoritative history echoes it. */
export type PendingSessionEntry = SessionEntry & { reconcileKnownUuids: string[] };

export interface ChatStatus {
  sessionId: string | null;
  running: boolean;
  busy: boolean;
  /** The model in force — what a live run is using, else what the next one would. */
  model: string | null;
  /** Whether `model` is this chat's own pick, the box default, or neither. */
  source: "explicit" | "default" | "none";
  /** The box default as this chat's engine runs it. */
  boxDefault: string | null;
  /** What a restart would switch this chat to, when that differs from `model`. */
  pendingModel: string | null;
  engine: ChatAgentEngine | null;
  /** Engines this box may start a new chat on, and the one it defaults to. */
  enabledEngines: ChatAgentEngine[];
  boxEngine: ChatAgentEngine;
  /** A usable `glm` key exists for this box — gates the picker's GLM rows. */
  glmAvailable: boolean;
  /** Owner-added OpenRouter models; empty when the box has no usable key. */
  addedModels: AddedModel[];
}

export async function getChatStatus(params: { sessionId: string | null }): Promise<ChatStatus> {
  const status = await trpcClient.chat.status.query({ session: params.sessionId ?? undefined });
  return { ...status, engine: parseChatAgentEngine(status.engine) };
}

/** Pin the box default — the model every chat that has not chosen follows. */
export async function setDefaultChatModel(params: { model: string | null }): Promise<{ ok: boolean; model: string | null; commitWarning: string | null }> {
  return trpcClient.chat.setDefaultModel.mutate({ model: params.model });
}

export async function setChatModel(params: { sessionId: string; model: string | null }): Promise<{ ok: boolean; model: string | null }> {
  return trpcClient.chat.setModel.mutate({ session: params.sessionId, model: params.model });
}

export async function getChatFeatures(params: { sessionId: string }): Promise<{ features: Record<string, string> }> {
  return trpcClient.chat.features.query({ session: params.sessionId });
}

export async function getNewChatFeatures(params: { contextDir: string | null }): Promise<Record<string, string>> {
  return trpcClient.chat.newFeatures.query(params);
}

export async function setChatFeature(params: { sessionId: string; feature: string; value: string }): Promise<{ ok: boolean; features: Record<string, string> }> {
  return trpcClient.chat.setFeature.mutate({ session: params.sessionId, feature: params.feature, value: params.value });
}

/**
 * How much of a transcript to ask for. Mirrors the server's discriminated
 * input (`chat-session-procedures.ts`): a tail window for the live chat, a
 * page window for "load older". There is no unbounded shape — the server
 * retains only what the slice names.
 */
export type HistorySlice =
  | { mode: "tail"; tail: number; minRealUserMessages?: number }
  | { mode: "page"; offset: number; limit: number };

export async function getChatHistory(params: { sessionId: string; slice: HistorySlice }): Promise<{ sessionId: string | null; entries: SessionEntry[]; total: number }> {
  return trpcClient.chat.history.query({
    session: params.sessionId,
    slice: params.slice,
  });
}

export interface ChatSessionInfo {
  sessionId: string;
  source: string;
  label: string;
  lastUsedAt: string;
  isActive: boolean;
  /** Landmark the session is bound to; "" for root/legacy-unbound. */
  contextDir: string;
  /** That landmark's display label ("Root" for the box root). */
  landmarkLabel: string;
  /** The boxholder's close mark — done chats sort below live ones. */
  done: boolean;
}

/**
 * A chat that is now only a card: its transcript is not on this machine, so it
 * has no `/chat?session=` to open and no last-used time left to report.
 */
export interface DeadChatInfo {
  sessionId: string;
  label: string;
  /** Box-relative path of the husk card — this row's only destination. */
  huskPath: string;
  transcript: TranscriptState;
}

export async function getChatSessions(): Promise<{ sessions: ChatSessionInfo[]; dead: DeadChatInfo[] }> {
  return trpcClient.chat.sessions.query();
}

/**
 * One session's display identity for the session menu: its label (as the chip
 * shows it) and whether the boxholder has marked it done — null when the chat
 * has no card yet, so there is nothing to mark. The menu knows nothing else
 * about the session, so this is all it asks.
 */
export async function getChatSessionIdentity(sessionId: string): Promise<{ label: string | null; done: boolean | null }> {
  return trpcClient.chat.label.query({ session: sessionId });
}

/** Set or clear the boxholder's done mark on a chat's husk. */
export async function markChatDone(sessionId: string, done: boolean): Promise<void> {
  await trpcClient.chat.markDone.mutate({ sessionId, done });
}

/** One search result row: a chat, its best-matching chunk, and the anchor to open it at. */
export interface ChatSearchHitInfo {
  sessionId: string;
  /** Entry uuid of the matched chunk — `/chat?session=<id>&m=<anchor>` lands there. */
  anchor: string;
  title: string;
  snippet: string;
  /** ISO timestamp of the matched chunk. */
  created: string;
  score: number;
}

/**
 * Full-text search over this box's chat transcripts (`chat.search`). The
 * server indexes dialogue text only; nothing here embeds or leaves the box.
 */
export async function searchChatTranscripts(params: { query: string; limit?: number }): Promise<{
  results: ChatSearchHitInfo[];
  total: number;
  truncated: boolean;
  warnings: string[];
  stale: boolean;
}> {
  return trpcClient.chat.search.query({
    query: params.query,
    ...(params.limit === undefined ? {} : { limit: params.limit }),
  });
}

export async function interruptChat(params: { sessionId: string }): Promise<{ ok: boolean }> {
  return trpcClient.chat.interrupt.mutate({ session: params.sessionId });
}

/**
 * Kill the chat subprocess without resetting the session id. Queued
 * messages drain into the fresh subprocess automatically. Use this to
 * unstick a wedged chat.
 */
export async function restartChatSubprocess(params: { sessionId: string }): Promise<{ ok: boolean }> {
  return trpcClient.chat.restart.mutate({ session: params.sessionId });
}

/**
 * Server response shape of POST /api/chat/send — the turn either starts (a
 * `turnId` to subscribe to), or is `queued`/`deduplicated` (see
 * routes/chat-send-routes.ts). All three keys are mutually-exclusive optionals.
 */
const chatTurnStartSchema = z.object({
  turnId: z.string().optional(),
  queued: z.boolean().optional(),
  deduplicated: z.boolean().optional(),
});

/** Outcome of starting a chat turn — see {@link startChatTurn}. */
export interface ChatTurnStart {
  /** Server-minted id to subscribe to (events.turnStream) for the output.
   *  Absent when the send was queued or deduplicated (no new stream). */
  turnId?: string;
  /** The agent was busy; the message was queued and will surface via refresh. */
  queued?: boolean;
  /** This messageId was already processed; the turn is already done. */
  deduplicated?: boolean;
}

/**
 * Start a chat turn. POSTs the message and returns immediately with a `turnId`
 * (or `queued`/`deduplicated`). The turn's output is delivered separately over
 * the `events.turnStream` subscription, keyed by that turnId — so a dropped
 * connection resumes the stream instead of losing it.
 *
 * Retries once on network failure with a stable messageId to prevent dup turns.
 */
/**
 * The box refused the send and recorded nothing: a 4xx from the route, or a
 * 503 from the box's admission gate or the hub (closed for maintenance, or not
 * running). `/chat/send` itself never answers 503, so the same message id is
 * safe to send again and the target conversation gained nothing from it.
 */
export class ChatSendRejectedError extends RequestError {
  constructor(message: string) { super(message); this.name = "ChatSendRejectedError"; }
}

class ConversationStartupPendingError extends Error {
  constructor() { super("Waiting for conversation — retry this send"); this.name = "ConversationStartupPendingError"; }
}

const sendFailureBodySchema = z.object({ error: z.string().optional(), message: z.string().optional() });

/**
 * A failed send: 4xx and 503 are refusals before acceptance; anything else may
 * have reached the box. After an attempt whose outcome is unknown (a network
 * failure), no answer to the retry is a refusal: the first attempt may have
 * been recorded, and a restart since can make the retry fail (a 410 for a
 * reservation the restart forgot) before deduplication sees it.
 */
async function rejectSend(response: Response, opts: { startup: boolean | undefined; earlierAttemptUncertain: boolean }): Promise<never> {
  if (response.status === 404 && opts.startup === true) throw new ConversationStartupPendingError();
  const parsed = sendFailureBodySchema.safeParse(await response.json().catch(() => null));
  const body = parsed.success ? parsed.data : {};
  // The hub's 503 carries a code in `error` and the sentence in `message`.
  const reason = (response.status === 503 ? body.message : undefined) || body.error || response.statusText || "Chat send failed";
  const refused = !opts.earlierAttemptUncertain && ((response.status >= 400 && response.status < 500) || response.status === 503);
  if (refused) throw new ChatSendRejectedError(reason);
  throw new RequestError(reason);
}

/** Closed for maintenance with a known reopening: wait it out once, and say so. */
async function waitOutMaintenance(messageId: string, response: Response): Promise<boolean> {
  const delayMs = maintenanceRetryDelayMs(response.headers.get("Retry-After"));
  if (delayMs === null) return false;
  recordChatSendEvent(messageId, { event: "post-retry-scheduled", detail: { reasonKind: "maintenance", delayMs } });
  await new Promise<void>((resolve) => startAwakeTimeout({ timeoutMs: delayMs, periodMs: Math.min(1_000, delayMs), onTimeout: () => resolve() }));
  return true;
}

/** The page can make a request that will reach the box: shown, and online. */
function pageCanSend(): boolean {
  return document.visibilityState === "visible" && navigator.onLine;
}

/**
 * Resolve once {@link pageCanSend}. A phone suspends a hidden page and drops
 * its connections, so a retry sent while hidden fails the same way the first
 * attempt did, and the send then reads as failed (2026-12-09).
 */
function untilPageCanSend(): Promise<void> {
  if (pageCanSend()) return Promise.resolve();
  return new Promise((resolve) => {
    const check = (): void => {
      if (!pageCanSend()) return;
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
      resolve();
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
  });
}

export async function startChatTurn(params: {
  startup?: boolean;
  exactSession?: boolean;
  viewContext?: AttentionSnapshot;
  /** Session to send into. Pass `"new"` to start a fresh conversation. */
  session: string;
  message: string;
  /** Stable id used by the backend to dedupe retries. If omitted, one is
   *  generated per call — pass an explicit id to dedupe across separate
   *  callers (e.g. an actor body that runs twice under StrictMode). */
  messageId?: string;
  images?: ChatImageAttachment[];
  /** Box-relative landmark directory to bind a fresh chat to (session "new"). */
  contextDir?: string;
  /** Pre-session chat-feature seeds (session "new"). */
  seedFeatures?: Record<string, string>;
  /**
   * Engine and model chosen for a chat that does not exist yet (session
   * `"new"`). A chat's engine is fixed once it starts, so this is the only
   * send that can carry them.
   */
  engine?: string;
  model?: string;
  /**
   * The page's key for this new conversation (session `"new"`), the same key
   * it put on its activity entries; the box binds it to the session id.
   */
  pendingChat?: string;
} & ChatSendContext): Promise<ChatTurnStart> {
  const { session, message, images, contextDir, seedFeatures, engine, model, pendingChat, openCard } = params;
  const apiBase = getApiBase();
  const messageId = params.messageId ?? newMessageId();
  // What the person just did in a view or figure reaches the box before the
  // message, so it counts toward this turn; a slow box never holds the send past a second.
  await flushActivity(ACTIVITY_FLUSH_MS);

  let attemptNumber = 0;
  let earlierAttemptUncertain = false;
  const attempt = async (): Promise<Response> => {
    attemptNumber++;
    recordChatSendEvent(messageId, { event: "post-issued", detail: { attempt: attemptNumber } });
    const response = await fetch(`${apiBase}/chat/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...mobileAuthHeaders() },
      body: JSON.stringify({
        session,
        ...(params.exactSession !== undefined ? { exactSession: params.exactSession } : {}),
        ...(params.viewContext !== undefined ? { viewContext: params.viewContext } : {}),
        message,
        messageId,
        ...(images && images.length > 0 ? { images } : {}),
        ...(contextDir !== undefined ? { contextDir } : {}),
        ...(seedFeatures !== undefined ? { seedFeatures } : {}),
        ...(engine !== undefined ? { engine } : {}),
        ...(model !== undefined ? { model } : {}),
        ...(pendingChat !== undefined ? { pendingChat } : {}),
        ...(openCard !== undefined ? { openCard } : {}),
        // Ambient, not a caller-supplied field: only the browser can tell the
        // native shell from mobile web, and it is re-read per send because the
        // viewport (and, on an in-app navigation, the shell) can change.
        channel: currentChatChannel(),
      }),
    });
    recordChatSendEvent(messageId, { event: "post-http-response", detail: { attempt: attemptNumber, status: response.status } });

    if (response.status === 404 && params.startup === true && attemptNumber <= 3) {
      const delay = [250, 1000, 3000][attemptNumber - 1] ?? 3000;
      await new Promise<void>((resolve) => startAwakeTimeout({ timeoutMs: delay, periodMs: 50, onTimeout: () => resolve() }));
      return attempt();
    }
    // The refusal came from the admission hook, so nothing was recorded and
    // the same message id is safe to send again.
    if (response.status === 503 && attemptNumber === 1 && await waitOutMaintenance(messageId, response)) return attempt();
    if (!response.ok) await rejectSend(response, { startup: params.startup, earlierAttemptUncertain });

    return response;
  };

  // The body is read inside the retry boundary: a connection that drops after
  // the headers (a page going to the background) rejects the read with the
  // same TypeError as a failed fetch, and the box may have recorded the send.
  // A malformed body is a SyntaxError and is not retried.
  const attemptAndRead = async (): Promise<unknown> => (await attempt()).json();
  let body: unknown;
  try {
    body = await attemptAndRead();
  } catch (err) {
    // Retry once on network errors (not HTTP errors — those already threw above).
    // fetch() and a body read throw TypeError on network failure.
    if (err instanceof TypeError) {
      earlierAttemptUncertain = true;
      recordChatSendEvent(messageId, { event: "post-retry-scheduled", detail: { reasonKind: "network", delayMs: 2000 } });
      console.warn("[chat] Send failed with network error, retrying...", err.message);
      // Wait for the page before and after the pause: it can go back to the
      // background during the pause, and the retry is the only one.
      await untilPageCanSend();
      await new Promise((r) => setTimeout(r, 2000));
      await untilPageCanSend();
      body = await attemptAndRead();
    } else {
      const reason = errorMessage(err);
      recordChatSendEvent(messageId, { event: "post-error", detail: { reasonKind: chatSendReasonKind(reason) } });
      throw err instanceof Error ? err : new RequestError(String(err));
    }
  }

  const parsed = chatTurnStartSchema.safeParse(body);
  if (!parsed.success) {
    recordChatSendEvent(messageId, { event: "post-error", detail: { reasonKind: "malformed-response" } });
    const detail = `Chat send returned a malformed response: ${parsed.error.message}`;
    throw new RequestError(detail);
  }
  return parsed.data;
}
