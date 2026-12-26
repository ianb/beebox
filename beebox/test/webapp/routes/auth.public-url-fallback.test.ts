// # `/auth/google`'s redirect URI falls back to the caller's own base URL (Track D, chunk D2)
//
// Google consent now lives at `GET /auth/google` (the local login page took over
// `/auth/login`, so the Google-OAuth redirect route was renamed — Track C).
// `registerAuthRoutes` builds its OAuth redirect URI from `getPublicUrl()`,
// which needs SOME fallback when neither `BBX_PUBLIC_URL` nor `PUBLIC_URL` is
// set. The standalone box server's default (`http://localhost:3210`, the dev
// router's port) is wrong for `bbx hub`, which listens on its own port
// (4310 by default, or whatever `hub.json` configures) — without threading
// the hub's own base URL in as the fallback, an unconfigured hub's Google
// login would round-trip back to a server that was never listening on 3210.
// `registerAuthSurface`'s `publicUrlFallback` option (`src/webapp/routes/auth/register.ts`)
// is what lets a caller (the hub, here) override it; omitting it keeps the
// standalone box server's behavior exactly as it was.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import Fastify from "fastify";
import { registerAuthSurface, type AuthRoutesOptions } from "../../../src/webapp/routes/auth/register.js";

process.env.GOOGLE_OAUTH_CLIENT_ID = "test-client-id-for-public-url-fallback-test";
process.env.GOOGLE_OAUTH_CLIENT_SECRET = "test-client-secret-for-public-url-fallback-test";
delete process.env.BBX_PUBLIC_URL;
delete process.env.PUBLIC_URL;

async function loginRedirectUri(options: Omit<AuthRoutesOptions, "grantAccess">) {
  const app = Fastify({ logger: false });
  await registerAuthSurface(app, { ...options, grantAccess: () => Promise.reject(new Error("no invite is accepted here")) });
  await app.ready();
  const res = await app.inject({ method: "GET", url: "/auth/google" });
  await app.close();
  const location = new URL(String(res.headers.location));
  return location.searchParams.get("redirect_uri");
}

// ## The hub's own base URL is used when `publicUrlFallback` is passed
void test("The hub's own base URL is used when `publicUrlFallback` is passed", async (t) => {
  t.teardown(async () => {
    try {
      delete process.env.BBX_PUBLIC_URL;
      delete process.env.GOOGLE_OAUTH_CLIENT_ID;
      delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
    } catch (error) {
      t.error(error);
    }
  });
  t.check(
    await loginRedirectUri({ boxes: [], publicUrlFallback: "http://127.0.0.1:4310" })
    ,
    "http://127.0.0.1:4310/auth/callback",
  );

  // ## Without it, standalone behavior is unchanged (box server's own default)

  t.check(await loginRedirectUri({ boxes: [] }), "http://localhost:3210/auth/callback");

  // ## `BBX_PUBLIC_URL`, when set, still wins over either fallback

  process.env.BBX_PUBLIC_URL = "https://bbx.example.org";
  t.check(
    await loginRedirectUri({ boxes: [], publicUrlFallback: "http://127.0.0.1:4310" })
    ,
    "https://bbx.example.org/auth/callback",
  );

  // ## A trailing slash in the setting is dropped, and a path prefix stays
  //
  // Google compares the redirect URI exactly, so `host//auth/callback` is refused.

  process.env.BBX_PUBLIC_URL = "https://bbx.example.org/";
  t.check(await loginRedirectUri({ boxes: [] }), "https://bbx.example.org/auth/callback");
  process.env.BBX_PUBLIC_URL = "https://bbx.example.org/apps/";
  t.check(await loginRedirectUri({ boxes: [] }), "https://bbx.example.org/apps/auth/callback");
});
