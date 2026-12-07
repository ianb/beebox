/**
 * The line above a card the chat agent opened (`bbx chat open`,
 * `plan:agent-open-card`): why the view changed, in the agent's words, and a
 * way to put it away. The card itself is the person's to close or leave.
 */

import { useWorkspace } from "../WorkspaceProvider/provider";
import type { PaneId } from "../state-types.js";

export function OpenNote({ path, pane }: { path: string; pane: PaneId }) {
  const workspace = useWorkspace();
  const why = workspace?.openNoteFor(path) ?? null;
  if (workspace === null || why === null) return null;
  return (
    <div role="note" data-open-note={path}
      className="bbx-chat-meta-material mx-[var(--bbx-desk-gutter,12px)] mb-3 mt-2 flex shrink-0 items-start gap-2 rounded border-l-2 border-warm-300 bg-warm-50 px-3 py-1.5 text-sm text-card-soft">
      <p className="min-w-0 flex-1 break-words">
        <span className="text-[0.6875rem] uppercase tracking-wider">Opened from chat</span>
        <span aria-hidden="true"> · </span>
        <span className="text-card-ink">{why}</span>
      </p>
      <button type="button" id={`bbx-open-note-dismiss-${pane}`} onClick={() => workspace.dismissOpenNote(path)}
        className="shrink-0 text-xs underline decoration-dotted hover:text-card-ink">
        Dismiss
      </button>
    </div>
  );
}
