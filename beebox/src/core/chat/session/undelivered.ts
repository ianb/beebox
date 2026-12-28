/**
 * Accepted chat messages the agent never received, and the ones the person
 * then removed.
 *
 * `ChatSession.stop()` drops whatever is still queued; the route layer records
 * each dropped message the client can name as `chat-user-message-undelivered`
 * (`webapp/routes/chat/register.ts`). A person who removes one records
 * `chat-user-message-discarded`. Neither deletes the accepted row: the bus
 * keeps all three, and `readAcceptedMessages` reads them together
 * (`plan:chat-not-delivered`).
 *
 * Markers are keyed by message id, which the client coins once per send. The
 * newest marker's session is the chat the message shows in: `adoptUndelivered`
 * marks a message again to move it to another chat.
 */

import type { EventBus } from "../../event-bus/core.js";

/**
 * How many recent markers of each kind to consider. Matches the accepted-row
 * scan (`ACCEPTED_SCAN_LIMIT` in `accepted-messages.ts`): each marked message
 * has at most one marker of each kind, so a message still inside that scan has
 * its markers inside this one.
 */
const MARKER_SCAN_LIMIT = 50;

/** How many recent accepted messages and finished turns `adoptUndelivered` considers. */
export const ADOPT_SCAN_LIMIT = 50;

/** The newest undelivered marker's session by message id, and the discarded message ids. */
export interface DropMarks {
  undelivered: Map<string, string | null>;
  discarded: Set<string>;
}

export function readDropMarks(eventBus: EventBus): DropMarks {
  const undelivered = new Map<string, string | null>();
  for (const event of eventBus.readRecent({ event: "chat-user-message-undelivered", limit: MARKER_SCAN_LIMIT })) {
    if (event.event === "unknown") continue;
    undelivered.set(event.data.messageId, event.data.sessionId);
  }
  const discarded = new Set<string>();
  for (const event of eventBus.readRecent({ event: "chat-user-message-discarded", limit: MARKER_SCAN_LIMIT })) {
    if (event.event === "unknown") continue;
    discarded.add(event.data.messageId);
  }
  return { undelivered, discarded };
}

/**
 * Record that the person removed an undelivered message. Fails closed: with no
 * undelivered marker for this message in this session, nothing is recorded and
 * the answer is `"not-found"`, so a discard cannot hide a delivered message. A
 * marker with no session (dropped before the engine assigned an id) matches any
 * session, since the page asking has since learned the id. A second discard of
 * the same message records nothing more. A chat the message has moved on from
 * may still discard it: its page sent it again, or removed it, before it knew.
 */
export function discardUndelivered(
  eventBus: EventBus,
  { sessionId, messageId, now }: { sessionId: string | null; messageId: string; now: Date },
): "discarded" | "not-found" {
  const marks = readDropMarks(eventBus);
  const markedSession = marks.undelivered.get(messageId);
  if (markedSession === undefined) return "not-found";
  const markedHere = markedSession === null || markedSession === sessionId
    || eventBus.readRecent({ event: "chat-user-message-undelivered", limit: MARKER_SCAN_LIMIT })
      .some((event) => event.event !== "unknown" && event.data.messageId === messageId && event.data.sessionId === sessionId);
  if (!markedHere) return "not-found";
  if (marks.discarded.has(messageId)) return "discarded";
  // Named after the chat that shows the message now, so an open page of it drops its copy.
  eventBus.emit("chat-user-message-discarded", { sessionId: markedSession ?? sessionId, messageId, timestamp: now.toISOString() });
  return "discarded";
}

/**
 * Move the messages that never reached the agent in chat `from` to `to`, the
 * new chat that replaced it, by marking each undelivered there. Returns the
 * message ids it moved. `to` is null for a new chat with no session id yet
 * (Codex names its own); that page keeps a message id to ask by
 * (`./undelivered-start.ts`).
 *
 * The case is a new chat's first message, accepted just before the box
 * restarted. It went straight to the starting run, so `stop()` found no queue
 * to mark, and the chat has no transcript to open. The caller must have checked
 * that: `from` has no transcript, live run or reservation.
 *
 * A chat that finished a turn did have a transcript, so its unmarked messages
 * were delivered and the transcript was removed since (a deleted chat). Only
 * the viewer's own messages move. A message `from` accepted is moved again from
 * wherever it went before, so a load that was superseded, or a chat closed
 * before the person acted, does not strand it.
 */
export function adoptUndelivered(
  eventBus: EventBus,
  { from, to, viewerEmail, now }: { from: string; to: string | null; viewerEmail: string | null; now: Date },
): string[] {
  const moved: string[] = [];
  const marks = readDropMarks(eventBus);
  const finishedTurn = eventBus.readRecent({ event: "chat-complete", limit: ADOPT_SCAN_LIMIT })
    .some((event) => event.event !== "unknown" && event.data.sessionId === from);
  for (const event of eventBus.readRecent({ event: "chat-user-message", limit: ADOPT_SCAN_LIMIT })) {
    if (event.event === "unknown") continue;
    const { sessionId, messageId, user } = event.data;
    if (messageId === undefined || marks.discarded.has(messageId)) continue;
    if (sessionId !== from && marks.undelivered.get(messageId) !== from) continue;
    if (finishedTurn && !marks.undelivered.has(messageId)) continue;
    if (user !== null && user.email !== viewerEmail) continue;
    eventBus.emit("chat-user-message-undelivered", { sessionId: to, messageId, timestamp: now.toISOString() });
    moved.push(messageId);
  }
  return moved;
}
