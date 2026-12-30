/**
 * Closing a child card is Back (`plan:child-cards`). The entry that opened the
 * child records the index of the entry before it, when that entry holds the
 * arrangement the child opened over. Closing then goes back to it. Otherwise
 * (the entry was rewritten since, or the width changed) the child closes in
 * place, as a tab does.
 */

import { sameWorkspaceView, type ChildReturn, type WorkspaceHistoryEntry } from "../history";
import { reduceWorkspace } from "../state-reducer.js";
import { parseWorkspaceState } from "../storage";
import type { NavigateHint, ViewTarget } from "../../../../lib/view-url";
import type { PaneId, Viewport, WorkspaceAction, WorkspaceState } from "../state-types.js";

/** How a change is written to browser history. A change replaces the entry unless `replace` is false. */
export interface HistoryWrite {
  replace?: boolean;
  childReturn?: ChildReturn | undefined;
}

type OpenCardAction = Extract<WorkspaceAction, { type: "openCard" }>;

export type OpenHint = NavigateHint & { originatingPane?: PaneId; destinationPane?: PaneId; from?: string };

export function openAction({ target, hint, viewport }: { target: ViewTarget; hint: OpenHint | undefined; viewport: Viewport }): OpenCardAction {
  return { type: "openCard", target, label: hint?.label ?? target.path, at: Date.now(), viewport,
    originatingPane: hint?.originatingPane, destinationPane: hint?.destinationPane,
    ...(hint?.from === undefined ? {} : { from: hint.from }), ...(hint?.background === true ? { background: true } : {}) };
}

/** What to record when `after` has just opened a child over `before`; undefined when Back would not restore `before`. */
export function childReturn(input: {
  before: WorkspaceState;
  after: WorkspaceState;
  path: string;
  viewport: Viewport;
  entry: WorkspaceHistoryEntry | undefined;
  index: number | undefined;
}): ChildReturn | undefined {
  const { before, after, path, viewport, entry, index } = input;
  if (before.tabs[path] !== undefined || after.tabs[path]?.over === undefined) return undefined;
  if (entry === undefined || index === undefined) return undefined;
  const saved = parseWorkspaceState(entry.snapshot);
  return saved.source === "v2" && entry.viewport === viewport && sameWorkspaceView({ before: saved.state, after: before, viewport })
    && Object.keys(saved.state.tabs).toSorted().join("\n") === Object.keys(before.tabs).toSorted().join("\n") ? { path, index } : undefined;
}

export function childClosesWithBack(input: { path: string; entry: WorkspaceHistoryEntry | undefined; index: number | undefined; viewport: Viewport }): boolean {
  const { path, entry, index, viewport } = input;
  return entry?.childReturn?.path === path && index !== undefined && entry.childReturn.index === index - 1 && entry.viewport === viewport;
}

/** How an open is written to history. A child that goes to another view of itself writes no entry, so one Back leaves it. */
export function openHistory(input: {
  before: WorkspaceState;
  action: OpenCardAction;
  viewport: Viewport;
  entry: WorkspaceHistoryEntry | undefined;
  index: number | undefined;
}): HistoryWrite {
  const { before, action, viewport, entry, index } = input;
  const { path } = action.target;
  if (action.from === path && before.tabs[path]?.over !== undefined) return { childReturn: entry?.childReturn };
  const after = reduceWorkspace(before, action).state;
  return { replace: sameWorkspaceView({ before, after, viewport }), childReturn: childReturn({ before, after, path, viewport, entry, index }) };
}
