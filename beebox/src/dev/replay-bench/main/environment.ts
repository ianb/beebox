/**
 * The environment every bench process gets, and so everything a benched agent
 * can inherit. An allow list: provider keys, tokens and this machine's Bee Box
 * settings are absent because nobody named them.
 */

import { join } from "node:path";

/** What the engines need to find their own login, plus shell basics. */
const ALLOWED = [
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "TERM", "LANG", "LC_ALL",
  // Where each engine keeps its login, when it is not in the usual place.
  "CLAUDE_CONFIG_DIR", "CODEX_HOME",
] as const;

export function benchEnvironment(source: NodeJS.ProcessEnv, { stateDir, boxTime, clockDir }: {
  /** A throwaway directory. The stores named in it do not exist, which reads as empty. */
  stateDir: string;
  boxTime: string;
  /** Holds the `date` and `git` that agree with `boxTime` (`clock.ts`). */
  clockDir: string;
}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of ALLOWED) {
    const value = source[name];
    if (value !== undefined) env[name] = value;
  }
  return {
    ...env,
    PATH: `${clockDir}:${env["PATH"] ?? ""}`,
    BBX_SECRETS_FILE: join(stateDir, "secrets.json"),
    BBX_AUTH_FILE: join(stateDir, "auth.json"),
    BBX_GOOGLE_TOKENS_FILE: join(stateDir, "google-tokens.json"),
    BBX_PUSH_STORE_DIR: join(stateDir, "push"),
    BBX_NOTIFY_FAKE: "1",
    BBX_NO_URLCHECK: "1",
    BBX_TIME: boxTime,
  };
}
