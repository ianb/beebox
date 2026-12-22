// # Owner-only account administration on the login surface
//
// `/auth/account-status`, `/auth/invites` and `/auth/password-resets` serve the
// Admin page from the process that owns the account store. Only the owner's own
// session cookie opens them.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, str } from "@ianbicking/tap-check/check";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeTestServer, TEST_SLUG } from "../../../helpers/test-route-server.js";
import { BROWSER_PASS_COOKIE } from "../../../../src/core/browser/pass.js";
import { COOKIE_NAME, signSession } from "../../../../src/webapp/auth.js";
import { addUser } from "../../../../src/webapp/local-users.js";

process.env.BBX_AUTH_SCRYPT_N = "1024";
process.env.BBX_SESSION_SECRET = "account-admin-test-secret";
process.env.BBX_OWNER_EMAIL = "Owner@Example.com";
delete process.env.BBX_HUB_SECRET;

const session = (email: string) => `${COOKIE_NAME}=${signSession({ email, name: email })}`;

async function setup(t: Test) {
  const dir = await mkdtemp(join(tmpdir(), "bbx-account-admin-"));
  process.env.BBX_AUTH_FILE = join(dir, "auth.json");
  const ctx = await makeTestServer({ openAccess: false });
  t.teardown(async () => {
    await ctx.cleanup();
    await rm(dir, { recursive: true, force: true });
  });
  const post = async (url: string, request: { body: object; headers?: Record<string, string> }) => {
    const response = await ctx.server.inject({
      method: "POST",
      url,
      headers: { cookie: session("owner@example.com"), "content-type": "application/json", ...request.headers },
      payload: JSON.stringify(request.body),
    });
    return { status: response.statusCode, body: response.json() };
  };
  return { ctx, post };
}

void test("only the owner's session cookie opens the routes", async (t) => {
  const { post } = await setup(t);
  await addUser({ email: "member@example.com", name: "Member", password: "member-password", role: "member" });
  const signInFirst = { status: 401, body: { error: "Sign in as the owner in a web browser to manage accounts." } };
  for (const [url, body] of [
    ["/auth/account-status", { emails: ["member@example.com"] }],
    ["/auth/invites", { box: TEST_SLUG }],
    ["/auth/password-resets", { box: TEST_SLUG, email: "member@example.com" }],
  ] as const) {
    t.check({
      url,
      signedOut: await post(url, { body, headers: { cookie: "" } }),
      hubHeaderOutsideHubMode: await post(url, { body, headers: { cookie: "", "x-bbx-authenticated-email": "owner@example.com" } }),
      member: await post(url, { body, headers: { cookie: session("member@example.com") } }),
      // The box browser acts as the agent, even beside the owner's session.
      boxBrowser: await post(url, { body, headers: { cookie: `${session("owner@example.com")}; ${BROWSER_PASS_COOKIE}=anything` } }),
    }, {
      url,
      signedOut: signInFirst,
      hubHeaderOutsideHubMode: signInFirst,
      member: { status: 403, body: { error: "Only the owner can manage accounts." } },
      boxBrowser: { status: 403, body: { error: "The box's own browser cannot manage accounts." } },
    });
  }
  // What a cross-site page can send without a preflight.
  t.check((await post("/auth/invites", { body: { box: TEST_SLUG }, headers: { "content-type": "text/plain" } })).status, 415);
});

void test("status names only the accounts asked about", async (t) => {
  const { post } = await setup(t);
  await addUser({ email: "member@example.com", name: "Member", password: "member-password", role: "member" });
  await addUser({ email: "other@example.com", name: "Other", password: "other-password", role: "member" });
  t.check(await post("/auth/account-status", { body: { emails: [" Member@Example.com ", "nobody@example.com"] } }), {
    status: 200,
    body: { accounts: [{ email: "member@example.com", role: "member" }], googleLogin: false },
  });
});

void test("invites and resets are refused for the wrong person or box", async (t) => {
  const { ctx, post } = await setup(t);
  await addUser({ email: "member@example.com", name: "Member", password: "member-password", role: "member" });
  await addUser({ email: "elsewhere@example.com", name: "Elsewhere", password: "other-password", role: "member" });
  await ctx.seed("_config/box.json", JSON.stringify({ allowedEmails: ["Member@example.com", "google@example.com"] }));

  t.check(await post("/auth/invites", { body: { box: TEST_SLUG, email: "New@Example.com" } }), {
    status: 200,
    body: { invitePath: str`/auth/invite?token=${any(String)}`, expiresAt: any(Number) },
  });
  const cannotInvite = { status: 409, body: { error: "That email cannot be invited." } };
  t.check(await post("/auth/invites", { body: { box: TEST_SLUG, email: "member@example.com" } }), cannotInvite);
  t.check(await post("/auth/invites", { body: { box: TEST_SLUG, email: "OWNER@example.com" } }), cannotInvite);
  t.check((await post("/auth/invites", { body: { box: "no-such-box" } })).status, 404);
  t.check((await post("/auth/invites", { body: { box: TEST_SLUG, email: "not-an-email" } })).status, 400);

  t.check(await post("/auth/password-resets", { body: { box: TEST_SLUG, email: "member@example.com" } }), {
    status: 200,
    body: { resetPath: str`/auth/reset-password?token=${any(String)}`, expiresAt: any(Number) },
  });
  // A member of another box, and a listed person with no password account.
  t.check((await post("/auth/password-resets", { body: { box: TEST_SLUG, email: "elsewhere@example.com" } })).status, 404);
  t.check((await post("/auth/password-resets", { body: { box: TEST_SLUG, email: "google@example.com" } })).status, 404);
});

void test("an unreadable link store is a 503 that names no path", async (t) => {
  const { post } = await setup(t);
  await writeFile(`${String(process.env.BBX_AUTH_FILE)}.invites.json`, "not json", { mode: 0o600 });
  const original = console.error;
  console.error = () => {};
  t.teardown(() => { console.error = original; });
  t.check(await post("/auth/invites", { body: { box: TEST_SLUG } }), { status: 503, body: { error: "The account store is unavailable." } });
});
