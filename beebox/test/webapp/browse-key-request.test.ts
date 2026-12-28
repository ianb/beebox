// A box behind a hub does not hold the browse key, so it believes the hub's
// `x-bbx-browse-key` header, and only beside the hub's secret
// (`src/webapp/browse-key-request.ts`). Then it applies its own setting.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeTestServer } from "../helpers/test-route-server.js";

const SECRET = "hub-secret-for-browse-key-request-test";
const FROM_HUB = { "x-bbx-hub-secret": SECRET, "x-bbx-browse-key": "verified" };
const KEY = "browse-key-for-browse-key-request-test";

const authDir = await mkdtemp(join(tmpdir(), "bbx-browse-key-request-"));
process.env.BBX_AUTH_FILE = join(authDir, "auth.json");
process.env.BBX_OWNER_EMAIL = "owner@example.com";
delete process.env.BBX_BROWSE_API_KEY;
const optedIn = await makeTestServer({ openAccess: false });
await optedIn.seed("_config/box.json", JSON.stringify({ agentBrowsing: "owner" }));
const plain = await makeTestServer({ openAccess: false });

type Server = typeof plain;
const url = "/api/trpc/voice.capabilities";
const status = async (server: Server, headers: Record<string, string>): Promise<number> => (await server.request({ method: "GET", url, headers })).statusCode;

void test("the hub's word counts in a box that allows it, and in no other", async (t) => {
  process.env.BBX_HUB_SECRET = SECRET;
  t.teardown(() => { delete process.env.BBX_HUB_SECRET; });
  t.check([await status(optedIn, FROM_HUB), await status(plain, FROM_HUB)], [200, 401]);
});

void test("the header without the hub's secret is nobody", async (t) => {
  process.env.BBX_HUB_SECRET = SECRET;
  t.teardown(() => { delete process.env.BBX_HUB_SECRET; });
  t.check(
    {
      noSecret: await status(optedIn, { "x-bbx-browse-key": "verified" }),
      wrongSecret: await status(optedIn, { ...FROM_HUB, "x-bbx-hub-secret": "x".repeat(SECRET.length) }),
      otherValue: await status(optedIn, { ...FROM_HUB, "x-bbx-browse-key": "1" }),
    },
    { noSecret: 401, wrongSecret: 401, otherValue: 401 },
  );
});

void test("the person's box-browser page still refuses an agent's browser", async (t) => {
  process.env.BBX_HUB_SECRET = SECRET;
  t.teardown(() => { delete process.env.BBX_HUB_SECRET; });
  t.check(await optedIn.request({ method: "GET", url: "/browser/", headers: FROM_HUB }), { statusCode: 403, body: { error: "the browser page is for people; agents use bbx browser" } });
});

// `bbx serve` checks the key itself, so the hub's headers mean nothing to it.
void test("without a hub the key itself counts and the header does not", async (t) => {
  t.teardown(async () => {
    delete process.env.BBX_BROWSE_API_KEY;
    await optedIn.cleanup();
    await plain.cleanup();
    await rm(authDir, { recursive: true, force: true });
  });
  t.check(await status(optedIn, FROM_HUB), 401);
  process.env.BBX_BROWSE_API_KEY = KEY;
  const key = { authorization: `Bearer ${KEY}` };
  t.check([await status(optedIn, key), await status(plain, key)], [200, 401]);
  const page = async (server: Server): Promise<number> => (await server.server.inject({ method: "GET", url: "/test/chat", headers: key })).statusCode;
  t.check([await page(optedIn), await page(plain)], [200, 302]);
  // The same `/auth/me` route the hub serves.
  t.check((await optedIn.rootRequest({ method: "GET", url: "/auth/me?box=test", headers: key })).statusCode, 200);
});
