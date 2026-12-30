/**
 * What a view that no longer loads keeps: the card types it renders and the
 * surfaces it renders them on (plan:view-failures-visible).
 *
 * Without this, a view with a typo loses its cards to the built-in display and
 * nobody sees an error. The claim comes from the last version that loaded in
 * this process; after a restart, from the source text.
 */

import * as path from "node:path";
import { readLiteralListExport } from "../../../core/views/literal-lists.js";
import type { ViewMeta } from "../../../core/views/types.js";

export type ViewClaim = Pick<ViewMeta, "rendersCardTypes" | "modes" | "trial"> & Partial<Pick<ViewMeta, "name">>;

const VIEW_MODES = ["page", "chat", "strip"] as const satisfies ReadonlyArray<ViewMeta["modes"][number]>;

/** The claim of each view's last loadable version, by view file path. */
const lastClaims = new Map<string, ViewClaim>();

export function rememberClaim(viewPath: string, claim: Pick<ViewMeta, "rendersCardTypes" | "modes" | "trial" | "name">): void {
  lastClaims.set(viewPath, { rendersCardTypes: claim.rendersCardTypes, modes: claim.modes, trial: claim.trial, name: claim.name });
}

/** Drop the claims of files gone from `viewsDir`: a later file at the same path starts with none. */
export function forgetMissingClaims(viewsDir: string, files: readonly string[]): void {
  for (const viewPath of lastClaims.keys()) {
    if (path.dirname(viewPath) === viewsDir && !files.includes(path.basename(viewPath))) lastClaims.delete(viewPath);
  }
}

/**
 * Whether broken source says the view is a trial. The source as it is now
 * decides, so an edit that adds the mark and breaks the view does not take over
 * the card. A value that is not a plain boolean counts as a trial.
 */
function trialInSource(source: string): boolean {
  const written = /^[\t ]*export\s+const\s+trial\b([^\n;]*)/m.exec(source)?.[1];
  return written !== undefined && !/=\s*false\s*(?:\/\/.*)?$/.test(written);
}

/** The claim a view keeps while it does not load. */
export function claimOfBrokenView(viewPath: string, source: string): ViewClaim {
  const last = lastClaims.get(viewPath);
  const trial = trialInSource(source);
  if (last !== undefined) return { ...last, trial };
  const written = readLiteralListExport(source, "modes");
  const modes = VIEW_MODES.filter((mode) => written?.includes(mode));
  return {
    rendersCardTypes: readLiteralListExport(source, "rendersCardTypes") ?? [],
    modes: modes.length > 0 ? modes : ["page"],
    trial,
  };
}
