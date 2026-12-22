/** Public invite inspection and acceptance routes. */

import * as crypto from "node:crypto";
import * as path from "node:path";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { BoxSpec, GrantAccess } from "../../server-types.js";
import {
  AuthCapabilityStoreError,
  consumeAuthInvite,
  inspectAuthInvite,
  type AuthInvite,
} from "./capabilities.js";
import { getOwnerEmail } from "../../auth.js";
import { readAllowedEmails } from "../../box-access.js";
import { renderInvitePage, renderInvitePartialPage, renderInviteRetryPage, renderInviteUnavailablePage } from "./invite-page.js";
import { addInvitedMemberWithPasswordHash, canonicalizeEmail, getLocalUser, listUsers, type LocalUser } from "../../local-users.js";
import { hashPassword, type StoredScrypt } from "../../local-users-scrypt.js";
import { resetLocalUserCache } from "../../local-users-cache.js";
import { loginThrottle } from "./login-throttle.js";
import { readBasePrefix } from "../../base-prefix.js";
import { isFormRequest, readAuthFormBody, setSessionCookie } from "./password-post.js";

const inviteFieldsSchema = z.object({
  token: z.string().min(1).max(256),
  email: z.string().max(254).optional(),
  name: z.string().min(1).max(200),
  password: z.string().min(8).max(1024),
  confirmPassword: z.string().max(1024),
});

export interface AuthInviteRouteOptions {
  boxes: BoxSpec[];
  grantAccess: GrantAccess;
}

class AllowedEmailsUnknownError extends Error {
  constructor(slug: string) {
    super(`The allowed emails of box/${slug} are unreadable; refusing to treat an address as unclaimed.`);
    this.name = "AllowedEmailsUnknownError";
  }
}

function responseHeaders(reply: FastifyReply): FastifyReply {
  return reply.header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer");
}

function tokenThrottleKey(token: string): string {
  return `invite:${crypto.createHash("sha256").update(token).digest("hex")}`;
}

type InviteFieldsResult =
  | { status: "valid"; fields: z.infer<typeof inviteFieldsSchema> }
  | { status: "invalid"; token: string };

async function readFields(request: FastifyRequest): Promise<InviteFieldsResult> {
  try {
    const params = await readAuthFormBody(request);
    const token = params.get("token") ?? "";
    const parsed = inviteFieldsSchema.safeParse({
      token,
      email: params.get("email") ?? undefined,
      name: params.get("name") ?? "",
      password: params.get("password") ?? "",
      confirmPassword: params.get("confirmPassword") ?? "",
    });
    if (!parsed.success || parsed.data.password !== parsed.data.confirmPassword) {
      return { status: "invalid", token: token.length <= 256 ? token : "" };
    }
    return { status: "valid", fields: parsed.data };
  } catch (_error) {
    return { status: "invalid", token: "" };
  }
}

function targetBox(boxes: BoxSpec[], invite: AuthInvite): BoxSpec | null {
  return boxes.find((box) => path.resolve(box.boxRoot) === path.resolve(invite.boxRoot)) ?? null;
}

async function openEmailIsClaimable(options: { boxes: BoxSpec[]; email: string }): Promise<boolean> {
  const email = canonicalizeEmail(options.email);
  if (email === getOwnerEmail()) return false;
  if (listUsers().some((user) => user.email === email)) return false;
  for (const box of options.boxes) {
    const allowed = await readAllowedEmails(box.boxRoot, { fresh: true });
    if (allowed === null) throw new AllowedEmailsUnknownError(box.slug);
    if (allowed.includes(email)) return false;
  }
  return true;
}

async function classifyInviteEmail(options: {
  boxes: BoxSpec[];
  invite: AuthInvite;
  submittedEmail?: string | undefined;
}): Promise<{ email: string; status: "claimable" | "collision" | "malformed" }> {
  const email = canonicalizeEmail(options.invite.email ?? options.submittedEmail ?? "");
  if (!email.includes("@")) return { email, status: "malformed" };
  const claimable = options.invite.email
    ? email !== getOwnerEmail() && !listUsers().some((user) => user.email === email)
    : await openEmailIsClaimable({ boxes: options.boxes, email });
  return { email, status: claimable ? "claimable" : "collision" };
}

function genericFailure(options: {
  reply: FastifyReply;
  prefix: string;
  token: string;
  email?: string | undefined;
  status?: number | undefined;
}): FastifyReply {
  return responseHeaders(options.reply)
    .status(options.status ?? 400)
    .type("text/html")
    .send(
      renderInvitePage({
        prefix: options.prefix,
        token: options.token,
        ...(options.email === undefined ? {} : { email: options.email }),
        error: true,
      }),
    );
}

function storeUnavailable(reply: FastifyReply): FastifyReply {
  return responseHeaders(reply).status(503).type("text/html").send(renderInviteRetryPage());
}

/** Hash under the global slot, held for the hash alone: a slow box must not block other logins. */
async function hashInSlot(password: string): Promise<StoredScrypt> {
  try {
    return await hashPassword(password);
  } finally {
    loginThrottle.releaseHashSlot();
  }
}

/** The account exists: add it to the box, then sign its person in. */
async function openBoxFor(options: {
  grantAccess: GrantAccess;
  request: FastifyRequest;
  reply: FastifyReply;
  box: BoxSpec;
  member: LocalUser;
}): Promise<FastifyReply> {
  const { grantAccess, request, reply, box, member } = options;
  const { email } = member;
  const prefix = readBasePrefix(request.headers);
  resetLocalUserCache();
  try {
    await grantAccess(box, email);
  } catch (error) {
    console.error(`[auth-invite] account created but the box access grant failed for ${email}:`, error);
    return responseHeaders(reply).status(503).type("text/html").send(renderInvitePartialPage(email));
  }
  loginThrottle.recordSuccess({ ip: request.ip, email });
  // The grant can take as long as a box takes to start. An account removed or
  // reset meanwhile must not get a session made from its new state.
  resetLocalUserCache();
  const current = getLocalUser(email);
  if (current?.gen !== member.gen || current.created !== member.created) return responseHeaders(reply).redirect(`${prefix}/auth/login`);
  setSessionCookie(reply, { request, user: { email: member.email, name: member.name } });
  return responseHeaders(reply).redirect(`${prefix}/${box.slug}/`);
}

async function acceptInvite(options: AuthInviteRouteOptions & {
  request: FastifyRequest;
  reply: FastifyReply;
}): Promise<FastifyReply> {
  const { request, reply, boxes } = options;
  const prefix = readBasePrefix(request.headers);
  const parsedFields = await readFields(request);
  const token = parsedFields.status === "valid" ? parsedFields.fields.token : parsedFields.token;
  if (!token) return genericFailure({ reply, prefix, token: "" });
  const now = Date.now();
  const initialKey = tokenThrottleKey(token);
  const initialDecision = loginThrottle.check({ ip: request.ip, email: initialKey, now });
  if (!initialDecision.allowed) return genericFailure({ reply, prefix, token, status: 429 });

  let inspected;
  try {
    inspected = await inspectAuthInvite({ token, now });
  } catch (error) {
    if (error instanceof AuthCapabilityStoreError) return storeUnavailable(reply);
    throw error;
  }
  if (inspected.status !== "valid") {
    loginThrottle.recordFailure({ ip: request.ip, email: initialKey, now });
    console.warn(`[auth-invite] rejected: category=dead-token ip=${request.ip}`);
    return responseHeaders(reply).status(410).type("text/html").send(renderInviteUnavailablePage());
  }
  const box = targetBox(boxes, inspected.invite);
  if (!box) {
    console.warn(`[auth-invite] valid invite names an unregistered box root: ${inspected.invite.boxRoot}`);
    return responseHeaders(reply).status(410).type("text/html").send(renderInviteUnavailablePage());
  }
  if (parsedFields.status === "invalid") {
    return genericFailure({
      reply,
      prefix,
      token,
      ...(inspected.invite.email === undefined ? {} : { email: inspected.invite.email }),
    });
  }
  const fields = parsedFields.fields;
  const emailResult = await classifyInviteEmail({ boxes, invite: inspected.invite, submittedEmail: fields.email });
  const { email } = emailResult;
  if (emailResult.status === "malformed") {
    return genericFailure({ reply, prefix, token, ...(inspected.invite.email === undefined ? {} : { email }) });
  }
  if (emailResult.status === "collision") {
    loginThrottle.recordFailure({ ip: request.ip, email: initialKey, now });
    console.warn(`[auth-invite] rejected: category=collision ip=${request.ip}`);
    await consumeAuthInvite({ token });
    return responseHeaders(reply).status(410).type("text/html").send(renderInviteUnavailablePage());
  }
  const emailDecision = loginThrottle.check({ ip: request.ip, email, now });
  if (!emailDecision.allowed || !loginThrottle.acquireHashSlot()) {
    return genericFailure({ reply, prefix, token, status: 429 });
  }

  const scrypt = await hashInSlot(fields.password);
  const ownerEmail = getOwnerEmail();
  if (!ownerEmail) return storeUnavailable(reply);
  const stillClaimable = inspected.invite.email
    ? email !== ownerEmail && !listUsers().some((user) => user.email === email)
    : await openEmailIsClaimable({ boxes, email });
  if (!stillClaimable) return genericFailure({ reply, prefix, token });
  let consumed;
  try {
    consumed = await consumeAuthInvite({ token });
  } catch (error) {
    if (error instanceof AuthCapabilityStoreError) return storeUnavailable(reply);
    throw error;
  }
  if (consumed.status !== "consumed") {
    return responseHeaders(reply).status(410).type("text/html").send(renderInviteUnavailablePage());
  }
  let member;
  try {
    member = await addInvitedMemberWithPasswordHash({ email, name: fields.name, scrypt });
  } catch (error) {
    // The link is spent, so "try again" would be wrong.
    console.error(`[auth-invite] invite consumed but no account was created for ${email}:`, error);
    return responseHeaders(reply).status(503).type("text/html").send(renderInviteUnavailablePage());
  }
  return openBoxFor({ ...options, box, member });
}

async function acceptInviteSafely(options: AuthInviteRouteOptions & {
  request: FastifyRequest;
  reply: FastifyReply;
}): Promise<FastifyReply> {
  try {
    return await acceptInvite(options);
  } catch (error) {
    console.error("[auth-invite] acceptance failed closed:", error);
    return storeUnavailable(options.reply);
  }
}

export async function registerAuthInviteRoutes(server: FastifyInstance, options: AuthInviteRouteOptions): Promise<void> {
  const { boxes } = options;
  server.get<{ Querystring: { token?: string; error?: string } }>("/auth/invite", async (request, reply) => {
    const token = request.query.token ?? "";
    let result;
    try {
      result = await inspectAuthInvite({ token });
    } catch (error) {
      if (error instanceof AuthCapabilityStoreError) return storeUnavailable(reply);
      throw error;
    }
    if (result.status !== "valid" || !targetBox(boxes, result.invite)) {
      return responseHeaders(reply).status(410).type("text/html").send(renderInviteUnavailablePage());
    }
    return responseHeaders(reply)
      .type("text/html")
      .send(
        renderInvitePage({
          prefix: readBasePrefix(request.headers),
          token,
          ...(result.invite.email === undefined ? {} : { email: result.invite.email }),
          error: request.query.error === "1",
        }),
      );
  });
  server.post("/auth/invite", async (request, reply) => {
    if (!isFormRequest(request)) {
      return genericFailure({ reply, prefix: readBasePrefix(request.headers), token: "" });
    }
    return acceptInviteSafely({ ...options, request, reply });
  });
}
