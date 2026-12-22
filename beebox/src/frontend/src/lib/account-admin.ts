/**
 * Account administration calls. They go to the login process at `/auth/*`, as
 * the password change does, because a box may not read the account store
 * (`webapp/routes/auth/account-admin.ts`).
 */

import type { AccountStatus, InviteLink, PasswordResetLink } from "@shared/account-admin";
import { isRecord } from "@shared/is-record";
import { withBase } from "../api";

class AccountAdminError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccountAdminError";
  }
}

async function post<T>(path: string, body: object): Promise<T> {
  const response = await fetch(withBase(path), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (response.ok) return response.json();
  // A proxy's error page is not JSON; its status still names the failure.
  const answer: unknown = await response.json().catch(() => null);
  const reason = isRecord(answer) && typeof answer.error === "string" ? answer.error : `The server answered ${response.status}.`;
  throw new AccountAdminError(reason);
}

export function fetchAccountStatus(emails: string[]): Promise<AccountStatus> {
  return post("/auth/account-status", { emails });
}

export function createInviteLink(input: { box: string; email?: string }): Promise<InviteLink> {
  return post("/auth/invites", input);
}

export function createPasswordResetLink(input: { box: string; email: string }): Promise<PasswordResetLink> {
  return post("/auth/password-resets", input);
}
