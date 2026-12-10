/**
 * Sources that share a login. A `session` label on several sources names one
 * login in the box browser. While one of them is logged out, the others wait
 * in place of each failing in turn, and the person hears once. See
 * plan:web-data-sources (Track E).
 */

import { loadSource } from "../declare.js";
import type { StoreMeta } from "../state.js";
import { loadStore } from "../store/core.js";
import { listSourceNames } from "../summary.js";

/** While a peer is logged out, another source of the session tries again this often. */
const RETRY_MS = 3_600_000;

export interface SessionState {
  /** A peer is logged out and tried within the last hour: this run should wait. */
  wait: boolean;
  /** A peer already told the person about the login. */
  noticed: boolean;
}

function loggedOut(meta: StoreMeta): boolean {
  return meta.episode?.failure.kind === "auth-required";
}

/** What the other sources with this session label say about the login. */
export interface SessionInput {
  name: string;
  session: string | undefined;
  now: string;
  /** When this source last read the site. A peer's logout from before that is an old login, since restored. */
  lastOk?: string | undefined;
}

export async function sessionState(boxRoot: string, { name, session, now, lastOk }: SessionInput): Promise<SessionState> {
  const state: SessionState = { wait: false, noticed: false };
  if (session === undefined) return state;
  for (const peer of await listSourceNames(boxRoot)) {
    if (peer === name) continue;
    const source = await loadSource(boxRoot, peer);
    // A stopped or finished peer does not run, so its last state says nothing about the login now.
    if (source.fields.session !== session || source.status !== "active") continue;
    const { meta } = await loadStore(source.paths.storeDir);
    if (!loggedOut(meta) || meta.episode === undefined) continue;
    if (lastOk !== undefined && meta.episode.since <= lastOk) continue;
    if (meta.episode.notifiedAt !== undefined) state.noticed = true;
    if (meta.lastAttempt !== undefined && Date.parse(now) - Date.parse(meta.lastAttempt) < RETRY_MS) state.wait = true;
  }
  return state;
}
