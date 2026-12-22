/**
 * The hub-spawned box child's env allowlist (Track D, chunk D1 in
 * `plan:boxes-as-packages-v2`), split out of `supervisor.ts` to
 * keep that file under the 300-line cap -- see `supervisor.ts`'s module doc
 * for how this fits into the supervisor's job.
 */

import { inheritedCredentials } from "../../lib/credential-env.js";

/**
 * Env vars a hub-spawned box child (`bbx serve`) may inherit from the hub's
 * own process env. Fail-closed ALLOWLIST, not a denylist -- `process.env`
 * on the hub process holds a hub-only credential, `BBX_SESSION_SECRET`, that
 * must NEVER reach a child: it's symmetric (HMAC), so any box that can
 * VERIFY a session cookie could also FORGE one for a sibling box. Spreading
 * `process.env` into every child (as this used to do) reopens exactly the
 * forgery hole Track D's D2 auth split closed (see
 * `plan:boxes-as-packages-v2`'s "Isolation is layered": the hub is
 * trusted, boxes are not trusted with each other's secrets). Widen this
 * list only by adding a new named entry with a reasoned comment -- never by
 * reverting to a spread. Credential VALUES are not listed here: they come from
 * `lib/credential-env.ts`, whose `hubChild` column says which a child inherits
 * (`BBX_DIAG_API_KEY`, the VAPID keys) and which the hub injects at spawn
 * (`BBX_HUB_SECRET`).
 *
 * Connector credentials are NOT listed. A box's connectors resolve them from
 * the machine secret store (`plan:secret-custody`), so a
 * child inherits the store's PATH (`BBX_SECRETS_FILE`) and its grants decide
 * what it can read -- a much narrower thing to hand a child than the keys
 * themselves. `GOOGLE_OAUTH_CLIENT_ID`/`_SECRET` are out for a second reason
 * too: they configure the LOGIN surface, and a hub-spawned child is in hub
 * mode, where `/auth/*` is a 404 and login lives at the hub.
 *
 * Built from evidence: every `process.env.X` read under `src/webapp/`,
 * `src/core/`, and `src/connectors/` as of this writing (a hub-spawned
 * child only ever runs `bbx serve`, which is built from those trees), plus
 * the OS/runtime basics any Node process needs and the few Claude
 * Agent SDK knobs that are config, not secrets (subscription auth itself
 * reads `~/.claude/`, keyed off `HOME` below -- `ANTHROPIC_API_KEY` is
 * deliberately excluded, and is actively stripped elsewhere:
 * `cli/bootstrap.ts`, `core/script-env.ts`).
 */
const CHILD_ENV_PLAIN: readonly string[] = [
  // --- OS/runtime basics ---
  "PATH",
  "HOME",
  "USERPROFILE", // Windows HOME equivalent -- src/core/box.ts's homeDir fallback.
  // macOS Claude Code finds its login in the keychain under the account named by
  // $USER; without it, it looks under "unknown" and every chat run fails its auth
  // preflight (clerk-quick-send, 2026-10-15). An OS basic, not a credential.
  "USER",
  "TMPDIR",
  "TEMP",
  "TMP",
  // The temp dir a dev process had before the dev temp root replaced it
  // (bin/lib/dev-tmp.ts); the state-migration lock keys on it.
  "BBX_OS_TMPDIR",
  "BBX_DEV_SURFACES", // Explicit local-only route/test-facility opt-in.
  "BBX_RUNTIME_LINT", // Keep frontend runtime-lint records in client-debug.log (webapp/trpc/routers/debug-log.ts).
  "TZ",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "LC_MESSAGES",
  "UV_TORCH_BACKEND", // `uvx docling` (services/docling/core.ts) must resolve the same PyTorch build the host prefetched; the container image sets cpu.

  // --- Box-legitimate config/secrets a `bbx serve` child reads directly ---
  "PUBLIC_URL", // src/lib/public-url.ts, script-env.ts fallback.
  "BBX_PUBLIC_URL", // src/lib/public-url.ts -- preferred over PUBLIC_URL when set.
  "BBX_DEV_APP_URL", // src/core/browser/app-url.ts -- the dev router's URL for this worktree, where the box browser opens the box's pages.
  "BBX_OWNER_EMAIL", // src/webapp/auth.ts getOwnerEmail() -- fleet owner identity, not a secret.
  "BBX_AUTH_FILE", // src/webapp/local-users.ts -- the account store's path, not a credential; a spawned child reads the local owner from it. A box unit is not given it (box-env-file.ts).
  "BBX_GOOGLE_TOKENS_FILE", // src/google/auth.ts, requirements.ts -- a path, not a credential.
  "BBX_SECRETS_FILE", // src/core/secrets/store.ts -- the machine secret store's path, not a credential. A child that missed it would read the DEFAULT store while the hub read the override, so every grant would silently vanish for served boxes.
  "BBX_SECRETS_STORE_ISOLATED", // src/core/secrets/store.ts -- the dev router's assertion that BBX_SECRETS_FILE is a throwaway store; a child that missed it would refuse agent browsing on a Secrets panel the router meant to be drivable.
  "BBX_LOG_PROMPTS", // src/core/agent-run.ts -- debug flag.
  "BBX_STRICT_FETCH", // src/cli/entry/bootstrap.ts -- test/scenario harness flag.
  "BBX_STUBS_FILE", // src/cli/lib/fetch.ts -- scenario fixture path.
  "BBX_SCENARIO_START_TIME", // src/cli/lib/fetch.ts -- scenario harness.
  "BBX_TIME", // src/cli/lib/time.ts, fetch.ts -- scenario/time-travel harness.
  "BBX_SCAN_VISION", // src/services/scan-vision.ts -- scan-import photo-analysis backend selection (claude default, gemini opt-in).
  "BBX_NOTIFY_FAKE", // src/core/notification/fake-mode.ts -- dev harness: every notification channel through its fake.
  // The old name notifyFakeMode() still honors, with a warning, for one release after the
  // BBX_NOTIFY_FAKE rename (2026-09). Remove this entry when fake-mode.ts drops the alias.
  "BBX_PUSH_FAKE",
  // src/core/notification/apns-channel/core.ts -- the server sends APNs pushes (callouts). The .p8 key is
  // passed by PATH, like BBX_GOOGLE_TOKENS_FILE; the other three identify the key and the app.
  "BBX_APNS_KEY_PATH",
  "BBX_APNS_KEY_ID",
  "BBX_APNS_TEAM_ID",
  "BBX_APNS_BUNDLE_ID",
  // src/core/send-push.ts -- the server sends web push; the keys themselves are in the
  // credential table (lib/credential-env.ts).
  "BBX_VAPID_SUBJECT",

  // --- Claude Agent SDK config knobs (not credentials) ---
  "CLAUDE_CONFIG_DIR", // relocates the ~/.claude/ credentials dir the SDK reads.
  "DISABLE_TELEMETRY",
  "DISABLE_ERROR_REPORTING",
  "DO_NOT_TRACK",
];

/** What a hub-spawned child inherits. Exported for `test/lib/credential-env.test.ts`. */
export const CHILD_ENV_ALLOWLIST: readonly string[] = [...CHILD_ENV_PLAIN, ...inheritedCredentials("hubChild")];


/**
 * Build a hub-spawned child's env: only `CHILD_ENV_ALLOWLIST` entries from
 * `sourceEnv` (normally the hub's own `process.env`), plus `hubExtras`
 * (currently just `BBX_HUB_SECRET`)
 * layered on top. Pure and exported so it can be pinning-tested directly
 * without spawning anything real -- see `test/hub/supervisor.test.ts`.
 */
export function buildChildEnv(params: {
  sourceEnv: NodeJS.ProcessEnv;
  hubExtras: Record<string, string>;
}): NodeJS.ProcessEnv {
  const { sourceEnv, hubExtras } = params;
  const env: NodeJS.ProcessEnv = {};
  for (const key of CHILD_ENV_ALLOWLIST) {
    const value = sourceEnv[key];
    if (value !== undefined) env[key] = value;
  }
  return { ...env, ...hubExtras };
}
