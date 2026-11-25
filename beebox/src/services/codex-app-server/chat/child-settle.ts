/**
 * The one terminal edge of a sub-agent turn (plan:codex-chat-app-server,
 * Track 3, "Child file changes and the one settle").
 *
 * The backend collects each child's `fileChange` paths per child and turn.
 * At the tracker's native end the child stays live while the turn's usage is
 * recorded (from the total taken at that end) and its paths are validated.
 * Validation errors make the settle `failed` even when Codex said
 * `completed`. Then the tracker settles; if it accepts (the child has not
 * started a newer turn meanwhile), the run's pending notes get the child's
 * result note, and only then are the `settled` event and the new level
 * published.
 *
 * The note carries a direct child's last message and any validator feedback,
 * inside a `<chat-app>` element: the next parent turn reads it, and a
 * reloaded transcript does not show it as the person's words. It does not
 * depend on Codex's own `<subagent_notification>`, which a restarted process
 * may never write.
 */

import { validateHookPathsResult } from "../../../cli/validate-hook/command.js";
import type { CodexTokenUsage } from "../../../core/codex-usage.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { escapeXmlAttr } from "../../../shared/self-note.js";
import type { ChatRunContext } from "./context.js";
import type { SubAgentFinalStatus, SubAgentNativeEnd, SubAgentTracker } from "./sub-agents.js";

/** How much of a child's last message the note keeps. */
const LAST_MESSAGE_MAX_CHARS = 2_000;

export interface ChildSettler {
  noteFileChange(change: { threadId: string; turnId: string; paths: readonly string[] }): void;
  /** A child's agent message; the last one of the turn goes into that turn's note. */
  noteAgentMessage(message: { threadId: string; turnId: string; text: string }): void;
  /**
   * Validate the ended turn, settle, then install the note and publish. Called
   * at the native end: what the turn said and touched is taken then. `total`
   * is the usage taken at that end; `failure` is Codex's own error text for a
   * turn that did not complete.
   */
  settle(end: SubAgentNativeEnd, snapshot: { total: CodexTokenUsage | null; failure: string | null }): Promise<void>;
}

interface Verdict {
  status: SubAgentFinalStatus;
  /** Validator feedback for the parent; null when the files validated. */
  feedback: string | null;
}

async function validateChildTurn(end: SubAgentNativeEnd, paths: string[]): Promise<Verdict> {
  try {
    const validation = await validateHookPathsResult(paths);
    if (validation.feedback !== null && !validation.hasErrors) {
      console.warn(`[codex-app-chat:validation-warning] sub-agent ${end.threadId}: ${validation.feedback}`);
    }
    if (!validation.hasErrors) return { status: end.status, feedback: null };
    return { status: "failed", feedback: `Bee Box validation failed for files it changed:\n${validation.feedback ?? "Unknown validation error"}` };
  } catch (error) {
    console.error(`[codex-app-chat] Validating sub-agent ${end.threadId} turn ${end.turnId} failed: ${errorMessage(error)}`);
    return { status: "failed", feedback: `Bee Box could not validate the files it changed: ${errorMessage(error)}` };
  }
}

/** The hidden note the next parent turn reads. */
function subAgentNote(options: { threadId: string; status: SubAgentFinalStatus; lastMessage: string | null; failure: string | null; feedback: string | null }): string {
  const parts = [
    ...(options.lastMessage === null ? ["It sent no message."] : [`Its last message:\n${options.lastMessage}`]),
    ...(options.failure === null ? [] : [`Codex reported: ${options.failure}`]),
    ...(options.feedback === null ? [] : [options.feedback]),
  ];
  const body = escapeXmlAttr(parts.join("\n\n"));
  return `<chat-app>\n<subagent-result thread="${escapeXmlAttr(options.threadId)}" status="${options.status}">\nSub-agent ${escapeXmlAttr(options.threadId)} ended (${options.status}).\n${body}\n</subagent-result>\n</chat-app>`;
}

function bounded(text: string): string {
  const chars = Array.from(text);
  return chars.length <= LAST_MESSAGE_MAX_CHARS ? text : `${chars.slice(0, LAST_MESSAGE_MAX_CHARS).join("")}…`;
}

export function createChildSettler({ run, tracker }: { run: ChatRunContext; tracker: SubAgentTracker }): ChildSettler {
  const changed = new Map<string, Set<string>>();
  const lastMessages = new Map<string, string>();
  const key = (threadId: string, turnId: string): string => `${threadId}\n${turnId}`;
  return {
    noteFileChange({ threadId, turnId, paths }) {
      const set = changed.get(key(threadId, turnId)) ?? new Set<string>();
      for (const path of paths) set.add(path);
      changed.set(key(threadId, turnId), set);
    },
    noteAgentMessage({ threadId, turnId, text }) {
      if (text.trim() !== "") lastMessages.set(key(threadId, turnId), bounded(text));
    },
    async settle(end, { total, failure }) {
      // Taken synchronously at the native end, keyed by turn: a newer turn of
      // the same child cannot lend this one its words or its edits.
      const paths = [...(changed.get(key(end.threadId, end.turnId)) ?? [])];
      changed.delete(key(end.threadId, end.turnId));
      const lastMessage = lastMessages.get(key(end.threadId, end.turnId)) ?? null;
      lastMessages.delete(key(end.threadId, end.turnId));
      await run.usage?.record({ threadId: end.threadId, task: "web-chat-subagent", total });
      const verdict = await validateChildTurn(end, paths);
      const result = tracker.settle({
        threadId: end.threadId,
        turnId: end.turnId,
        status: verdict.status,
        ...(verdict.feedback === null ? {} : { summary: "Bee Box validation failed" }),
      });
      // A newer turn of the child superseded this one: no note, nothing published.
      if (!result.settled) return;
      // A direct child's settle always leaves its result for the parent (the
      // wake points at it); a descendant's result belongs to its own parent,
      // so only validator feedback about its edits is passed on.
      if (end.direct || verdict.feedback !== null) {
        run.pendingNotes.push(subAgentNote({
          threadId: end.threadId,
          status: verdict.status,
          lastMessage: end.direct ? lastMessage : null,
          failure: end.direct ? failure : null,
          feedback: verdict.feedback,
        }));
      }
      // Codex tells the parent nothing when its sub-agent finishes, so a direct
      // child's settle asks the chat routes for a wake turn
      // (`webapp/routes/chat/subagent-wake.ts`); the note above opens it.
      for (const message of result.messages) {
        const wake = end.direct && message.type === "task" && message.task.phase === "settled";
        run.publish(wake ? { ...message, task: { ...message.task, wake: true } } : message);
      }
    },
  };
}
