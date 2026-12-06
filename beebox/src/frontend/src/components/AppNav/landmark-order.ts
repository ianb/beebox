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
    const aPart = aParts[i] ?? "";
    const bPart = bParts[i] ?? "";
    // Distinct names that collate equal still sort apart, so one folder's
    // children never interleave with another's.
    const c = aPart.localeCompare(bPart) || (aPart < bPart ? -1 : aPart > bPart ? 1 : 0);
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

/**
 * The folder a landmark is grouped under: the first folder below its nearest
 * landmark (or below `_content`) on its path, when that folder is not the
 * landmark's own dir. Every landmark under that folder shares it, however
 * deep, so path order keeps the group contiguous.
 */
function groupFolder(dir: string, nearest: string | null): string | null {
  const base = nearest ?? CONTENT_DIR;
  if (!dir.startsWith(`${base}/`)) return null;
  const rest = dir.slice(base.length + 1);
  const slash = rest.indexOf("/");
  return slash === -1 ? null : `${base}/${rest.slice(0, slash)}`;
}

/** The deepest folder that holds both `a` and `b`. */
function commonFolder(a: string, b: string): string {
  const aParts = a.split("/");
  const bParts = b.split("/");
  let i = 0;
  while (i < aParts.length && i < bParts.length && aParts[i] === bParts[i]) i++;
  return aParts.slice(0, i).join("/");
}

function folderOrder(landmarks: readonly SwitchLandmark[]): OrderedEntry[] {
  const sorted = landmarks.toSorted((a, b) => compareDirs(a.dir, b.dir) || a.path.localeCompare(b.path));
  const listed = new Set(sorted.filter((lm) => lm.dir !== "").map((lm) => lm.dir));
  // A group is a folder that is not a listed landmark itself; it gets a
  // header when two or more landmarks share it.
  const groupOf = new Map<string, string | null>();
  const groupSize = new Map<string, number>();
  const groupShared = new Map<string, string>();
  for (const lm of sorted) {
    if (lm.dir === "") continue;
    const group = groupFolder(lm.dir, nearestLandmark(lm.dir, listed));
    groupOf.set(lm.dir, group);
    if (group === null) continue;
    groupSize.set(group, (groupSize.get(group) ?? 0) + 1);
    // The header names the deepest folder every member shares.
    const parent = parentOf(lm.dir);
    const shared = groupShared.get(group);
    groupShared.set(group, shared === undefined ? parent : commonFolder(shared, parent));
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
    const group = groupOf.get(lm.dir) ?? null;
    const grouped = group !== null && (groupSize.get(group) ?? 0) >= 2;
    if (grouped && !headed.has(group)) {
      headed.add(group);
      out.push({ kind: "folder", key: group, label: relativeTo(groupShared.get(group) ?? group, nearest), depth: base });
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
