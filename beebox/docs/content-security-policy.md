# Content-Security-Policy

The webapp serves a Content-Security-Policy on every HTML document. It is
**enforced** (since 2026-12-23): the browser blocks a violation and names it in its
console. Nothing collects violations.

## Where it's defined and wired

- **`src/lib/csp.ts`** — `buildCspPolicy({ mode })` is the single
  source of truth for the directive set. Prod and dev share it so they can't
  drift; only `script-src`/`style-src` differ by mode.
- **Built webapp** — `registerCspHeader` (`src/webapp/server-root/root-routes.ts`) adds an
  `onSend` hook that sets `Content-Security-Policy` on `text/html` responses. It keys on content-type (API
  and asset responses get no CSP) and **yields to any route that already set a
  CSP** — notably the frozen captured-page route (`api-files.ts`), whose strict
  `sandbox` policy stays authoritative. Fastify always selects the production
  policy: it serves the built frontend, never Vite's HMR HTML.
- **Framing and companion headers** — `registerDocumentSecurityHeaders`
  (`src/webapp/document-security-headers.ts`) runs after that hook
  and adds `X-Frame-Options: SAMEORIGIN`,
  `Content-Security-Policy: frame-ancestors 'self'` on a document with no CSP yet
  (the hub's login and box picker), `Referrer-Policy:
  strict-origin-when-cross-origin`, and a `Permissions-Policy` that turns off
  USB, serial, HID and payment. A route that set any of these keeps its own value.
- **Dev** — Vite serves the dev HTML, so `vite.config.ts` sets the same header
  via `server.headers`, built from `buildCspPolicy({ mode: "dev" })`. Dev relaxes
  `script-src`/`style-src` to `'unsafe-inline' 'unsafe-eval'` for Vite's injected
  react-refresh + HMR; the built webapp is strict (`script-src 'self'`). Neither
  choice depends on `NODE_ENV`.
## The directive set (why each entry is here)

Every non-`'self'` origin is a real, verified browser connection:

- `connect-src` — Deepgram (`wss://api.deepgram.com`) and OpenAI realtime
  (`wss://api.openai.com`) sockets; everything else (tRPC WS, TTS, all `fetch`)
  is same-origin.
- `frame-src` — the YouTube embed (`https://www.youtube-nocookie.com`); frozen-snapshot
  frames are same-origin.
- `object-src 'self'` — `PdfFrame` shows a PDF in an `<object>`.
- No `data:` for scripts or fonts: `vite.config.ts` (`assetsInlineLimit`) keeps the
  microphone worklet and the KaTeX fonts as files instead of inlining them.
- `img-src https:` — external markdown image hot-links **and** Google account
  avatars (`lh3.googleusercontent.com`). `data:`/`blob:` cover pasted images.
- `media-src blob:` — audio playback / MediaSource.
- `script-src 'self'` (prod) — box views and figures run as same-origin compiled
  ES modules. **Exception:** p5.js's opt-in features (Strands shaders, JS filter
  shaders, HarfBuzz 3D-text) use `eval`/WASM; a figure using them would be
  blocked. Most figures don't; the fix is to
  iframe-isolate that figure, not to loosen the app-wide policy.
- `style-src 'unsafe-inline'` — React inline `style={{…}}` props compile to
  governed `style=""` attributes.

## Cross-box isolation: single-operator by design

Boxes are path siblings on ONE origin (`/<slug>/…`), so the same-origin policy is
shared between them — a script under one box can make same-origin requests to another
box's API carrying that box's ambient session. **This is not browser-level isolation,
and we don't claim it is.** It's acceptable because a beebox instance is
**single-operator**: every box on an origin belongs to one operator, running content
they or their agents authored — no operator co-hosts a *different* operator's boxes on
the same origin (e.g. all of one person's boxes live on their own domain). The server
side still prevents cross-box *authentication* forgery (the hub holds the session
secret; boxes never verify cookies — see `src/webapp/auth.ts`), so a box can't
authenticate AS another; the accepted residual is same-origin ambient access between
one operator's own boxes. Revisit (per-box origins, or sandboxed untrusted content)
only if boxes ever render third-party-authored views or are shared between different
people.

## Adding a new external origin

If you add a browser-side call to a new external host (a new STT/TTS provider, an
external image/asset host, a third-party iframe), you **must** add its origin to
the matching directive in `src/lib/csp.ts` (and update `test/lib/csp.test.ts`).
Otherwise the browser blocks it. Server-side calls (the backend talking to an API) never need a
CSP entry — only things the browser contacts directly.

## When the policy blocks something

The browser console names the directive and the URL. A box view or figure cannot
load a script or stylesheet from another site, and cannot call `eval` or
`new Function`. Put the library's file in the box, beside the view, and import it
with a relative path: the view compiler bundles it.

Known to fail in figures (no box used one on 2026-12-23): `d3.csv` and
`d3.csvParse`, which build a function from the header row; p5 shaders written in
JavaScript; Three.js Draco, KTX2 and Meshopt decoders.
