/**
 * Hooks for the current auth status, backed by a single `/auth/me` fetch.
 *
 * `/auth/me` answers one of three ways: a signed-in user, `{ open: true }`
 * when the server is running with open access (auth wall disabled — only
 * possible for a test-constructed server; a production box is always auth-on),
 * or a 401 (not signed in, auth required). The `open` case is handled here so a
 * signed-out user isn't misread as signed-in; `useCurrentUser` exposes just the
 * signed-in user.
 *
 * The request names the page's box, because an agent's browser is the owner
 * only in a box that allows it. That answer has `agentBrowsing: true`: the
 * owner's identity with no login session behind it.
 *
 * It runs as a react-query query so the several call sites (`AppNav`,
 * `InteractiveChat`, …) share one request per page load instead of each
 * firing its own `fetch` on mount.
 */

import { useQuery } from "@tanstack/react-query";
import { withBase } from "../api";
import { currentBoxSlug } from "../api-core";

export interface CurrentUser {
  email: string;
  name: string;
  picture?: string;
  isOwner: boolean;
  hasPassword: boolean;
  /** An agent's browser acting as the owner: there is no session to sign out of and no password to change. */
  agentBrowsing: boolean;
}

interface AuthMeResponse {
  email?: string;
  name?: string;
  picture?: string;
  isOwner?: boolean;
  hasPassword?: boolean;
  agentBrowsing?: boolean;
  open?: boolean;
}

/**
 * "Not signed in" is a normal answer here, not a failure: a 401 and
 * `{ open: true }` both resolve to `null`. A transport failure is logged and
 * also resolves to null — the app's signed-out rendering is the right
 * degradation, and rejecting would only make every consumer handle it.
 */
async function fetchCurrentUser(boxSlug: string): Promise<CurrentUser | null> {
  let data: AuthMeResponse | null;
  try {
    const resp = await fetch(withBase(`/auth/me?${new URLSearchParams({ box: boxSlug }).toString()}`));
    if (!resp.ok) return null;
    data = await resp.json();
  } catch (e) {
    console.warn("[auth] /auth/me request failed; rendering as signed out", e);
    return null;
  }
  // `{ open: true }` (open-access server) and a 401 both mean "no signed-in
  // user". Only a real user populates the hook.
  if (!data || data.open || !data.email) return null;
  return {
    email: data.email,
    name: data.name ?? data.email,
    picture: data.picture,
    isOwner: data.isOwner ?? false,
    hasPassword: data.hasPassword ?? false,
    agentBrowsing: data.agentBrowsing ?? false,
  };
}

/** The signed-in user, or `null` when signed out (including open mode). */
export function useCurrentUser(): CurrentUser | null {
  const query = useCurrentUserQuery();
  return query.data ?? null;
}

/** Full query state for account settings that must distinguish loading from signed out. */
export function useCurrentUserQuery() {
  const boxSlug = currentBoxSlug();
  return useQuery({ queryKey: ["auth", "me", boxSlug], queryFn: () => fetchCurrentUser(boxSlug) });
}
