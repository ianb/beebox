/**
 * The place menu's landmark orders (`plan:landmark-menu-sort`, Track B).
 *
 * - `chat`: the server's order (`chat.placeMenu`): most recent chat first.
 * - `files`: newest file change first (`landmarks.fileActivity`); landmarks
 *   with no change keep their chat order, after the rest.
 * - `name`: alphabetical by label.
 * - `folder`: by directory path. A landmark inside another listed landmark's
 *   directory is indented under it; two or more landmarks that share a
 *   parent folder with no landmark of its own get a folder header.
 *
 * The order is offered only on a large list: the same condition that offers
 * search, {@link isLargeLandmarkList}. A smaller list is always in chat order.
 */

import type { SwitchLandmark } from "./PlacePill-landmarks";

export const LANDMARK_ORDERS = ["chat", "files", "name", "folder"] as const;
export type LandmarkOrder = (typeof LANDMARK_ORDERS)[number];

export const LANDMARK_ORDER_LABELS: Record<LandmarkOrder, string> = {
  chat: "Recent chat",
  files: "Recent files",
  name: "Name",
  folder: "Folder",
};

/** More landmarks than this, and the menu offers search and the order control. */
const LANDMARK_SEARCH_MIN = 15;

export function isLargeLandmarkList(landmarks: readonly SwitchLandmark[] | null): boolean {
  return landmarks !== null && landmarks.length > LANDMARK_SEARCH_MIN;
}

export type OrderedEntry =
  | { kind: "landmark"; landmark: SwitchLandmark; depth: number }
  | { kind: "folder"; key: string; label: string; depth: number };

/** The physical content area the root landmark (`""`) stands for. */
const CONTENT_DIR = "_content";

function parentOf(dir: string): string {
  const slash = dir.lastIndexOf("/");
  return slash === -1 ? "" : dir.slice(0, slash);
}

function compareDirs(a: string, b: string): number {
  if (a === b) return 0;
  if (a === "") return -1;
  if (b === "") return 1;
  const aParts = a.split("/");
  const bParts = b.split("/");
  for (let i = 0; i < Math.min(aParts.length, bParts.length); i++) {
    const c = (aParts[i] ?? "").localeCompare(bParts[i] ?? "");
    if (c !== 0) return c;
  }
  return aParts.length - bParts.length;
}

/** The deepest listed non-root landmark dir strictly above `dir`, or null. */
function nearestLandmark(dir: string, listed: ReadonlySet<string>): string | null {
  for (let parent = parentOf(dir); parent !== ""; parent = parentOf(parent)) {
    if (listed.has(parent)) return parent;
  }
  return null;
}

function relativeTo(dir: string, base: string | null): string {
  const root = base ?? CONTENT_DIR;
  return dir.startsWith(`${root}/`) ? dir.slice(root.length + 1) : dir;
}

function folderOrder(landmarks: readonly SwitchLandmark[]): OrderedEntry[] {
  const sorted = landmarks.toSorted((a, b) => compareDirs(a.dir, b.dir) || a.path.localeCompare(b.path));
  const listed = new Set(sorted.filter((lm) => lm.dir !== "").map((lm) => lm.dir));
  // A group is a parent folder that is not a listed landmark itself.
  const groupSize = new Map<string, number>();
  for (const lm of sorted) {
    const parent = parentOf(lm.dir);
    if (lm.dir === "" || listed.has(parent) || parent === CONTENT_DIR || parent === "") continue;
    groupSize.set(parent, (groupSize.get(parent) ?? 0) + 1);
  }
  const depthOf = new Map<string, number>();
  const headed = new Set<string>();
  const out: OrderedEntry[] = [];
  for (const lm of sorted) {
    if (lm.dir === "") {
      out.push({ kind: "landmark", landmark: lm, depth: 0 });
      continue;
    }
    const nearest = nearestLandmark(lm.dir, listed);
    const base = nearest === null ? 0 : (depthOf.get(nearest) ?? 0) + 1;
    const parent = parentOf(lm.dir);
    const grouped = (groupSize.get(parent) ?? 0) >= 2;
    if (grouped && !headed.has(parent)) {
      headed.add(parent);
      out.push({ kind: "folder", key: parent, label: relativeTo(parent, nearest), depth: base });
    }
    const depth = grouped ? base + 1 : base;
    // Two cards in one dir share a depth; the first one sets it.
    if (!depthOf.has(lm.dir)) depthOf.set(lm.dir, depth);
    out.push({ kind: "landmark", landmark: lm, depth });
  }
  return out;
}

/**
 * The menu's rows in `order`. `landmarks` arrive in chat order; `latest`
 * (epoch ms by dir) is needed only for `files`, and while it is missing the
 * chat order stands.
 */
export function orderLandmarks(
  landmarks: readonly SwitchLandmark[],
  { order, latest }: { order: LandmarkOrder; latest: Readonly<Record<string, number>> | undefined },
): OrderedEntry[] {
  const flat = (rows: readonly SwitchLandmark[]): OrderedEntry[] =>
    rows.map((landmark) => ({ kind: "landmark", landmark, depth: 0 }));
  switch (order) {
    case "chat":
      return flat(landmarks);
    case "files": {
      if (latest === undefined) return flat(landmarks);
      // toSorted is stable: landmarks with no activity keep their chat order.
      return flat(landmarks.toSorted((a, b) => {
        const aAt = latest[a.dir];
        const bAt = latest[b.dir];
        if (aAt === undefined || bAt === undefined) return (aAt === undefined ? 1 : 0) - (bAt === undefined ? 1 : 0);
        return bAt - aAt;
      }));
    }
    case "name":
      return flat(landmarks.toSorted((a, b) => a.label.localeCompare(b.label) || a.path.localeCompare(b.path)));
    case "folder":
      return folderOrder(landmarks);
  }
}
