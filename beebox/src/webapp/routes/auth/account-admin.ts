/**
 * Owner-only account administration: what a box's Admin page asks about local
 * accounts, and the invite and password-reset links it creates.
 *
 * These routes are on the login surface, not in a box's tRPC tree, because only
 * the login process owns the account and capability stores. On a unit host a box
 * runs as its own OS user: it cannot read the stores, and a link minted there
 * lands in a file the hub never opens (plan:hub-owned-accounts).
 *
 *   POST /auth/account-status   {emails}      -> {accounts, googleLogin}
 *   POST /auth/invites          {box, email?} -> {invitePath, expiresAt}
 *   POST /auth/password-resets  {box, email}  -> {resetPath, expiresAt}
 */

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AccountStatus, InviteLink, PasswordResetLink } from "../../../shared/account-admin.js";
import { BROWSER_PASS_COOKIE } from "../../../core/browser/pass.js";
import { getLoginGoogleClientCreds } from "../../../google/auth.js";
import { parseCookieHeaderAll } from "../../../lib/cookies.js";
import { getOwnerEmail, resolveRequestIdentity } from "../../auth.js";
import {
  AuthCapabilityCapacityError,
  AuthCapabilityStoreError,
  mintAuthInvite,
  mintAuthPasswordReset,
} from "./capabilities.js";
import { readAllowedEmails } from "../../box-access.js";
import { canonicalizeEmail, getLocalUser, listUsers } from "../../local-users.js";
import { AuthStoreUnavailableError } from "../../local-users-errors.js";
import type { BoxSpec } from "../../server-types.js";
import { readAuthJsonBody } from "./password-post.js";

const emailField = z.string().max(254).transform(canonicalizeEmail).refine((email) => email.includes("@"));
const statusBody = z.strictObject({ emails: z.array(z.string().max(254)).max(500) });
const inviteBody = z.strictObject({ box: z.string(), email: emailField.optional() });
const resetBody = z.strictObject({ box: z.string(), email: emailField });

/** An answer other than success, thrown by a handler and sent by `ownerRoute`. */
class AccountAdminRefusalError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "AccountAdminRefusalError";
  }
}

/**
 * The signed-in owner's email. Only a session cookie counts. The browse key and
 * a paired phone are not a person this process can verify, and a request with a
 * box browser pass acts as the agent whatever else it carries, so the pass need
 * not even be valid to be refused.
 */
function requireOwner(request: FastifyRequest): string {
  if (parseCookieHeaderAll(request.headers.cookie)[BROWSER_PASS_COOKIE] !== undefined) {
    throw new AccountAdminRefusalError(403, "The box's own browser cannot manage accounts.");
  }
  const identity = resolveRequestIdentity(request, { openAccess: request.server.openAccess });
  if (identity.source === "unavailable") throw new AccountAdminRefusalError(503, "The account store is unavailable.");
  if (identity.source !== "cookie" || identity.email === null) {
    throw new AccountAdminRefusalError(401, "Sign in as the owner in a web browser to manage accounts.");
  }
  if (identity.email !== getOwnerEmail()) throw new AccountAdminRefusalError(403, "Only the owner can manage accounts.");
  return identity.email;
}

/** Another site can send a form or plain text without a preflight, but not JSON. */
function requireJson(request: FastifyRequest): void {
  const essence = (request.headers["content-type"] ?? "").split(";", 1)[0]?.trim().toLowerCase();
  if (essence !== "application/json") throw new AccountAdminRefusalError(415, "Send application/json.");
}

async function readBody<S extends z.ZodType>(request: FastifyRequest, schema: S): Promise<z.output<S>> {
  let raw: unknown;
  try {
    raw = await readAuthJsonBody(request);
  } catch (_error) {
    throw new AccountAdminRefusalError(400, "Invalid request.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new AccountAdminRefusalError(400, "Invalid request. Check the email address.");
  return parsed.data;
}

function refusalFor(error: unknown): AccountAdminRefusalError | null {
  if (error instanceof AccountAdminRefusalError) return error;
  if (error instanceof AuthCapabilityCapacityError) {
    return new AccountAdminRefusalError(429, "Too many live links; wait for one to expire.");
  }
  if (error instanceof AuthCapabilityStoreError || error instanceof AuthStoreUnavailableError) {
    console.error("[auth-admin] refused, store unavailable:", error);
    return new AccountAdminRefusalError(503, "The account store is unavailable.");
  }
  return null;
}

/** Register one owner-only JSON POST; `handle` runs only for the owner. */
function ownerRoute<S extends z.ZodType, R extends object>(
  server: FastifyInstance,
  route: { path: string; body: S; handle: (body: z.output<S>, owner: string) => Promise<R> },
): void {
  server.post(route.path, async (request: FastifyRequest, reply: FastifyReply) => {
    void reply.header("Cache-Control", "no-store");
    try {
      const owner = requireOwner(request);
      requireJson(request);
      return await reply.send(await route.handle(await readBody(request, route.body), owner));
    } catch (error) {
      const refusal = refusalFor(error);
      if (refusal === null) throw error;
      return reply.status(refusal.status).send({ error: refusal.message });
    }
  });
}

export function registerAccountAdminRoutes(server: FastifyInstance, boxes: BoxSpec[]): void {
  const boxFor = (slug: string): BoxSpec => {
    const box = boxes.find((candidate) => candidate.slug === slug);
    if (box === undefined) throw new AccountAdminRefusalError(404, "Unknown box.");
    return box;
  };

  ownerRoute(server, {
    path: "/auth/account-status",
    body: statusBody,
    handle: async ({ emails }): Promise<AccountStatus> => {
      const asked = new Set(emails.map(canonicalizeEmail));
      return {
        accounts: listUsers().filter((user) => asked.has(user.email)).map(({ email, role }) => ({ email, role })),
        googleLogin: getLoginGoogleClientCreds() !== null,
      };
    },
  });

  ownerRoute(server, {
    path: "/auth/invites",
    body: inviteBody,
    handle: async ({ box, email }, owner): Promise<InviteLink> => {
      const { boxRoot } = boxFor(box);
      if (email !== undefined && (email === owner || getLocalUser(email) !== null)) {
        throw new AccountAdminRefusalError(409, "That email cannot be invited.");
      }
      const invite = await mintAuthInvite({ boxRoot, createdBy: owner, email });
      return { invitePath: `/auth/invite?token=${encodeURIComponent(invite.token)}`, expiresAt: invite.expiresAt };
    },
  });

  ownerRoute(server, {
    path: "/auth/password-resets",
    body: resetBody,
    handle: async ({ box, email }, owner): Promise<PasswordResetLink> => {
      const { boxRoot } = boxFor(box);
      const allowed = await readAllowedEmails(boxRoot, { fresh: true });
      if (getLocalUser(email)?.role !== "member" || allowed?.includes(email) !== true) {
        throw new AccountAdminRefusalError(404, "That member cannot be reset from this box.");
      }
      const reset = await mintAuthPasswordReset({ boxRoot, createdBy: owner, email });
      return { resetPath: `/auth/reset-password?token=${encodeURIComponent(reset.token)}`, expiresAt: reset.expiresAt };
    },
  });
}
