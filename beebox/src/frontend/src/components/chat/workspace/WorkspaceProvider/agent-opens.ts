/**
 * Cards the chat agent opens (`bbx chat open`, `plan:agent-open-card`). The
 * open is the one a chat link click makes, without moving keyboard focus. The
 * chat shows the open, with the agent's reason, as a row in its reply.
 */

import type { OpenPlacement } from "@shared/open-card-request";
import type { ViewTarget } from "../../../../lib/view-url";
import { normalizeBrowseTarget } from "../../../../lib/browse-card-state";
import { sameWorkspaceView } from "../history";
import { projectWorkspace } from "../state-model.js";
import type { Viewport, WorkspaceAction, WorkspaceState, WorkspaceTransition } from "../state-types.js";

export function useAgentOpens(input: {
  store: { get: () => WorkspaceState; getIdentity: () => string; dispatch: (action: WorkspaceAction) => WorkspaceTransition };
  viewport: Viewport;
  projectHistory: (replace: boolean) => void;
}) {
  const { store, viewport, projectHistory } = input;
  return {
    /**
     * Open as a chat link click does (the same `openCard` action and history
     * entry as `open`), but through the store's own dispatch, which moves no
     * keyboard focus, as arrival does. A card already open is selected and
     * takes the new place or state; a child on top of it becomes a tab, so the
     * agent never closes what the person is reading. Returns where the card landed.
     */
    openForAgent(incoming: ViewTarget): OpenPlacement {
      const target = normalizeBrowseTarget(incoming);
      const before = store.get();
      store.dispatch({ type: "openCard", target, label: target.path, at: Date.now(), viewport, keepChild: true });
      projectHistory(sameWorkspaceView({ before, after: store.get(), viewport }));
      const after = store.get();
      if (viewport === "desktop" && after.layout.kind === "focus") return "full-screen";
      return projectWorkspace(after, viewport).transcript === null ? "foreground" : "beside-chat";
    },
    /** The conversation the workspace is showing now. */
    workspaceIdentity: (): string => store.getIdentity(),
  };
}
