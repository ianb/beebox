// # Accounts on a host where the box and the hub have separate homes
//
// On a unit host each box runs as its own OS user and the hub as another, so
// the hub's account store is unreadable to the box and the box's config is
// unwritable to the hub. A real box process here has its own `HOME` and no
// `BBX_AUTH_FILE`; the hub sees only the box's published metadata and socket.
//
// The reported failure (2026-12-21): Admin minted the invite in the box process,
// which wrote it to the box user's home, and the hub answered the link with 410.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, str } from "@ianbicking/tap-check/check";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COOKIE_NAME, signSession } from "../../src/webapp/auth.js";
import { startBoxBehindHub } from "./support/box-behind-hub.js";

const OWNER = "owner@example.com";
const MEMBER = "kiosk@example.com";

const hubHome = await mkdtemp(join(tmpdir(), "bbx-split-hub-home-"));
process.env.BBX_AUTH_FILE = join(hubHome, ".bbx-auth.json");
process.env.BBX_OWNER_EMAIL = OWNER;
process.env.BBX_AUTH_SCRYPT_N = "1024";

function form(fields: Record<string, string>): RequestInit {
  return {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  };
}

/** The `name=value` of the session cookie a response set. */
function sessionOf(response: Response): string {
  return response.headers.getSetCookie().find((cookie) => cookie.startsWith(`${COOKIE_NAME}=`))?.split(";", 1)[0] ?? "";
}

function tokenOf(path: string): string {
  return new URL(path, "http://hub").searchParams.get("token") ?? "";
}

void test("an invite and a password reset made in Admin work when the box and the hub have separate homes", async (t) => {
  const host = await startBoxBehindHub({ ownerEmail: OWNER });
  t.teardown(async () => {
    await host.stop();
    await rm(hubHome, { recursive: true, force: true });
  });
  const ownerCookie = `${COOKIE_NAME}=${signSession({ email: OWNER, name: "Owner" })}`;
  const asOwner = async (path: string, body: object) => {
    const response = await fetch(`${host.hubUrl}${path}`, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const openBox = async (cookie: string) =>
    (await fetch(`${host.hubUrl}/${host.slug}/api/trpc/status.navStatus`, { headers: { cookie }, redirect: "manual" })).status;

  const invite = await asOwner("/auth/invites", { box: host.slug, email: MEMBER });
  t.check(invite, { status: 200, body: { invitePath: str`/auth/invite?token=${any(String)}`, expiresAt: any(Number) } });

  const accepted = await fetch(`${host.hubUrl}/auth/invite`, form({
    token: tokenOf(invite.body.invitePath),
    name: "Kiosk",
    password: "kiosk-password",
    confirmPassword: "kiosk-password",
  }));
  t.check(
    { status: accepted.status, location: accepted.headers.get("location") },
    { status: 302, location: `/${host.slug}/` },
  );

  // The box wrote and committed its own list, and lets the new member in.
  t.check(JSON.parse(await host.box.read("_config/box.json")), { allowedEmails: [MEMBER] });
  t.check(await openBox(sessionOf(accepted)), 200);
  // Signed in at the hub is not enough: the box refuses someone it does not list.
  t.check(await openBox(`${COOKIE_NAME}=${signSession({ email: "stranger@example.com", name: "Stranger" })}`), 403);

  // The hub's store answers what Admin shows about the member.
  t.check(await asOwner("/auth/account-status", { emails: [MEMBER, "stranger@example.com"] }), {
    status: 200,
    body: { accounts: [{ email: MEMBER, role: "member" }], googleLogin: false },
  });

  const reset = await asOwner("/auth/password-resets", { box: host.slug, email: MEMBER });
  t.check(reset, { status: 200, body: { resetPath: str`/auth/reset-password?token=${any(String)}`, expiresAt: any(Number) } });
  const redeemed = await fetch(`${host.hubUrl}/auth/reset-password`, form({
    token: tokenOf(reset.body.resetPath),
    password: "new-kiosk-password",
    confirmPassword: "new-kiosk-password",
  }));
  t.check(redeemed.status, 302);
  // The reset ends the session the invite started.
  t.check(await openBox(sessionOf(accepted)), 401);

  // An open invite reads the box's published list before the grant. The page the
  // invitee lands on asks for their boxes at once, so that read must not linger.
  const open = await asOwner("/auth/invites", { box: host.slug });
  const guest = await fetch(`${host.hubUrl}/auth/invite`, form({
    token: tokenOf(open.body.invitePath),
    email: "guest@example.com",
    name: "Guest",
    password: "guest-password",
    confirmPassword: "guest-password",
  }));
  const boxes = await fetch(`${host.hubUrl}/api/boxes`, { headers: { cookie: sessionOf(guest) } });
  t.check((await boxes.json()).boxes.map((box: { slug: string }) => box.slug), [host.slug]);

  // The box process created neither store in its own home.
  t.check((await readdir(host.boxHome)).filter((name) => name.startsWith(".bbx-auth")), []);
});
