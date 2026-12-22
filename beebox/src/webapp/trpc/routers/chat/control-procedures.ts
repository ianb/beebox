/**
 * Chat session **control** procedures — the ones that need the live per-box
 * `ChatSessionRegistry` / `ChatScheduleManager`, reached via the boxRoot-keyed
 * `getChatRuntime` accessor (see webapp/chat-runtime.ts). Spread into the chat
 * router so paths stay `trpc.chat.status` etc. Mirrors the former raw handlers
 * (previously `routes/chat-session-routes.ts`, now removed).
 */

import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { ownerProcedure, publicProcedure } from "../../procedures.js";
import { getChatRuntime, type ChatRuntime } from "../../../chat-runtime.js";
import { chatModelFileForSession, loadCurrentModel } from "../../../../core/chat/session/state.js";
import { boxDefaultModel, liveModelState, resolveEffectiveModel, type ModelSource } from "../../../../core/model-policy.js";
import { PiDefaultModelRequiredError, updateBoxConfigFields } from "../../../box-config-write.js";
import { resolveChatEngine, resolveRecordedChatEngine } from "../../../../core/chat/session/engine.js";
import { glmKeyUsable } from "../../../../core/glm-key.js";
import { loadAddedModels, loadAgentEngine, loadBoxModel, loadEnabledEngines, type AgentEngine } from "../../../../core/box/config.js";
import { AGENT_ENGINES } from "../../../../shared/agent-models.js";
import { isChatModelAllowed, type AddedModel } from "../../../../shared/chat-models.js";
import { normalizeModelId } from "../../../../shared/model-ids.js";
import { openRouterKeyUsable } from "../../../../core/openrouter.js";
import { deleteChatSession, ChatSessionNotFoundError, SessionStorageContextMismatchError } from "../../../../core/chat/session/delete/apply/core.js";
import { commitChatHusk, setChatHuskStatus } from "../../../../core/chat/husk.js";
import { sdkSessionIdSchema } from "../../../../core/chat/session/id.js";
import { archiveChatSession } from "../../../../core/chat/session/archive.js";
import { SessionDeletingError, END_CAUSES } from "../../../../core/chat/session/registry/core.js";
import { LockHeldError } from "../../../../core/chat/review/lock.js";
import { resolveSessionAvailability } from "../../../../core/chat/session/availability.js";
import type { ReserveResult } from "../../../../core/chat/session/reserve.js";
import { seedFeaturesForNewChat } from "../../../../core/landmark/features.js";
import { boxRelativePathSchema } from "../../../../core/landmark/nearest.js";

/**
 * A chat model choice from a client, carried forward to its current ID. A tab
 * opened before a model bump still holds the retired ID in its picker state or
 * a saved reservation; checking that raw ID against today's menu would refuse it.
 */
const chatModelIdSchema = z.string().transform(normalizeModelId);

function requireRuntime(boxRoot: string): ChatRuntime {
  const runtime = getChatRuntime(boxRoot);
  if (!runtime) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Chat runtime not initialized for this box",
    });
  }
  return runtime;
}

/**
 * The engine a control mutation may act on, or a 404.
 *
 * A control changes a setting on a conversation that exists. `getOrCreate`
 * below builds a session object for ANY id, so without this an id the box has
 * no record of gets registered by the toggle itself — and a registered id used
 * to read as resumable, so the next send resumed a conversation that never
 * existed on whichever engine the box happened to default to. The guessed
 * engine also decided which model list the request was validated against.
 *
 * A reservation IS a record, so a coined chat toggling settings before its
 * first message still works — which is the case the feature-persistence path
 * documents as its reason for existing, and the case this must not break.
 */
async function requireRecordedEngine(boxRoot: string, sessionId: string): Promise<AgentEngine> {
  const engine = await resolveRecordedChatEngine(boxRoot, { sessionId });
  if (engine === null) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: `This box has no record of chat session ${sessionId}.`,
    });
  }
  return engine;
}

export interface ChatSessionStatus {
  sessionId: string | null;
  running: boolean;
  busy: boolean;
  /** The model in force: what a live subprocess is running, else what it would resolve to. */
  model: string | null;
  /** Whether `model` came from this chat's own pick, the box default, or neither. */
  source: ModelSource;
  /** The box's pinned model as this chat's engine can run it. */
  boxDefault: string | null;
  /**
   * The model this chat would use if it restarted now — non-null only when
   * that differs from what its live subprocess is running, which happens when
   * the box default changed under a warm chat.
   */
  pendingModel: string | null;
  /** This chat's engine — recorded at its birth, and never changed after. */
  engine: AgentEngine;
  /** Engines this box may offer a NEW chat, and which of them it defaults to. */
  enabledEngines: AgentEngine[];
  boxEngine: AgentEngine;
  /** A usable `glm` key exists for this box — gates the picker's GLM rows. */
  glmAvailable: boolean;
  /**
   * The OpenRouter models the owner added in admin, or none when the box has
   * no usable `openrouter` key — rows whose every run would refuse are noise.
   * A courtesy like `glmAvailable`; the spawn is the gate.
   */
  addedModels: AddedModel[];
}

/**
 * A session's live status (running/busy/model), or the idle shape when there
 * is no session id or the id isn't live. Shared by `chat.status` and
 * `chat.bootstrap`.
 *
 * The reported model is the one actually in force, never the one that will
 * apply later: a warm chat that follows a box default which has since changed
 * reports the model its subprocess is running, and names the newer one in
 * `pendingModel` (engineering-principles.md 13).
 */
export async function readSessionStatus(boxRoot: string, sessionId: string | null): Promise<ChatSessionStatus> {
  const { registry } = requireRuntime(boxRoot);
  const engine = await resolveChatEngine(boxRoot, { sessionId });
  const pinned = await loadBoxModel(boxRoot);
  const added = await loadAddedModels(boxRoot);
  const boxDefault = boxDefaultModel(engine, { pinned, added });
  const target = sessionId === null ? undefined : registry.get(sessionId);
  // An evicted session is not in the registry, so its choice comes off disk —
  // the same value it would load back with.
  const state = target?.modelState()
    ?? { explicit: sessionId === null ? null : loadCurrentModel(boxRoot, chatModelFileForSession(sessionId)), resolved: null };
  const wouldUse = resolveEffectiveModel(
    { engine, pinned, added },
    state.explicit === null ? { kind: "follow" } : { kind: "explicit", model: state.explicit },
  );
  const running = target?.isRunning() ?? false;
  // `source` describes the model this call REPORTS, which for a live session is
  // the one its subprocess is running — not the one a restart would pick. The
  // two diverge whenever the box default or this chat's pick changed under a
  // warm session, and `pendingModel` is where that shows up.
  const live = liveModelState(state);
  return {
    sessionId: target?.getSessionId() ?? sessionId,
    running,
    busy: target?.isBusy() ?? false,
    model: running ? live.model : wouldUse.model,
    source: running ? live.source : wouldUse.source,
    boxDefault,
    pendingModel: running && live.model !== wouldUse.model ? wouldUse.model : null,
    engine,
    enabledEngines: await loadEnabledEngines(boxRoot),
    boxEngine: await loadAgentEngine(boxRoot),
    glmAvailable: await glmKeyUsable(boxRoot),
    addedModels: added.length > 0 && (await openRouterKeyUsable(boxRoot)) ? added : [],
  };
}

export const chatControlProcedures = {
  newFeatures: publicProcedure
    .input(z.object({
      contextDir: boxRelativePathSchema.nullable(),
    }))
    .query(({ input, ctx }) => seedFeaturesForNewChat({ boxRoot: ctx.boxRoot, contextDir: input.contextDir })),
  deleteSession: ownerProcedure.input(z.object({ sessionId: sdkSessionIdSchema })).mutation(async ({ input, ctx }) => {
    const runtime = requireRuntime(ctx.boxRoot);
    try {
      return await deleteChatSession({
        boxRoot: ctx.boxRoot,
        sessionId: input.sessionId,
        runtime,
      });
    } catch (error) {
      if (error instanceof ChatSessionNotFoundError) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Conversation not found",
        });
      }
      if (error instanceof SessionStorageContextMismatchError) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "The chat card and local transcript index disagree. No files were deleted.",
        });
      }
      if (error instanceof SessionDeletingError || error instanceof LockHeldError) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "Conversation cleanup is already in progress",
        });
      }
      console.error("chat-delete: mutation failed", {
        sessionId: input.sessionId,
        error,
      });
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Could not delete the conversation",
      });
    }
  }),

  /**
   * File a dead chat's card away under `_content/chat/archive/`.
   *
   * Beside `deleteSession` because it is the same decision made differently:
   * one removes the conversation, the other only stops listing it. Nothing is
   * deleted here, so a failure is reported as an error rather than as a
   * cleanup-required state — there is no half-done to recover from.
   */
  archive: ownerProcedure.input(z.object({ sessionId: sdkSessionIdSchema })).mutation(async ({ input, ctx }) => {
    try {
      const { registry, scheduleManager } = requireRuntime(ctx.boxRoot);
      const result = await archiveChatSession({ boxRoot: ctx.boxRoot, sessionId: input.sessionId, registry });
      // An archived chat has ended, so its check-ins end with it. A leftover
      // entry would stay silent anyway: the fire refuses a chat it cannot resume.
      if (result.status === "archived") await scheduleManager.detachForSession(input.sessionId);
      return result;
    } catch (error) {
      if (error instanceof LockHeldError) {
        throw new TRPCError({ code: "CONFLICT", message: "Chat review is running; try again in a moment" });
      }
      console.error("chat-archive: mutation failed", { sessionId: input.sessionId, error });
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not archive the conversation" });
    }
  }),

  /**
   * Set or clear the boxholder's close mark on a chat (`done: true` on its
   * husk). Beside `archive` as the lighter decision: nothing moves, the chat
   * stays resumable — it only sorts below live ones in the lists.
   */
  markDone: ownerProcedure.input(z.object({ sessionId: sdkSessionIdSchema, done: z.boolean() })).mutation(async ({ input, ctx }) => {
    try {
      const huskPath = await setChatHuskStatus(ctx.boxRoot, { sessionId: input.sessionId, done: input.done });
      if (huskPath === null) {
        throw new TRPCError({ code: "NOT_FOUND", message: "This chat has no card to mark" });
      }
      try {
        await commitChatHusk(ctx.boxRoot, huskPath);
      } catch (e) {
        console.warn(`chat-mark-done: could not commit ${huskPath}:`, e);
      }
      return { huskPath, done: input.done };
    } catch (error) {
      if (error instanceof TRPCError) throw error;
      console.error("chat-mark-done: mutation failed", { sessionId: input.sessionId, error });
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not update the conversation" });
    }
  }),

  sessionAvailability: publicProcedure.input(z.object({ sessionId: z.string().min(1) })).query(async ({ input, ctx }) => {
    const { registry } = requireRuntime(ctx.boxRoot);
    return resolveSessionAvailability({
      boxRoot: ctx.boxRoot,
      sessionId: input.sessionId,
      registry,
    });
  }),
  // Session status (running/busy/model).
  status: publicProcedure.input(z.object({ session: z.string().optional() })).query(({ input, ctx }) => readSessionStatus(ctx.boxRoot, input.session ?? null)),

  /**
   * Every live session's running/busy state at once — the box-wide idle signal
   * `status` cannot give (it reports on one id, and reports *idle* for an id it
   * has never heard of, so an outside process cannot tell "quiet" from
   * "unknown"). The field-test harness polls this for its quiescence gate
   * (`plan:agent-field-tests`, Track 2) with the diagnostic key, which
   * is why it is on the diag whitelist in `webapp/auth.ts`.
   *
   * A box whose chat runtime was never initialized reports `initialized: false`
   * and no sessions rather than throwing: "there is no chat here" is a
   * legitimate idle answer to the only question this query is asked.
   */
  statusAll: publicProcedure.query(({ ctx }) => {
    const runtime = getChatRuntime(ctx.boxRoot);
    if (!runtime) return { initialized: false, busy: false, sessions: [] };
    const sessions = runtime.registry.snapshotAll();
    return { initialized: true, busy: sessions.some((s) => s.busy), sessions };
  }),

  // Change a session's active model. getOrCreate re-registers an evicted session
  // rather than 404'ing; the live subprocess is restarted so the next turn picks
  // up the new model (a live `set_model` control request isn't honored).
  setModel: publicProcedure.input(z.object({ session: z.string().min(1), model: chatModelIdSchema.nullable() })).mutation(async ({ input, ctx }) => {
    const engine = await requireRecordedEngine(ctx.boxRoot, input.session);
    if (!isChatModelAllowed(engine, { model: input.model, added: await loadAddedModels(ctx.boxRoot) })) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Model ${input.model ?? "default"} is unavailable for ${engine} chats`,
      });
    }
    const { registry, wireSession } = requireRuntime(ctx.boxRoot);
    const target = registry.getOrCreate(input.session);
    wireSession(target);
    target.setModel(input.model);
    let restarted = false;
    if (target.isRunning()) {
      if (target.isBusy()) {
        // Mid-turn — defer restart to the turn's end so the response isn't lost.
        target.once("done", () => {
          if (target.isRunning()) target.restart({ cause: END_CAUSES.modelChange });
        });
      } else {
        target.restart({ cause: END_CAUSES.modelChange });
        restarted = true;
      }
    }
    return { ok: true, model: target.modelState().explicit, restarted };
  }),

  /**
   * Pin the box's default model — the model every chat that made no choice of
   * its own uses, and the model the reactor runs on.
   *
   * Deliberately restarts nothing. A pin is a statement about the box, not an
   * instruction to any conversation: live chats keep the model their
   * subprocess started with and pick the new default up when they next start
   * cold (`plan:model-engine-policy`).
   *
   * Owner-gated, unlike `setModel` — this writes box configuration, and the
   * write is committed to the box's git history.
   */
  setDefaultModel: ownerProcedure.input(z.object({ model: chatModelIdSchema.nullable() })).mutation(async ({ input, ctx }) => {
    const engine = await loadAgentEngine(ctx.boxRoot);
    if (input.model !== null && !isChatModelAllowed(engine, { model: input.model, added: await loadAddedModels(ctx.boxRoot) })) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Model ${input.model} is unavailable for ${engine} chats`,
      });
    }
    // A pi box cannot clear its default: pi has no model of its own.
    const result = await updateBoxConfigFields({ boxRoot: ctx.boxRoot, agentModel: input.model }).catch((e: unknown) => {
      if (e instanceof PiDefaultModelRequiredError) throw new TRPCError({ code: "BAD_REQUEST", message: e.message, cause: e });
      throw e;
    });
    if (result.commitError) {
      console.error(`[chat] the box model was saved but its Git commit failed for ${ctx.boxRoot}:`, result.commitError);
    }
    return {
      ok: true,
      model: input.model,
      commitWarning: result.commitError === null ? null : "Saved, but the Git commit failed.",
    };
  }),

  // Read a session's feature map (validated + resolved) and change a flag.
  setFeature: publicProcedure
    .input(
      z.object({
        session: z.string().min(1),
        feature: z.string().min(1),
        value: z.string(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await requireRecordedEngine(ctx.boxRoot, input.session);
      const { registry, wireSession } = requireRuntime(ctx.boxRoot);
      const target = registry.getOrCreate(input.session);
      wireSession(target);
      try {
        await target.setFeature(input.feature, input.value);
      } catch (e) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: e instanceof Error ? e.message : String(e),
        });
      }
      // wireSession bridges the session's features-changed event onto the bus,
      // so the broadcast already fired; no restart needed (per-turn snapshot).
      return { ok: true, features: target.getFeatures() };
    }),

  // Interrupt the in-flight turn for a live session.
  interrupt: publicProcedure.input(z.object({ session: z.string().min(1) })).mutation(({ input, ctx }) => {
    const { registry } = requireRuntime(ctx.boxRoot);
    const target = registry.get(input.session);
    if (!target) throw new TRPCError({ code: "NOT_FOUND", message: "session not live" });
    target.interrupt();
    return { ok: true };
  }),

  // Kill the subprocess (preserving session id + queue).
  /**
   * Accept a client-coined chat id, so a brand-new chat is addressable before
   * its first message — capture, bulk upload, and a second quick send all name
   * the same chat instead of racing to create one
   * (`core/chat/session/reserve.ts`).
   *
   * A mutation, not part of `bootstrap`: `bootstrap` does not even run for a
   * new chat (the client skips it for `?session=new`), so there is no round
   * trip to fold this into, and a query with a side effect would be the worse
   * shape. Idempotent by id, so a retry or a StrictMode double-invoke reserves
   * the same chat.
   */
  reserveSession: publicProcedure
    .input(z.object({
      sessionId: sdkSessionIdSchema,
      contextDir: boxRelativePathSchema.optional(),
      /**
       * Engine and model chosen before the first message. A non-Claude engine
       * comes back `unsupported` — not an error: the client then sends `"new"`,
       * which is how every Codex chat is created.
       */
      engine: z.enum(AGENT_ENGINES).optional(),
      model: chatModelIdSchema.optional(),
    }))
    .mutation(async ({ input, ctx }): Promise<ReserveResult> => {
      const { registry } = requireRuntime(ctx.boxRoot);
      // `""` is kept, not collapsed to null: it is the box-root landmark, a
      // real binding that `chat.directoryFor` reports so the bar can name the
      // place. Only an absent param means "opened from nowhere".
      const contextDir = input.contextDir ?? null;
      // Landmark feature defaults are captured now because nothing else will:
      // they only ever ride a `"new"` send, and a coined chat never sends one.
      const enabled = await loadEnabledEngines(ctx.boxRoot);
      // A model is only meaningful on the engine it was checked against, so a
      // reservation that names one records that engine too — the same rule
      // as a `"new"` send (`chat-send-target.ts`).
      const engine = input.engine ?? (input.model === undefined ? undefined : enabled[0] ?? "claude");
      if (engine !== undefined && !enabled.includes(engine)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `${engine} is not enabled for this box` });
      }
      if (input.model !== undefined && engine !== undefined && !isChatModelAllowed(engine, { model: input.model, added: await loadAddedModels(ctx.boxRoot) })) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Model ${input.model} is unavailable for ${engine} chats`,
        });
      }
      return registry.reserve({
        sessionId: input.sessionId,
        contextDir,
        seedFeatures: await seedFeaturesForNewChat({ boxRoot: ctx.boxRoot, contextDir }),
        ...(engine !== undefined ? { requestedEngine: engine } : {}),
        ...(input.model !== undefined ? { model: input.model } : {}),
      });
    }),

  restart: publicProcedure.input(z.object({ session: z.string().min(1) })).mutation(({ input, ctx }) => {
    const { registry } = requireRuntime(ctx.boxRoot);
    const target = registry.get(input.session);
    if (!target) throw new TRPCError({ code: "NOT_FOUND", message: "session not live" });
    target.restart({ cause: END_CAUSES.restartRequested });
    return { ok: true };
  }),

  // List active schedules (single per-box manager).
  schedules: publicProcedure.query(({ ctx }) => {
    const { scheduleManager } = requireRuntime(ctx.boxRoot);
    return { schedules: scheduleManager.getActive() };
  }),

  // Cancel a schedule by label.
  cancelSchedule: publicProcedure.input(z.object({ label: z.string() })).mutation(({ input, ctx }) => {
    const { scheduleManager } = requireRuntime(ctx.boxRoot);
    return { ok: scheduleManager.cancelByLabel(input.label) };
  }),
};
