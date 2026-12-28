/**
 * What the chat page does with messages the agent never got.
 *
 * `chat.discardUndelivered` — the person removes a message the box accepted
 * and then dropped before the agent received it (`plan:chat-not-delivered`).
 *
 * Records a discard marker; the accepted row stays on the bus. Refused with
 * NOT_FOUND unless an undelivered marker exists for the message, so a discard
 * cannot hide a message the agent did receive (`core/chat/session/undelivered.ts`).
 *
 * `chat.adoptUndelivered` — a chat that cannot be opened was replaced by a new
 * one; its messages the agent never got move there.
 *
 * `chat.startUndelivered` — a new chat with no session id yet asks what became
 * of the first message the box accepted for it.
 */

import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { publicProcedure } from "../../procedures.js";
import { adoptUndelivered, discardUndelivered } from "../../../../core/chat/session/undelivered.js";
import { readAcceptedMessages, type AcceptedMessage } from "../../../../core/chat/session/accepted-messages.js";
import { markLostStart, undeliveredOfStart } from "../../../../core/chat/session/undelivered-start.js";
import { AGENT_ENGINES } from "../../../../shared/agent-models.js";
import { resolveSessionAvailability } from "../../../../core/chat/session/availability.js";
import { getChatRuntime } from "../../../chat-runtime.js";

export const chatUndeliveredProcedures = {
  discardUndelivered: publicProcedure
    .input(z.object({ sessionId: z.string().min(1).nullable(), messageId: z.string().min(1) }))
    .mutation(({ input, ctx }): { ok: true } => {
      const outcome = discardUndelivered(ctx.eventBus, { ...input, now: new Date() });
      if (outcome === "not-found") {
        throw new TRPCError({ code: "NOT_FOUND", message: "This message is not marked as undelivered" });
      }
      return { ok: true };
    }),

  /**
   * Move what the agent never got in chat `from` to `to`, and answer with it as
   * the new chat shows it. Nothing moves while `from` can still be opened: a
   * chat that is only starting has a reservation or a live run. `to` is null
   * for a new chat with no session id yet.
   */
  adoptUndelivered: publicProcedure
    .input(z.object({ from: z.string().min(1), to: z.string().min(1).nullable() }))
    .mutation(async ({ input: { from, to }, ctx }): Promise<{ pending: AcceptedMessage[] }> => {
      const runtime = getChatRuntime(ctx.boxRoot);
      if (runtime === undefined) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Chat runtime not initialized for this box" });
      }
      const availability = await resolveSessionAvailability({ boxRoot: ctx.boxRoot, sessionId: from, registry: runtime.registry });
      if (availability.kind !== "unavailable" || availability.reason !== "missing-local-transcript") return { pending: [] };
      const viewerEmail = ctx.user?.email ?? null;
      const now = new Date();
      const moved = adoptUndelivered(ctx.eventBus, { from, to, viewerEmail, now });
      const messageIds = to === null ? new Set(moved) : undefined;
      return { pending: readAcceptedMessages(ctx.eventBus, { sessionId: to, messageIds, now, viewerEmail, history: [] }) };
    }),

  /**
   * The undelivered messages a new chat without a session id holds, found by
   * the first message its page sent or was given. A first message lost to a
   * restart is marked here; one still starting, or in a thread, is not.
   */
  startUndelivered: publicProcedure
    .input(z.object({ messageId: z.string().min(1), contextDir: z.string(), engine: z.enum(AGENT_ENGINES) }))
    .mutation(async ({ input: { messageId, contextDir, engine }, ctx }): Promise<{ pending: AcceptedMessage[] }> => {
      const runtime = getChatRuntime(ctx.boxRoot);
      if (runtime === undefined) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Chat runtime not initialized for this box" });
      }
      const viewerEmail = ctx.user?.email ?? null;
      const now = new Date();
      await markLostStart(ctx.boxRoot, { eventBus: ctx.eventBus, messageId, contextDir, engine, viewerEmail, runsSince: runtime.registry.openedAt, now });
      const messageIds = undeliveredOfStart(ctx.eventBus, messageId);
      return { pending: readAcceptedMessages(ctx.eventBus, { sessionId: null, messageIds, now, viewerEmail, history: [] }) };
    }),
};
