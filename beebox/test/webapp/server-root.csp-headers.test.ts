// # CSP header
//
// The CSP Report-Only header attaches to HTML document responses only, and yields to any route that already set its own CSP (the frozen captured-page route's `sandbox` policy must stay authoritative). These exercise the wiring directly on a bare Fastify instance.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import Fastify from "fastify";
import { registerCspHeader } from "../../src/webapp/server-root/root-routes.js";
import { createTestServer } from "../helpers/test-server.js";

async function makeServer() {
  const app = Fastify();
  registerCspHeader(app);
  app.get("/page", async (_req, reply) => reply.type("text/html").send("<!doctype html><p>hi"));
  app.get("/data", async () => ({ ok: true }));
  // Mimic the frozen route: it sets its own CSP before responding.
  app.get("/frozen", async (_req, reply) =>
    reply.header("content-security-policy", "sandbox allow-scripts").type("text/html").send("<p>frozen"),
  );
  return app;
}

// ## HTML documents get the Report-Only policy
void test("HTML documents get the Report-Only policy", async (t) => {
  const app = await makeServer();
  const html = await app.inject({ method: "GET", url: "/page" });
  t.check(
    html.headers["content-security-policy-report-only"]?.toString(),
    "script-src 'self'; style-src 'self' 'unsafe-inline'; default-src 'self'; connect-src 'self' https://api.deepgram.com wss://api.deepgram.com https://api.openai.com wss://api.openai.com; img-src 'self' data: blob: https:; media-src 'self' blob:; worker-src 'self'; frame-src 'self' https://www.youtube-nocookie.com; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'");

  // ## Non-HTML responses get no CSP
  //
  // A JSON API response is not a document — it must not carry the policy:

  const data = await app.inject({ method: "GET", url: "/data" });
  t.check(data.headers["content-security-policy-report-only"], undefined);

  // ## The hook yields to a route's own CSP (frozen pages)
  //
  // When a response already set a CSP, the hook leaves it and adds no Report-Only header — so the frozen-page `sandbox` policy stays authoritative:

  const frozen = await app.inject({ method: "GET", url: "/frozen" });
  t.check(frozen.headers["content-security-policy"], "sandbox allow-scripts");

  t.check(frozen.headers["content-security-policy-report-only"], undefined);
});

// ## The real Fastify server selects the built-frontend policy
//
// This pins `createServer` itself rather than rebuilding the CSP hook in the
// test. The route stands in for any HTML document so the assertion does not
// depend on a prebuilt frontend bundle being present in the source checkout.
void test("This pins createServer itself rather than rebuilding the CSP hook in the test.", async (t) => {
  t.teardown(async () => {
    try {
      await real.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const real = await createTestServer();
  real.server.get("/__csp-built-document", async (_request, reply) =>
    reply.type("text/html").send("<!doctype html><p>built"),
  );
  const built = await real.server.inject({ method: "GET", url: "/__csp-built-document" });
  t.check(
    { status: built.statusCode, policy: built.headers["content-security-policy-report-only"]?.toString() },
    {
      status: 200,
      policy: "script-src 'self'; style-src 'self' 'unsafe-inline'; default-src 'self'; connect-src 'self' https://api.deepgram.com wss://api.deepgram.com https://api.openai.com wss://api.openai.com; img-src 'self' data: blob: https:; media-src 'self' blob:; worker-src 'self'; frame-src 'self' https://www.youtube-nocookie.com; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'",
    },
  );
});
