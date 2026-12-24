/**
 * Content-Security-Policy for the webapp — one source of truth shared by the
 * production Fastify `onSend` hook and the Vite dev server, so the two policies
 * can't drift. See `docs/content-security-policy.md` (and the design rationale
 * in `plan:app-wide-csp`) for why each directive is here;
 * every origin/scheme is traced to a real browser connection — don't add one
 * without a verified consumer.
 *
 * The policy is served Report-Only: a browser names a violation in its console
 * and blocks nothing. Enforcing it is a change of header name in
 * `registerCspHeader` (`src/webapp/server-root/root-routes.ts`).
 */

export type CspMode = "dev" | "prod";

/**
 * Directives shared by dev and prod. Each origin/scheme is traced to a real
 * browser connection (Deepgram/OpenAI realtime sockets, blob/data media, the
 * YouTube embed iframe, external image hot-links + avatars); everything else is
 * same-origin and covered by `'self'`.
 */
const COMMON_DIRECTIVES: ReadonlyArray<readonly [string, string]> = [
  ["default-src", "'self'"],
  ["connect-src", "'self' https://api.deepgram.com wss://api.deepgram.com https://api.openai.com wss://api.openai.com"],
  ["img-src", "'self' data: blob: https:"],
  ["media-src", "'self' blob:"],
  ["worker-src", "'self'"],
  ["frame-src", "'self' https://www.youtube-nocookie.com"],
  ["font-src", "'self'"],
  ["object-src", "'none'"],
  ["base-uri", "'self'"],
  ["frame-ancestors", "'self'"],
];

/**
 * `script-src`/`style-src` differ by mode. Prod is strict (`script-src 'self'`);
 * dev relaxes it because Vite injects an inline react-refresh preamble and uses
 * eval-backed HMR. `style-src` needs `'unsafe-inline'` in both — React inline
 * `style={{…}}` props compile to governed `style=""` attributes.
 */
function modeDirectives(mode: CspMode): ReadonlyArray<readonly [string, string]> {
  if (mode === "dev") {
    return [
      ["script-src", "'self' 'unsafe-inline' 'unsafe-eval'"],
      ["style-src", "'self' 'unsafe-inline'"],
    ];
  }
  return [
    ["script-src", "'self'"],
    ["style-src", "'self' 'unsafe-inline'"],
  ];
}

/** Serialize the CSP header value for the given mode. */
export function buildCspPolicy({ mode }: { mode: CspMode }): string {
  return [...modeDirectives(mode), ...COMMON_DIRECTIVES].map(([name, value]) => `${name} ${value}`).join("; ");
}
