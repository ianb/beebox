/**
 * A child card lies on the card whose link opened it (`plan:child-cards`): a tab
 * with `over`, the path of that card. Both are in one pane. The tab strip lists
 * only the cards that lie on nothing, and a card has at most one child, which has
 * none of its own. While a card has a child, the child is the one shown.
 */

import type { SidecarTab } from "../sidecar-tabs";
import { PANE_IDS, type Pane, type PaneId, type WorkspaceState } from "./state-types.js";

type Tabs = Record<string, SidecarTab>;

/** The card a card lies on, or itself: the one with a tab in the strip. */
export function rootPath(tabs: Tabs, path: string): string {
  return tabs[path]?.over ?? path;
}

/** The card that lies on this one. */
export function childPath(tabs: Tabs, path: string): string | null {
  return Object.values(tabs).find((tab) => tab.over === path)?.target.path ?? null;
}

/** A pane's cards that have a tab in the strip. */
export function rootPaths(paths: readonly string[], tabs: Tabs): string[] {
  return paths.filter((path) => tabs[path]?.over === undefined);
}

/** The tab with nothing under it: a tab of its own. */
export function withoutOver(tab: SidecarTab): SidecarTab {
  const { over: _over, ...rest } = tab;
  return rest;
}

/** Makes a card's child, if it has one, a tab of its own. */
export function releaseChild(state: WorkspaceState, path: string): WorkspaceState {
  const child = childPath(state.tabs, path);
  const tab = child === null ? undefined : state.tabs[child];
  return child === null || tab === undefined ? state : { ...state, tabs: { ...state.tabs, [child]: withoutOver(tab) } };
}

/** Whether a link in `from` opens a new card on top of it. */
export function canLieOver(state: WorkspaceState, from: string | undefined): from is string {
  return from !== undefined && state.tabs[from] !== undefined && state.tabs[from].over === undefined;
}

/** A child whose card is gone, is in the other pane, is a child itself, or has another child becomes a tab. */
export function repairChildren(tabs: Tabs, panes: Record<PaneId, Pane>): Tabs {
  const taken = new Set<string>();
  return Object.fromEntries(Object.entries(tabs).map(([path, tab]) => {
    const { over } = tab;
    if (over === undefined) return [path, tab];
    const parent = tabs[over];
    const together = PANE_IDS.some((pane) => panes[pane].paths.includes(path) && panes[pane].paths.includes(over));
    if (over === path || parent === undefined || parent.over !== undefined || !together || taken.has(over)) return [path, withoutOver(tab)];
    taken.add(over);
    return [path, tab];
  }));
}
