/**
 * How a new chat with no session id yet keeps an undelivered message: by the
 * message's id, in the tab's start record. The box finds it by that id
 * (`core/chat/session/undelivered-start.ts`).
 */
import type { PendingSessionEntry } from "../../../../api";
import type { ConversationTarget } from "@shared/chat-composer-binding";
import type { ChatEvent, ChatMachineInput } from "../../../../machines/chat-types";
import type { StartRecords } from "./start-records";

type StartTarget = Extract<ConversationTarget, { kind: "start" }>;

/** `chat.startUndelivered`: what the box marks undelivered for the chat that holds this message. */
export type FetchStartUndelivered = (start: Pick<StartTarget, "contextDir" | "engine"> & { messageId: string }) => Promise<PendingSessionEntry[]>;

/**
 * Called once per page and chat. The message is one `given` by the chat this
 * one replaced, or this chat's own first message, which a reloaded page asks
 * the box about. An undelivered one returns the record to `prepared`, as a
 * refusal does, so the next send may start the chat.
 */
export function holdUndelivered(chat: {
  actor: { send: (event: ChatEvent) => void };
  target: StartTarget;
  given: ChatMachineInput["initial"];
  starts: StartRecords;
  fetchStartUndelivered: FetchStartUndelivered | undefined;
}): void {
  const { actor, target, given, starts, fetchStartUndelivered } = chat;
  const id = target.clientConversationId;
  const prepare = (firstEmissionId: string): void => {
    try { starts.put(id, { target, firstEmissionId, state: "prepared" }); }
    catch (error) { console.warn("[chat] this chat's undelivered message will not be found after a reload:", error); }
  };
  const record = starts.get(id);
  if (record === undefined) {
    const messageId = given?.status === "loaded" ? given.pending.find((message) => message.undelivered === true)?.messageId : undefined;
    if (messageId !== undefined) prepare(messageId);
    return;
  }
  if (fetchStartUndelivered === undefined || (record.state !== "accepted" && record.state !== "prepared")) return;
  const { firstEmissionId } = record;
  fetchStartUndelivered({ messageId: firstEmissionId, contextDir: target.contextDir, engine: target.engine }).then((accepted) => {
    if (accepted.length === 0) return;
    actor.send({ type: "ACCEPTED_REFETCHED", accepted });
    if (starts.get(id)?.state === "accepted") prepare(firstEmissionId);
  }, (error: unknown) => { console.warn("[chat] could not ask what became of this chat's first message:", error); });
}
