/**
 * The place menu's landmark order, remembered per box in this browser
 * (`plan:landmark-menu-sort`). Same shape as Browse's listing mode
 * (`pages/browse/components/BrowseSidebarBody/hook.ts`): storage can be
 * absent or throw, and a preference is only a convenience, so a failed read
 * is the default and a failed write lasts for this page load.
 */

import { LANDMARK_ORDERS, type LandmarkOrder } from "./landmark-order";

function storageKey(boxSlug: string): string {
  return `landmark-menu-order:${boxSlug}`;
}

const KNOWN_ORDERS: ReadonlySet<string | null> = new Set(LANDMARK_ORDERS);

function isLandmarkOrder(value: string | null): value is LandmarkOrder {
  return KNOWN_ORDERS.has(value);
}

export function readLandmarkOrder(boxSlug: string): LandmarkOrder {
  if (typeof window === "undefined") return "chat";
  try {
    const stored = window.localStorage.getItem(storageKey(boxSlug));
    return isLandmarkOrder(stored) ? stored : "chat";
  } catch (_e) {
    return "chat";
  }
}

export function writeLandmarkOrder(boxSlug: string, order: LandmarkOrder): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey(boxSlug), order);
  } catch (_e) {
    // Storage unavailable: the order holds for this page load only.
  }
}
