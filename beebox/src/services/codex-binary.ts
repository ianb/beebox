/** Resolve the one package-pinned Codex executable used by every Bee Box path. */

import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

export function codexBinaryPath(): string {
  // This diagnostic test override is intentionally read at the call boundary:
  // tests change it between calls, while validated startup configuration is
  // captured once by the entrypoint environment schemas.
  return process.env.BBX_CODEX_BINARY ?? require.resolve("@openai/codex/bin/codex.js");
}

/**
 * Codex settings every Bee Box invocation forces. The box pins Codex's
 * version, so the update check is noise, and nothing here files feedback.
 *
 * Codex's memories belong to the host account's owner, who can turn them on in
 * `~/.codex/config.toml`. `use_memories` keeps their summary out of a box
 * session. `generate_memories` keeps the box's chats out of the summary: the
 * thread is stored as not for memory. `features.memories = false` alone does
 * only the first (checked on 0.180.0).
 */
export const CODEX_FIXED_CONFIG = {
  feedback: { enabled: false },
  check_for_update_on_startup: false,
  memories: { generate_memories: false, use_memories: false },
} as const;

/** What a box chooses for its Codex processes (`loadCodexTelemetry`, `loadCodexConnectedApps`). */
export interface CodexBoxChoices {
  analytics: boolean;
  /**
   * Codex's `features.apps`: the services connected to the host's ChatGPT
   * account (mail, files, code hosts) become tools. One account serves every
   * box on a host, so they stay off unless this box asked for them.
   */
  connectedApps: boolean;
}

/**
 * Arguments for a direct CLI call (plugin, login, app-server), prefixed with
 * the fixed config. Analytics and connected apps are off unless the caller
 * passes the box's choices: a call that belongs to no box has none to follow,
 * and a chat's app-server follows its box.
 */
export function codexCliArgs(args: readonly string[], options?: CodexBoxChoices): string[] {
  const analytics = options?.analytics === true ? "true" : "false";
  const apps = options?.connectedApps === true ? "true" : "false";
  return ["-c", `analytics.enabled=${analytics}`, "-c", `features.apps=${apps}`, "-c", "feedback.enabled=false",
    "-c", "check_for_update_on_startup=false",
    "-c", "memories.generate_memories=false", "-c", "memories.use_memories=false", ...args];
}
