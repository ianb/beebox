// # CSP policy builder
//
// `buildCspPolicy` is the single source of truth for the webapp's Content-Security-Policy, shared by the production Fastify hook and the Vite dev server so the two can't drift. Prod is strict; dev relaxes `script-src`/`style-src` for Vite's inline HMR. Every directive's origins are traced to a real browser connection in the plan.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { buildCspPolicy } from "../../src/lib/csp.js";

const prod = buildCspPolicy({ mode: "prod" });
const dev = buildCspPolicy({ mode: "dev" });

// ## Prod is strict
//
// `script-src` is exactly `'self'` — no `'unsafe-eval'` (p5's lazy eval features are isolated, not blanket-permitted) and no `'unsafe-inline'`:
void test("script-src is exactly 'self' — no 'unsafe-eval' (p5's lazy eval features are...", async (t) => {
  t.check(prod.split("; "), [
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "default-src 'self'",
    "connect-src 'self' https://api.deepgram.com wss://api.deepgram.com https://api.openai.com wss://api.openai.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob:",
    "worker-src 'self'",
    "frame-src 'self' https://www.youtube-nocookie.com",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
  ]);
});

// `style-src` keeps `'unsafe-inline'` (React inline `style={{…}}` props compile to governed `style=""` attributes):
void test("style-src keeps 'unsafe-inline' (React inline style={{…}} props compile to go...", async (t) => {
  t.check(prod.split("; ")[1], "style-src 'self' 'unsafe-inline'");
});

// ## Dev relaxes script/style
//
// Dev `script-src` adds `'unsafe-inline' 'unsafe-eval'` for Vite's injected react-refresh preamble and eval-backed HMR:
void test("Dev script-src adds 'unsafe-inline' 'unsafe-eval' for Vite's injected react-r...", async (t) => {
  t.check(dev.split("; "), [
    "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "default-src 'self'",
    "connect-src 'self' https://api.deepgram.com wss://api.deepgram.com https://api.openai.com wss://api.openai.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob:",
    "worker-src 'self'",
    "frame-src 'self' https://www.youtube-nocookie.com",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
  ]);
});

// ## Shared directives (both modes)
//
// The external-origin allowlist and the YouTube embed frame are identical across modes:
void test("The external-origin allowlist and the YouTube embed frame are shared by both modes", async (t) => {
  const shared = [
    "default-src 'self'",
    "connect-src 'self' https://api.deepgram.com wss://api.deepgram.com https://api.openai.com wss://api.openai.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob:",
    "worker-src 'self'",
    "frame-src 'self' https://www.youtube-nocookie.com",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
  ];
  t.check(prod.split("; ").slice(2), shared);
  t.check(dev.split("; ").slice(2), shared);
});
