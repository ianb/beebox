/**
 * Box-aware request identity: `resolveRequestIdentity` plus one rung the box
 * itself opts into.
 *
 * The browse key (`core/browse-key.ts`) is machine-wide and deliberately
 * nobody, so every owner-gated surface — capture, pairing, most of Settings,
 * every `ownerProcedure`, chat attribution — is unreachable or wrong for
 * exactly the sessions that exist to drive the app (`bin/browse`, tours,
 * journey walks). A box BUILT for that use declares `agentBrowsing: "owner"`
 * in its `_config/box.json`, and inside that box the key resolves to the
 * owner's identity. In a box that never said so the key opens nothing: the
 * request is answered as an anonymous one.
 *
 * Every box-scoped reader of identity calls this, not `resolveRequestIdentity`
 * directly — the key's meaning used to be decided in three places (the box
 * wall, the tRPC context, and by omission in capture/chat-send), and none of
 * them could say "for this box, the owner". Design:
 * `plan:agent-browsing-owner`.
 */

import { loadBoxConfig } from "../core/box/config.js";
import { hubMetaReadsEnabled } from "../core/hub-meta.js";
import { requestHasBrowseKey } from "./browse-key-request.js";
import { requestHasBrowserPass } from "./browser-pass-request.js";
import {
  getOwnerEmail,
  localUserName,
  resolveRequestIdentity,
  type IdentityRequest,
  type RequestIdentity,
} from "./auth.js";

/**
 * Boxes already warned about, keyed by box AND kind of problem: a box can hit
 * one and later the other (a bad value corrected to `"owner"` on a deployment
 * with no owner yet), and one warning must not silence the next.
 */
const warnedBoxes = new Set<string>();

/** The warn-once key for one box and one kind of problem. */
function warnKey(kind: "bad-value" | "no-owner", boxRoot: string): string {
  return `${kind}\u0000${boxRoot}`;
}

function warnOnce(key: string, message: string): void {
  if (warnedBoxes.has(key)) return;
  warnedBoxes.add(key);
  console.warn(message);
}

/**
 * Does this box declare that agent browsing acts as its owner?
 *
 * The value is read narrowly (`=== "owner"`): `_config/box.json` is disk, so any
 * other value is treated as absent and warned about, naming the box and the
 * value. The loader's own `{}`-on-corrupt behavior means a broken config
 * disables the rung, never enables it.
 */
async function boxGrantsBrowseOwner(boxRoot: string): Promise<boolean> {
  const config = await loadBoxConfig(boxRoot);
  const value: unknown = config.agentBrowsing;
  if (value === undefined) return false;
  if (value === "owner") return true;
  warnOnce(
    warnKey("bad-value", boxRoot),
    `[box-identity] Ignoring agentBrowsing: ${JSON.stringify(value)} in ${boxRoot}/_config/box.json — the only supported value is "owner".`,
  );
  return false;
}

/**
 * The person the browse key acts as in this box: the deployment's owner, when
 * the box opted in, else null. It does not check that a request has the key.
 *
 * Null also in a unit host's hub (production): that hub runs outside the box's
 * group and cannot read its setting.
 */
export async function browseKeyOwner(boxRoot: string): Promise<string | null> {
  if (hubMetaReadsEnabled() || !(await boxGrantsBrowseOwner(boxRoot))) return null;
  const owner = getOwnerEmail();
  if (owner === null) {
    warnOnce(
      warnKey("no-owner", boxRoot),
      `[box-identity] ${boxRoot} sets agentBrowsing: "owner", but this deployment has no owner to act as; agent browsing stays unauthenticated.`,
    );
  }
  return owner;
}

/** The boxes a request's browse key opens: none without the key. */
export async function browseKeyBoxes<T extends { boxRoot: string }>(boxes: readonly T[], request: IdentityRequest): Promise<T[]> {
  if (!requestHasBrowseKey(request)) return [];
  const owners = await Promise.all(boxes.map(({ boxRoot }) => browseKeyOwner(boxRoot)));
  return boxes.filter((_box, index) => owners[index] !== null);
}

/**
 * Resolve a request's identity for one box.
 *
 * In order: the box browser pass (nobody, so the request acts as the agent);
 * then a real identity (`hub`/`cookie`) wins; `open` wins; `unavailable`
 * is returned as-is (the browse key must NEVER mask a corrupt credential store
 * — that path fails closed with a 503); then the browse rung, which needs all
 * three of a valid key, the box's opt-in, and a local owner to bind to; else
 * the unauthenticated identity the base resolver produced.
 */
export async function resolveBoxIdentity(opts: {
  boxRoot: string;
  request: IdentityRequest;
  openAccess: boolean;
}): Promise<RequestIdentity> {
  // The box browser pass wins over every person credential on the request: the
  // box's own browser acts as the agent, never as a person whose login it
  // happens to hold (plan:agent-self-view, Track A).
  if (requestHasBrowserPass(opts.boxRoot, opts.request.headers)) return { email: null, name: null, source: null };
  const identity = resolveRequestIdentity(opts.request, { openAccess: opts.openAccess });
  if (identity.email !== null) return identity;
  if (identity.source === "open" || identity.source === "unavailable") return identity;
  if (!requestHasBrowseKey(opts.request)) return identity;
  const owner = await browseKeyOwner(opts.boxRoot);
  if (owner === null) return identity;
  return { email: owner, name: localUserName(owner) ?? owner, source: "browse" };
}
