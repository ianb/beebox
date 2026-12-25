/** Joins the registry to the condenser of its quiet chats. Split from `core.ts` for that file's line budget. */

import type { ChatBackend } from "../../../../services/claude-chat/core.js";
import { QuietChatCondenser } from "../condense/core.js";
import type { SessionDeletionState } from "../delete/deletion-state.js";
import type { ChatSessionOptions } from "../options.js";
import { isHeld } from "./cap.js";
import type { RegistryEntry } from "./options.js";

export function createRegistryCondenser({ entries, deletion, ...opts }: {
  boxRoot: string;
  backend: ChatBackend;
  now: () => number;
  sessionOptions: (sessionId: string) => ChatSessionOptions;
  entries: ReadonlyMap<string, RegistryEntry>;
  deletion: SessionDeletionState;
}): QuietChatCondenser {
  return new QuietChatCondenser({
    ...opts,
    inUse: (sessionId) => {
      const entry = entries.get(sessionId);
      return deletion.isBlocked(sessionId) || (entry !== undefined && (isHeld(entry) || entry.session.isRunning()));
    },
  });
}

/** What a session tells the condenser, and what it asks of it before it resumes. */
export function condenserHooks(condenser: QuietChatCondenser): Pick<ChatSessionOptions, "onContext" | "releaseSession"> {
  return {
    onContext: (sessionId, report) => { condenser.note(sessionId, report); },
    releaseSession: (sessionId) => condenser.end(sessionId),
  };
}
