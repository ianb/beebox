/**
 * The undelivered messages of a new chat that has no session id yet.
 *
 * Codex names its own threads, so such a chat's first message is accepted with
 * no session, and only the page that sent it can say which chat it was for: it
 * keeps the first message's id (`start-records.ts` in the frontend). The page
 * asks by that id, and a marker with a null session means "in the new chat
 * whose page holds this id".
 */

import type { AgentEngine } from "../../../shared/agent-models.js";
import type { EventBus } from "../../event-bus/core.js";
import { IMAGE_TOKEN_RE } from "./accepted-messages.js";
import { listCodexThreadMetadata } from "./codex-transcript/core.js";
import { resolveRecordedChatEngine } from "./engine.js";
import { SESSION_STORES } from "./native-store.js";
import { containedSessionCwd } from "./transcript-paths.js";
import { ADOPT_SCAN_LIMIT, readDropMarks } from "./undelivered.js";

/** A thread's opening entries: its first message is among them. */
const OPENING = { mode: "page", offset: 0, limit: 20 } as const;

function acceptedRows(eventBus: EventBus) {
  return eventBus.readRecent({ event: "chat-user-message", limit: ADOPT_SCAN_LIMIT })
    .flatMap((event) => (event.event === "unknown" ? [] : [{ eventId: event.id, ...event.data }]));
}

/**
 * The message ids the new chat holding `messageId` shows as undelivered: that
 * message, and those that moved with it from the same replaced chat. One that
 * has since moved to a chat with a session is that chat's.
 */
export function undeliveredOfStart(eventBus: EventBus, messageId: string): Set<string> {
  const { undelivered } = readDropMarks(eventBus);
  const rows = acceptedRows(eventBus);
  const from = rows.find((row) => row.messageId === messageId)?.sessionId ?? null;
  return new Set(rows.flatMap((row) => {
    if (row.messageId === undefined || undelivered.get(row.messageId) !== null) return [];
    return row.messageId === messageId || (from !== null && row.sessionId === from) ? [row.messageId] : [];
  }));
}

/** Text as both records hold it: a transcript drops image tokens and splits the text around them. */
function squash(text: string): string {
  return text.replace(IMAGE_TOKEN_RE, "").replace(/\s+/g, "");
}

/**
 * Whether a thread may hold a first message accepted at `acceptedAt`. Codex's
 * index lists a thread once a message is written to it, so it also covers a
 * thread whose id the box never recorded. The assigned ids cover a thread the
 * index lacks: one that is gone after a finished turn did have its message.
 */
async function reachedThread(
  boxRoot: string,
  { eventBus, eventId, message, acceptedAt, contextDir }: { eventBus: EventBus; eventId: number; message: string; acceptedAt: number; contextDir: string },
): Promise<boolean> {
  const finished = new Set(eventBus.readRecent({ event: "chat-complete", limit: ADOPT_SCAN_LIMIT })
    .flatMap((event) => (event.event === "unknown" ? [] : [event.data.sessionId])));
  const candidates = new Set(eventBus.readRecent({ event: "chat-session-assigned", limit: ADOPT_SCAN_LIMIT })
    .flatMap((event) => (event.event === "unknown" || event.id < eventId ? [] : [event.data.sessionId])));
  const indexed = await listCodexThreadMetadata(boxRoot, { cwds: [containedSessionCwd(boxRoot, contextDir)], expectedIds: [], repair: false });
  // Codex dates a thread in whole seconds.
  for (const thread of indexed.values()) if (thread.updatedAt.getTime() + 1000 > acceptedAt) candidates.add(thread.id);
  const sent = squash(message);
  for (const sessionId of candidates) {
    const engine = await resolveRecordedChatEngine(boxRoot, { sessionId }) ?? "codex";
    const history = await SESSION_STORES[engine].readHistory(boxRoot, { sessionId, slice: OPENING });
    if (history === null) {
      if (finished.has(sessionId)) return true;
      continue;
    }
    if (history.entries.some((entry) => entry.type === "user" && squash(entry.content.map((block) => block.text ?? "").join("")).includes(sent))) return true;
  }
  return false;
}

/**
 * Mark a new Codex chat's first message undelivered when it was lost: accepted
 * before `runsSince`, when this process began holding runs, so no run is still
 * starting with it, and in no thread. Anything short of that proof marks
 * nothing, and a Codex that cannot be asked throws. Other engines' starts are
 * not checked.
 */
export async function markLostStart(
  boxRoot: string,
  { eventBus, messageId, contextDir, engine, viewerEmail, runsSince, now }: {
    eventBus: EventBus; messageId: string; contextDir: string; engine: AgentEngine; viewerEmail: string | null; runsSince: number; now: Date;
  },
): Promise<void> {
  const row = acceptedRows(eventBus).find((candidate) => candidate.messageId === messageId);
  if (engine !== "codex" || row === undefined || row.sessionId !== null) return;
  if (row.user !== null && row.user.email !== viewerEmail) return;
  if (readDropMarks(eventBus).undelivered.has(messageId)) return;
  const acceptedAt = Date.parse(row.timestamp);
  if (!(acceptedAt < runsSince)) return;
  if (await reachedThread(boxRoot, { eventBus, eventId: row.eventId, message: row.message, acceptedAt, contextDir })) return;
  eventBus.emit("chat-user-message-undelivered", { sessionId: null, messageId, timestamp: now.toISOString() });
}
