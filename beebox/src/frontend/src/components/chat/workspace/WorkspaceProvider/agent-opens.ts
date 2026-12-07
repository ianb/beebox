/**
 * Cards the chat agent opened (`bbx chat open`, `plan:agent-open-card`): the
 * open itself, and the agent's reason shown under each card until the person
 * dismisses it or the tab goes.
 *
 * Reasons are keyed by conversation (the store's identity) and path, so one
 * conversation's reason never shows in another that has the same card open.
 * Memory only: a reload drops the reasons and keeps the tabs.
 */

import { useEffect, useState } from "react";
import type { OpenPlacement } from "@shared/open-card-request";
import type { ViewTarget } from "../../../../lib/view-url";
import { normalizeBrowseTarget } from "../../../../lib/browse-card-state";
import { workspaceOpenShouldReplace } from "../history";
import type { SidecarTab } from "../../sidecar-tabs";
import { projectWorkspace } from "../state-model.js";
import type { Viewport, WorkspaceAction, WorkspaceState, WorkspaceTransition } from "../state-types.js";

const SEPARATOR = "\n";

function noteKey(identity: string, path: string): string {
  return `${identity}${SEPARATOR}${path}`;
}

function splitNoteKey(key: string): { identity: string; path: string } {
  const at = key.lastIndexOf(SEPARATOR);
  return { identity: key.slice(0, at), path: key.slice(at + SEPARATOR.length) };
}

/** Keys of `identity`'s notes whose tab is gone. */
export function staleNoteKeys(keys: Iterable<string>, at: { identity: string; tabs: Record<string, SidecarTab> }): string[] {
  return [...keys].filter((key) => {
    const { identity, path } = splitNoteKey(key);
    return identity === at.identity && at.tabs[path] === undefined;
  });
}

function without(map: ReadonlyMap<string, string>, keys: readonly string[]): ReadonlyMap<string, string> {
  if (keys.every((key) => !map.has(key))) return map;
  const next = new Map(map);
  for (const key of keys) next.delete(key);
  return next;
}

export function useAgentOpens(input: {
  store: { get: () => WorkspaceState; getIdentity: () => string; dispatch: (action: WorkspaceAction) => WorkspaceTransition };
  storedIdentity: string;
  tabs: Record<string, SidecarTab>;
  viewport: Viewport;
  projectHistory: (replace: boolean) => void;
}) {
  const { store, storedIdentity, tabs, viewport, projectHistory } = input;
  const [notes, setNotes] = useState<ReadonlyMap<string, string>>(() => new Map());
  useEffect(() => {
    setNotes((old) => without(old, staleNoteKeys(old.keys(), { identity: storedIdentity, tabs })));
  }, [tabs, storedIdentity]);
  return {
    /**
     * Open as a chat link click does (the same `openCard` action and history
     * entry as `open`), but through the store's own dispatch, which moves no
     * keyboard focus, as arrival does. Returns where the card landed.
     */
    openForAgent(incoming: ViewTarget, why: string): OpenPlacement {
      const target = normalizeBrowseTarget(incoming);
      const before = store.get();
      store.dispatch({ type: "openCard", target, label: target.path, at: Date.now(), viewport });
      projectHistory(workspaceOpenShouldReplace({ before, after: store.get(), viewport }));
      const key = noteKey(store.getIdentity(), target.path);
      setNotes((old) => new Map(old).set(key, why));
      return projectWorkspace(store.get(), viewport).transcript === null ? "foreground" : "beside-chat";
    },
    workspaceIdentity: (): string => store.getIdentity(),
    dismissOpenNote(path: string): void {
      setNotes((old) => without(old, [noteKey(storedIdentity, path)]));
    },
    openNoteFor(path: string): string | null {
      return tabs[path] === undefined ? null : notes.get(noteKey(storedIdentity, path)) ?? null;
    },
  };
}
