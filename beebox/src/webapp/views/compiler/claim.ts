/**
 * What a view that no longer loads keeps: the card types it renders and the
 * surfaces it renders them on (plan:view-failures-visible).
 *
 * Without this, a view with a typo loses its cards to the built-in display and
 * nobody sees an error. The claim comes from the last version that loaded in
 * this process; after a restart, from the source text.
 */

import * as path from "node:path";
import type { ViewMeta } from "../../../core/views/types.js";

export type ViewClaim = Pick<ViewMeta, "rendersCardTypes" | "modes" | "trial"> & Partial<Pick<ViewMeta, "name">>;

const VIEW_MODES = ["page", "chat", "strip"] as const satisfies ReadonlyArray<ViewMeta["modes"][number]>;

/** The claim of each view's last loadable version, by view file path. */
const lastClaims = new Map<string, ViewClaim>();

/**
 * The two exports a claim is made of, as a whole list written in place: a
 * `["recipe"].slice(1)` is not one, on one line or two.
 */
const LIST_EXPORTS = {
  rendersCardTypes: /^[\t ]*export\s+const\s+rendersCardTypes\s*(?::[^\n=]+)?=\s*\[([^\]]*)](?:\s*as\s+const)?[\t ]*(?:;|$(?!\s*[(.?[]))/m,
  modes: /^[\t ]*export\s+const\s+modes\s*(?::[^\n=]+)?=\s*\[([^\]]*)](?:\s*as\s+const)?[\t ]*(?:;|$(?!\s*[(.?[]))/m,
};

/**
 * The value of a top-level `export const <name> = ["a", "b"]` in source that
 * need not parse. Null for anything but a list of plain string literals: a
 * guess at a computed list could hand the view another view's cards.
 */
export function readLiteralListExport(source: string, name: keyof typeof LIST_EXPORTS): string[] | null {
  const body = LIST_EXPORTS[name].exec(source)?.[1];
  if (body === undefined) return null;
  const items = body.split(",").map((item) => item.trim());
  if (items.at(-1) === "") items.pop();
  const values: string[] = [];
  for (const item of items) {
    const literal = /^(["'])([^"'\\]*)\1$/.exec(item)?.[2];
    if (literal === undefined) return null;
    values.push(literal);
  }
  return values;
}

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
