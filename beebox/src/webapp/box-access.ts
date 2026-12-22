/**
 * Per-box access predicate: the fail-closed "owner-only when
 * `allowedEmails` is missing/empty" rule. Factored out (Track D, chunk D3 —
 * `plan:boxes-as-packages-v2`) so it lives in exactly one place
 * instead of being copied at each call site: the box's own ACL check
 * (`server-box-scope.ts`'s `addBoxAuthHook`), its `/auth/me`
 * accessible-boxes list (`routes/auth.ts`), the root `/api/boxes` listing
 * (`server-root.ts`), and the hub's box picker (`src/hub/server/box-picker.ts`).
 */

import { loadBoxConfigResult } from "../core/box/config.js";
import { forgetHubMeta, hubMetaReadsEnabled, readHubMeta } from "../core/hub-meta.js";
import { canonicalizeEmail } from "./local-users.js";
import { normalizeAllowedEmails } from "./box-config-write.js";

/**
 * The box's allowed emails, canonical, or `null` when this process cannot know
 * them: a unit host's hub with no readable metadata, or a config that does not
 * parse. `null` is not an empty list. A gate reads it as "nobody"; a caller that
 * needs an email to be absent must refuse.
 *
 * A unit host's hub reads the list the box published for it, the same list as
 * `_config/box.json` holds (`core/hub-meta.ts`). `fresh` skips the one-second
 * cache; use it when the answer creates something that outlives the cache.
 */
export async function readAllowedEmails(boxRoot: string, options?: { fresh: boolean }): Promise<string[] | null> {
  if (hubMetaReadsEnabled()) {
    if (options?.fresh === true) forgetHubMeta(boxRoot);
    const meta = readHubMeta(boxRoot);
    return meta === undefined ? null : normalizeAllowedEmails(meta.allowedEmails);
  }
  const result = await loadBoxConfigResult(boxRoot);
  if (result.status === "invalid") return null;
  return result.status === "absent" ? [] : normalizeAllowedEmails(result.config.allowedEmails ?? []);
}

/**
 * True when `email` may access the box at `boxRoot`: always true for the
 * configured owner, otherwise true only when the box's `allowedEmails`
 * explicitly lists it. Missing/empty `allowedEmails` means owner-only —
 * fail closed, not open to any authenticated user.
 */
export async function canAccessBox({
  boxRoot,
  email,
  ownerEmail,
}: {
  boxRoot: string;
  email: string;
  ownerEmail: string | null;
}): Promise<boolean> {
  const canonicalEmail = canonicalizeEmail(email);
  if (ownerEmail && canonicalEmail === canonicalizeEmail(ownerEmail)) return true;
  return (await readAllowedEmails(boxRoot))?.includes(canonicalEmail) === true;
}

/**
 * Filter `boxes` down to the ones `email` may access, via `canAccessBox`.
 * The one place that loop is written -- shared by the root `/api/boxes`
 * listing (`server-root.ts`), the hub's `/api/boxes` (`src/hub/server/core.ts`),
 * and the hub's box picker (`src/hub/server/box-picker.ts`) so they can't drift into
 * three different filtering rules.
 */
export async function filterAccessibleBoxes<T extends { boxRoot: string }>({
  boxes,
  email,
  ownerEmail,
}: {
  boxes: T[];
  email: string;
  ownerEmail: string | null;
}): Promise<T[]> {
  const accessible: T[] = [];
  for (const box of boxes) {
    if (await canAccessBox({ boxRoot: box.boxRoot, email, ownerEmail })) accessible.push(box);
  }
  return accessible;
}
