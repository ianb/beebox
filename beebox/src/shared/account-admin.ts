/** What the login process answers about local accounts (`webapp/routes/auth/account-admin.ts`), and how Admin reads it. */

export interface AccountStatus {
  /** The local accounts among the emails asked about. */
  accounts: { email: string; role: "owner" | "member" }[];
  /** Whether Google sign-in is configured. */
  googleLogin: boolean;
}

export interface InviteLink {
  invitePath: string;
  expiresAt: number;
}

export interface PasswordResetLink {
  resetPath: string;
  expiresAt: number;
}

export type AllowedUserKind = "local-member" | "local-owner" | "owner-entry" | "access-only" | "unknown";

/** How one allowed email signs in. `unknown` when the account status could not be loaded. */
export function allowedUserKind(
  email: string,
  context: { ownerEmail: string | null; accounts: AccountStatus["accounts"] | null },
): AllowedUserKind {
  if (email === context.ownerEmail) return "owner-entry";
  if (context.accounts === null) return "unknown";
  switch (context.accounts.find((account) => account.email === email)?.role) {
    case "member": return "local-member";
    case "owner": return "local-owner";
    case undefined: return "access-only";
  }
}
