// The hub and the browse key (issue 2026-10-09-browse-key-is-not-a-signed-in-owner).
// The key opens a box only when that box's `_config/box.json` says
// `agentBrowsing: "owner"`. The hub then tells the box in `x-bbx-browse-key`,
// beside its secret, and keeps the key itself. Any other box answers a request
// with the key as it answers one with no credential.

import { t as tap, test } from "tap";
import "@ianbicking/tap-check/tap";
import http from "node:http";
import net from "node:net";
import assert from "node:assert/strict";
import * as os from "node:os";
import * as path from "node:path";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { z } from "zod";
import { createHubServer } from "../../src/hub/server/core.js";
import { staticEndpointProvider } from "../../src/hub/endpoints.js";
import { signSession, COOKIE_NAME } from "../../src/webapp/auth.js";
import { BROWSE_KEY_COOKIE } from "../../src/core/browse-key.js";
import { makeTmpBox } from "../helpers/test-helpers.js";

const KEY = "browse-key-for-hub-browse-key-test";
const HUB_SECRET = "hub-secret-for-hub-browse-key-test";
const authDir = await mkdtemp(path.join(os.tmpdir(), "bbx-hub-browse-key-"));
process.env.BBX_BROWSE_API_KEY = KEY;
process.env.BBX_SESSION_SECRET = "session-secret-for-hub-browse-key-test";
process.env.BBX_AUTH_FILE = path.join(authDir, "auth.json");
process.env.BBX_OWNER_EMAIL = "owner@example.com";

/** What reached the box: the hub's headers and the two places a key can ride. */
type EchoRow = Record<"secret" | "browse" | "email" | "open" | "cookie" | "authorization", string | null>;

function echoOf(headers: http.IncomingHttpHeaders): EchoRow {
  const one = (name: string): string | null => {
    const value = headers[name];
    return typeof value === "string" ? value : null;
  };
  return { secret: one("x-bbx-hub-secret"), browse: one("x-bbx-browse-key"), email: one("x-bbx-authenticated-email"), open: one("x-bbx-hub-auth"), cookie: one("cookie"), authorization: one("authorization") };
}

const upgrades: EchoRow[] = [];
const fakeBox = http.createServer((req, res) => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify(echoOf(req.headers)));
});
fakeBox.on("upgrade", (req, socket: net.Socket) => {
  upgrades.push(echoOf(req.headers));
  socket.end("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n");
});

async function listen(server: http.Server): Promise<number> {
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  assert.ok(address && typeof address === "object", "server is listening on a TCP port");
  return address.port;
}

const open = await makeTmpBox();
const plain = await makeTmpBox();
await mkdir(path.join(open.root, "_config"), { recursive: true });
await writeFile(path.join(open.root, "_config", "box.json"), JSON.stringify({ agentBrowsing: "owner" }));
const origin = `http://127.0.0.1:${await listen(fakeBox)}`;
const hub = await createHubServer({
  endpoints: staticEndpointProvider([{ slug: "open", origin }, { slug: "plain", origin }]),
  getHealth: () => ({ status: "ok", boxes: [] }),
  hubSecret: HUB_SECRET,
  boxes: [{ slug: "open", boxRoot: open.root }, { slug: "plain", boxRoot: plain.root }],
  baseUrl: "http://127.0.0.1",
});
const hubPort = await listen(hub);
const keyCookie = `${BROWSE_KEY_COOKIE}=${KEY}`;
const ownerSession = `${COOKIE_NAME}=${signSession({ email: "owner@example.com", name: "Owner" })}`;
const NOTHING: EchoRow = { secret: null, browse: null, email: null, open: null, cookie: null, authorization: null };

tap.teardown(async () => {
  for (const server of [hub, fakeBox]) server.closeAllConnections();
  await Promise.all([hub, fakeBox].map((server) => new Promise<void>((resolve) => { server.close(() => { resolve(); }); })));
  await open.cleanup();
  await plain.cleanup();
  await rm(authDir, { recursive: true, force: true });
});

async function get(url: string, headers: Record<string, string>): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`http://127.0.0.1:${hubPort}${url}`, { headers, redirect: "manual" });
  const text = await response.text();
  return { status: response.status, body: text === "" ? null : JSON.parse(text) };
}

/** The status line of a raw WebSocket upgrade through the hub. */
async function upgrade(url: string, headers: Record<string, string>): Promise<string> {
  const socket = net.connect(hubPort, "127.0.0.1");
  const lines = Object.entries({ host: "127.0.0.1", upgrade: "websocket", connection: "Upgrade", "sec-websocket-version": "13", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==", ...headers })
    .map(([k, v]) => `${k}: ${v}`).join("\r\n");
  socket.write(`GET ${url} HTTP/1.1\r\n${lines}\r\n\r\n`);
  const first = await new Promise<string>((resolve) => { socket.once("data", (chunk: Buffer) => { resolve(chunk.toString("utf8").split("\r\n")[0] ?? ""); }); });
  socket.destroy();
  return first;
}

void test("a box that allows it is told the key was used, and never sees the key", async (t) => {
  const told = { ...NOTHING, secret: HUB_SECRET, browse: "verified" };
  t.check(await get("/open/api/x", { cookie: `a=1; ${keyCookie}` }), { status: 200, body: { ...told, cookie: "a=1" } });
  t.check(await get("/open/api/x", { authorization: `Bearer ${KEY}` }), { status: 200, body: told });
});

void test("any other box refuses the key as it refuses no credential", async (t) => {
  const anonymous = { status: 401, body: { error: "Not authenticated" } };
  t.check(await get("/plain/api/x", { cookie: keyCookie }), anonymous);
  t.check(await get("/plain/api/x", {}), anonymous);
  t.check((await fetch(`http://127.0.0.1:${hubPort}/plain/chat`, { headers: { cookie: keyCookie }, redirect: "manual" })).headers.get("location"), "/auth/login?returnTo=%2Fplain%2Fchat");
});

void test("a client's own copy of the header is removed, over HTTP and WebSocket", async (t) => {
  const forged = { "x-bbx-browse-key": "verified", "X-BBX-Hub-Secret": HUB_SECRET };
  t.check((await get("/open/api/x", forged)).status, 401);
  t.check(await upgrade("/open/api/trpc", forged), "HTTP/1.1 401 Unauthorized");
  // On a request a person's session admits, the forged header does not reach the box.
  t.check(await get("/open/api/x", { ...forged, cookie: ownerSession }), { status: 200, body: { ...NOTHING, secret: HUB_SECRET, email: "owner@example.com" } });
});

void test("a WebSocket upgrade follows the same rule", async (t) => {
  t.check([await upgrade("/open/api/trpc", { cookie: keyCookie }), await upgrade("/plain/api/trpc", { cookie: keyCookie })], ["HTTP/1.1 101 Switching Protocols", "HTTP/1.1 401 Unauthorized"]);
  t.check(upgrades, [{ ...NOTHING, secret: HUB_SECRET, browse: "verified" }]);
});

void test("a signed-in person wins over the key on the same request", async (t) => {
  t.check(await get("/plain/api/x", { cookie: `${keyCookie}; ${ownerSession}` }), { status: 200, body: { ...NOTHING, secret: HUB_SECRET, email: "owner@example.com" } });
});

void test("the box list and /auth/me answer for the boxes that allow the key", async (t) => {
  const listed = z.object({ boxes: z.array(z.object({ slug: z.string() }).passthrough()) }).parse((await get("/api/boxes", { cookie: keyCookie })).body);
  t.check(listed.boxes.map((box) => box.slug), ["open"]);
  t.check(await get("/auth/me?box=open", { cookie: keyCookie }), {
    status: 200,
    body: { email: "owner@example.com", name: "owner@example.com", isOwner: true, hasPassword: false, agentBrowsing: true, boxes: ["open"] },
  });
  const signedOut = { status: 401, body: { error: "Not authenticated" } };
  t.check([await get("/auth/me?box=plain", { cookie: keyCookie }), await get("/auth/me", { cookie: keyCookie }), await get("/auth/me?box=open", {})], [signedOut, signedOut, signedOut]);
});

// The key is not a login: nothing that acts on one accepts it.
void test("password change, sign-out, account administration and a Google grant refuse the key", async (t) => {
  const post = async (url: string, body: object): Promise<number> =>
    (await fetch(`http://127.0.0.1:${hubPort}${url}`, { method: "POST", headers: { cookie: keyCookie, "content-type": "application/json" }, body: JSON.stringify(body) })).status;
  const redirect = async (url: string, cookie: string): Promise<{ status: number; location: string | null }> => {
    const response = await fetch(`http://127.0.0.1:${hubPort}${url}`, { headers: { cookie }, redirect: "manual" });
    return { status: response.status, location: response.headers.get("location") };
  };
  t.check(
    {
      password: await post("/auth/password", { currentPassword: "old-password", newPassword: "new-password", confirmPassword: "new-password" }),
      invite: await post("/auth/invites", { box: "open" }),
      reset: await post("/auth/password-resets", { box: "open", email: "member@example.com" }),
      signOut: await get("/auth/logout", { cookie: keyCookie }),
      google: await redirect("/auth/google-services/callback?state=open:nonce&code=x", keyCookie),
    },
    {
      password: 401,
      invite: 401,
      reset: 401,
      signOut: { status: 403, body: { error: "Agent browsing has no login session to sign out of." } },
      google: { status: 302, location: "/auth/login?returnTo=%2Fauth%2Fgoogle-services%2Fcallback%3Fstate%3Dopen%3Anonce%26code%3Dx" },
    },
  );
  // A person's session beside the key still signs out.
  t.check(await redirect("/auth/logout", `${keyCookie}; ${ownerSession}`), { status: 302, location: "/" });
});
