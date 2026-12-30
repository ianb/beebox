/**
 * The shape of an open document tab beside chat: which documents are open,
 * which one is showing, and which are pinned. Ordering and eviction belong to
 * the workspace state model (`workspace/state-model.ts`).
 */

import type { ViewTarget } from "../../lib/view-url";

export interface SidecarTab {
  target: ViewTarget;
  label: string;
  pinned: boolean;
  /** When this tab was last the active one — the eviction order. */
  lastActiveAt: number;
  /** The path of the card this one lies on (`workspace/child-cards.ts`); absent for a tab of its own. */
  over?: string;
}

export interface SidecarState {
  tabs: SidecarTab[];
  activePath: string | null;
}

/**
 * How many unpinned tabs the workspace keeps. Unbounded was fine while a reload
 * cleared the strip; now that it survives one, an afternoon of opens would come
 * back as a strip nobody can read. Pinned tabs are not counted and never
 * evicted — pinning is how you say "not this one".
 */
export const MAX_UNPINNED_TABS = 12;
