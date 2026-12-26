import { listChatHusks, type ChatHuskEntry } from "../../../husk-read.js";
import { acquireChatReviewLease } from "../../../review/lock.js";
import { assertReviewStateReadableForDeletion, removeSessionFromReview, restoreSessionToReview, type ReviewSessionState } from "../../../review/state.js";
import type { ChatScheduleManager, DetachedSchedulesReceipt } from "../../../schedules/core.js";
import {
  clearMostActiveIfMatches,
  readHistoryFile,
  removeSessionFromHistory,
  restoreMostActiveIfEmpty,
  restoreSessionHistoryEntries,
  type MostActiveFile,
  type SessionHistoryEntry,
} from "../../history.js";
import { deleteSdkSessionStorage, inspectSessionStoragePresence, resolveSessionStorageTargets, type DeleteStorageOptions, type SessionStoragePresence, type SessionStorageState } from "./storage.js";
import type { ChatSessionRegistry } from "../../registry/core.js";
import { parseSdkSessionId } from "../../id.js";
import { finishDeletedHusks } from "./husks.js";
import { logDeletePhase } from "./log.js";
import { codexSessionExists, deleteCodexSession } from "../../codex-transcript/core.js";
import type { AgentEngine } from "../../../../box/config.js";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { chatModelFileForSession } from "../../state.js";
import { removeCursor } from "../../../../activity/cursor.js";
import { removeActivationFile } from "../../../../triggers/activation.js";
import { deletePiSession, piSessionFiles } from "../../pi-transcript.js";
import { assertNever } from "../../../../../shared/invariant.js";
import { resolveRecordedChatEngine } from "../../engine.js";

function presence(present: boolean): SessionStoragePresence {
  return { jsonl: present, sidecar: false, state: present ? "present" : "absent" };
}

/** One engine's transcript storage as the delete sees it: inspected before and after, removed once. */
interface NativeStorage {
  inspect(): Promise<SessionStoragePresence>;
  remove(): Promise<SessionStorageState>;
}

async function nativeStorage(options: DeleteChatOptions & { engine: AgentEngine; contextDir: string }): Promise<NativeStorage> {
  const { boxRoot, sessionId, engine } = options;
  switch (engine) {
    case "claude": {
      const targets = await resolveSessionStorageTargets({ boxRoot, contextDir: options.contextDir, sessionId });
      return {
        inspect: () => inspectSessionStoragePresence(targets),
        remove: () => deleteSdkSessionStorage({ targets, sessionId, ...(options.sdkDelete === undefined ? {} : { sdkDelete: options.sdkDelete }) }),
      };
    }
    case "codex":
      // Codex deletes its thread through its own `thread/delete`, not as files.
      return {
        inspect: async () => presence(await codexSessionExists(boxRoot, sessionId)),
        remove: () => deleteCodexSession(boxRoot, sessionId).then(() => "absent" as const),
      };
    case "pi":
      return {
        inspect: async () => presence((await piSessionFiles(boxRoot, sessionId)).length > 0),
        remove: () => deletePiSession(boxRoot, sessionId),
      };
    default:
      return assertNever(engine);
  }
}

export class ChatSessionNotFoundError extends Error {
  constructor(sessionId: string) {
    super(`No chat card belongs to session ${sessionId}`);
    this.name = "ChatSessionNotFoundError";
  }
}

class ConflictingChatHusksError extends Error {
  constructor() {
    super("Matching chat cards disagree about their context directory");
    this.name = "ConflictingChatHusksError";
  }
}

export class SessionStorageContextMismatchError extends Error {
  constructor() {
    super("Chat card and session history disagree about the transcript directory");
    this.name = "SessionStorageContextMismatchError";
  }
}

export type DeleteChatResult =
  | { status: "deleted"; sessionId: string; schedulesCancelled: number }
  | {
      status: "cleanup-required";
      sessionId: string;
      storage: SessionStorageState;
      retry: "delete-again" | "delete-husk";
    };

export interface DeleteChatRuntime {
  registry: ChatSessionRegistry;
  scheduleManager: ChatScheduleManager;
  maintenance?: Promise<void> | undefined;
}

interface RemovedState {
  schedules: DetachedSchedulesReceipt;
  pointer: MostActiveFile | null;
  history: SessionHistoryEntry[];
  review: ReviewSessionState | null;
}

interface DeleteChatOptions {
  boxRoot: string;
  sessionId: string;
  runtime: DeleteChatRuntime;
  sdkDelete?: DeleteStorageOptions["sdkDelete"];
  commitHusks?: Parameters<typeof finishDeletedHusks>[0]["commit"];
}

function matchingHusks(husks: ChatHuskEntry[], sessionId: string): ChatHuskEntry[] {
  return husks.filter((husk) => husk.session === sessionId);
}

async function findAuthority(
  boxRoot: string,
  sessionId: string,
): Promise<{
  active: ChatHuskEntry[];
  contextDir: string;
}> {
  const active = matchingHusks(await listChatHusks(boxRoot), sessionId);
  const authority = active;
  if (authority.length === 0) throw new ChatSessionNotFoundError(sessionId);
  const bindings = new Set(authority.map((husk) => husk.contextDir ?? ""));
  if (bindings.size !== 1) throw new ConflictingChatHusksError();
  return { active, contextDir: [...bindings][0] ?? "" };
}

async function retryMarkedHuskDeletion(options: { boxRoot: string; sessionId: string; markerPath: string }): Promise<DeleteChatResult | null> {
  let marker: unknown;
  try {
    marker = JSON.parse(await readFile(options.markerPath, "utf8"));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
  const paths = typeof marker === "object" && marker !== null && "deleteChatCardPaths" in marker && Array.isArray(marker.deleteChatCardPaths)
    ? marker.deleteChatCardPaths.filter((candidate): candidate is string => typeof candidate === "string")
    : [];
  if (paths.length === 0) return null;
  const releaseReview = await acquireChatReviewLease(options.boxRoot, "chat-delete");
  try {
    const cleanup = await finishDeletedHusks({ boxRoot: options.boxRoot, sessionId: options.sessionId, husks: paths.map((path) => ({ path, session: options.sessionId })), storage: "absent" });
    if (!cleanup.complete) return { status: "cleanup-required", sessionId: options.sessionId, storage: "absent", retry: cleanup.retry };
    await rm(options.markerPath, { force: true });
    await rm(join(options.boxRoot, chatModelFileForSession(options.sessionId)), { force: true });
    await removeActivationFile({ boxRoot: options.boxRoot, sessionId: options.sessionId });
    await removeCursor(options.boxRoot, options.sessionId);
    return { status: "deleted", sessionId: options.sessionId, schedulesCancelled: 0 };
  } finally {
    await releaseReview();
  }
}

async function verifyHistoryBinding(options: { boxRoot: string; sessionId: string; contextDir: string }): Promise<void> {
  const entries = (await readHistoryFile(options.boxRoot, { strict: true }))?.sessions.filter((entry) => entry.id === options.sessionId) ?? [];
  if (entries.length === 0) return;
  const bindings = new Set(entries.map((entry) => entry.contextDir ?? ""));
  if (bindings.size !== 1 || !bindings.has(options.contextDir)) throw new SessionStorageContextMismatchError();
}

async function compensate(options: { boxRoot: string; sessionId: string; runtime: DeleteChatRuntime; removed: RemovedState }): Promise<boolean> {
  const { boxRoot, sessionId, runtime, removed } = options;
  const outcomes = await Promise.allSettled([
    restoreSessionToReview(boxRoot, { sessionId, previous: removed.review }),
    restoreSessionHistoryEntries(boxRoot, removed.history),
    restoreMostActiveIfEmpty(boxRoot, removed.pointer),
    Promise.resolve().then(() => runtime.scheduleManager.restoreDetachedSchedules(removed.schedules)),
  ]);
  return outcomes.every((outcome) => outcome.status === "fulfilled");
}

/** Execute the ordered, confirmed deletion of one owned chat conversation. */
export async function deleteChatSession(options: DeleteChatOptions): Promise<DeleteChatResult> {
  const sessionId = parseSdkSessionId(options.sessionId);
  await options.runtime.maintenance;
  let authority: Awaited<ReturnType<typeof findAuthority>>;
  try {
    authority = await findAuthority(options.boxRoot, sessionId);
  } catch (error) {
    if (!(error instanceof ChatSessionNotFoundError)) throw error;
    const markerPath = join(options.boxRoot, `.beebox/chat-delete/${encodeURIComponent(sessionId)}.json`);
    const retried = await retryMarkedHuskDeletion({ boxRoot: options.boxRoot, sessionId, markerPath });
    if (retried !== null) return retried;
    throw error;
  }
  await verifyHistoryBinding({ boxRoot: options.boxRoot, sessionId, contextDir: authority.contextDir });
  const historyEntry = (await readHistoryFile(options.boxRoot, { strict: true }))?.sessions
    .find((entry) => entry.id === sessionId);
  // The husk's engine stamp outranks history, as for every engine read; an unstamped, unrecorded chat is Claude's.
  const engine = await resolveRecordedChatEngine(options.boxRoot, {
    sessionId, husk: authority.active.find((husk) => husk.engine !== undefined) ?? null, historyEngine: historyEntry?.engine ?? null,
  });
  const native = await nativeStorage({ ...options, sessionId, engine: engine ?? "claude", contextDir: authority.contextDir });
  const beforeStorage = await native.inspect();
  logDeletePhase({ sessionId, phase: "preflight", detail: { storage: beforeStorage.state, activeHusks: authority.active.length } });
  const releaseReview = await acquireChatReviewLease(options.boxRoot, "chat-delete");

  try {
    await assertReviewStateReadableForDeletion(options.boxRoot);
    options.runtime.registry.deletion.begin(sessionId);
    options.runtime.scheduleManager.blockForDeletion(sessionId);
    const removedRef: { value: RemovedState | null } = { value: null };
    let schedulesCancelled = 0;
    try {
      await options.runtime.registry.deletion.stopAndRemove(sessionId);
      logDeletePhase({ sessionId, phase: "stopped" });
      const storage = await (async () => {
        const state: RemovedState = {
          schedules: { sessionId, schedules: [] },
          pointer: null,
          history: [],
          review: null,
        };
        removedRef.value = state;
        const schedules = await options.runtime.scheduleManager.detachForSession(sessionId);
        state.schedules = schedules;
        schedulesCancelled = schedules.schedules.length;
        logDeletePhase({ sessionId, phase: "schedules", detail: { removed: schedulesCancelled } });
        const pointer = await clearMostActiveIfMatches(options.boxRoot, sessionId);
        state.pointer = pointer;
        logDeletePhase({ sessionId, phase: "pointer", detail: { removed: pointer !== null } });
        const history = await removeSessionFromHistory(options.boxRoot, sessionId);
        state.history = history;
        logDeletePhase({ sessionId, phase: "history", detail: { removed: history.length } });
        const review = await removeSessionFromReview(options.boxRoot, sessionId);
        state.review = review;
        logDeletePhase({ sessionId, phase: "review", detail: { removed: review !== null } });
        const deletedStorage = await native.remove();
        logDeletePhase({ sessionId, phase: "storage", detail: { state: deletedStorage } });
        return deletedStorage;
      })();

    options.runtime.registry.deletion.finish(sessionId);
    options.runtime.scheduleManager.finishDeletion(sessionId);
    const husks = await finishDeletedHusks({
      boxRoot: options.boxRoot,
      sessionId,
      husks: authority.active,
      storage,
      ...(options.commitHusks === undefined ? {} : { commit: options.commitHusks }),
    });
    if (!husks.complete) {
      logDeletePhase({ sessionId, phase: "husk", detail: { complete: false, retry: husks.retry } });
      return {
        status: "cleanup-required",
        sessionId,
        storage,
        retry: husks.retry,
      };
    }
    await rm(join(options.boxRoot, chatModelFileForSession(sessionId)), { force: true });
    await removeActivationFile({ boxRoot: options.boxRoot, sessionId });
    await removeCursor(options.boxRoot, sessionId);
    logDeletePhase({ sessionId, phase: "husk", detail: { complete: true } });
    return { status: "deleted", sessionId, schedulesCancelled };
    } catch (error) {
      const afterStorage = await native.inspect();
      const storageChanged = beforeStorage.jsonl !== afterStorage.jsonl || beforeStorage.sidecar !== afterStorage.sidecar;
      if (!storageChanged && removedRef.value !== null) {
        const restored = await compensate({
          boxRoot: options.boxRoot,
          sessionId,
          runtime: options.runtime,
          removed: removedRef.value,
        });
        if (restored) {
          options.runtime.registry.deletion.cancel(sessionId);
          console.error("chat-delete: failed before transcript deletion; state restored", { sessionId, error });
          throw error;
        }
      }
      if (!storageChanged && removedRef.value === null) {
        options.runtime.scheduleManager.finishDeletion(sessionId);
        options.runtime.registry.deletion.cancel(sessionId);
        throw error;
      }
      options.runtime.scheduleManager.finishDeletion(sessionId);
      if (afterStorage.state === "present") options.runtime.registry.deletion.cancel(sessionId);
      else options.runtime.registry.deletion.finish(sessionId);
      console.error("chat-delete: cleanup required", {
        sessionId,
        error,
        storage: afterStorage.state,
      });
      return {
        status: "cleanup-required",
        sessionId,
        storage: afterStorage.state,
        retry: "delete-again",
      };
    }
  } finally {
    await releaseReview();
  }
}
