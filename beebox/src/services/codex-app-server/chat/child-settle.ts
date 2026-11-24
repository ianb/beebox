/**
 * The one terminal edge of a sub-agent turn (plan:codex-chat-app-server,
 * Track 3, "Child file changes and the one settle").
 *
 * The backend collects each child's `fileChange` paths per child and turn.
 * At the tracker's native end the child stays live while the turn's usage is
 * recorded and its paths are validated; validator feedback goes into the
 * run's pending notes; only then does the tracker settle the child, which
 * publishes the `settled` task event and the new level. Validation errors make
 * the settle `failed` even when Codex said `completed`. If the child started a
 * newer turn meanwhile, the tracker drops this settle and the child stays live.
 */

import { validateHookPathsResult } from "../../../cli/validate-hook/command.js";
import { errorMessage } from "../../../shared/error-guards.js";
import type { ChatRunContext } from "./context.js";
import type { SubAgentFinalStatus, SubAgentNativeEnd, SubAgentTracker } from "./sub-agents.js";

export interface ChildSettler {
  noteFileChange(change: { threadId: string; turnId: string; paths: readonly string[] }): void;
  /** Validate the ended turn, install feedback, then settle. Never rejects. */
  settle(end: SubAgentNativeEnd): Promise<void>;
}

interface Verdict {
  status: SubAgentFinalStatus;
  note: string | null;
}

async function validateChildTurn(end: SubAgentNativeEnd, paths: string[]): Promise<Verdict> {
  try {
    const validation = await validateHookPathsResult(paths);
    if (validation.feedback !== null && !validation.hasErrors) {
      console.warn(`[codex-app-chat:validation-warning] sub-agent ${end.threadId}: ${validation.feedback}`);
    }
    if (!validation.hasErrors) return { status: end.status, note: null };
    const feedback = validation.feedback ?? "Unknown validation error";
    return { status: "failed", note: `Sub-agent ${end.threadId} ended, but Bee Box validation failed for files it changed:\n${feedback}` };
  } catch (error) {
    console.error(`[codex-app-chat] Validating sub-agent ${end.threadId} turn ${end.turnId} failed: ${errorMessage(error)}`);
    return { status: "failed", note: `Sub-agent ${end.threadId} ended, but Bee Box could not validate the files it changed: ${errorMessage(error)}` };
  }
}

export function createChildSettler({ run, tracker }: { run: ChatRunContext; tracker: SubAgentTracker }): ChildSettler {
  const changed = new Map<string, Set<string>>();
  const key = (threadId: string, turnId: string): string => `${threadId}\n${turnId}`;
  return {
    noteFileChange({ threadId, turnId, paths }) {
      const set = changed.get(key(threadId, turnId)) ?? new Set<string>();
      for (const path of paths) set.add(path);
      changed.set(key(threadId, turnId), set);
    },
    async settle(end) {
      const paths = [...(changed.get(key(end.threadId, end.turnId)) ?? [])];
      changed.delete(key(end.threadId, end.turnId));
      await run.usage?.record(end.threadId, "web-chat-subagent");
      const verdict = await validateChildTurn(end, paths);
      if (verdict.note !== null) run.pendingNotes.push(verdict.note);
      const result = tracker.settle({
        threadId: end.threadId,
        turnId: end.turnId,
        status: verdict.status,
        ...(verdict.note === null ? {} : { summary: "Bee Box validation failed" }),
      });
      // Seam for the wake turn (plan step 7): a settled direct child
      // (`end.direct`) while the parent is idle is where a wake would start.
      for (const message of result.messages) run.publish(message);
    },
  };
}
