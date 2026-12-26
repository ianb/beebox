/**
 * A home directory for one sandboxed run, holding what the engines need and
 * nothing else: a login that cannot renew itself, and the proxy's address.
 * Session transcripts land here too, so the real `~/.claude` and `~/.codex`
 * are neither read nor written.
 *
 * The logins are read here, outside the sandbox, and copied without their
 * refresh tokens. A refresh rotates the token and signs out every other copy,
 * the person's own login included, so a run must not be able to do it. What an
 * agent in the run can read is therefore an access token that ends by itself
 * within hours. The alternative was to let the run read the keychain, which
 * would expose every item the `security` command can open.
 */

import { execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { resolveClaudeCodeBinary } from "../../../../core/sdk-binary-path.js";

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

const SYSTEM_PATH = ["/opt/homebrew/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"];

/** A run is refused when the login would end during it. */
const MIN_LOGIN_MS = 30 * 60_000;

/**
 * Codex's web search runs on its provider's servers, out of the proxy's sight.
 * So do its "apps": the services the person has connected to the ChatGPT
 * account, and a second web search that works with `web_search` off.
 */
const CODEX_SETTINGS = `web_search = "disabled"

[features]
apps = false
browser_use = false
browser_use_external = false
computer_use = false
image_generation = false
in_app_browser = false
`;

class LoginEndsSoonError extends Error {
  constructor(msLeft: number) {
    super(`The Claude login ends in ${String(Math.round(msLeft / 60_000))} minutes, too soon for a run. Use Claude once on this machine to renew it.`);
    this.name = "LoginEndsSoonError";
  }
}

class NoClaudeProgramError extends Error {
  constructor() {
    super("The Agent SDK has no Claude Code program for this platform");
    this.name = "NoClaudeProgramError";
  }
}

const claudeLoginSchema = z.object({
  claudeAiOauth: z.looseObject({ accessToken: z.string(), refreshToken: z.string().optional(), expiresAt: z.number() }),
});

const codexLoginSchema = z.looseObject({ tokens: z.looseObject({ access_token: z.string(), refresh_token: z.string() }) });

/** The stored Claude login as the run may hold it: the access token, and no way to get another. */
export function claudeRunLogin(stored: string, { now }: { now: number }): string {
  const { claudeAiOauth: { refreshToken: _kept, ...login } } = claudeLoginSchema.parse(JSON.parse(stored));
  if (login.expiresAt - now < MIN_LOGIN_MS) throw new LoginEndsSoonError(login.expiresAt - now);
  return JSON.stringify({ claudeAiOauth: login });
}

export function codexRunLogin(stored: string): string {
  const login = codexLoginSchema.parse(JSON.parse(stored));
  return JSON.stringify({ ...login, tokens: { ...login.tokens, refresh_token: "" } });
}

/** Named by account as well: an older entry under the same service can hold an ended login. */
async function claudeLoginFromKeychain(): Promise<string> {
  const { stdout } = await execFileAsync("/usr/bin/security", ["find-generic-password", "-a", os.userInfo().username, "-s", "Claude Code-credentials", "-w"]);
  return stdout.trim();
}

/** Whose login a run is given. An OpenRouter model gets neither: its key is in the run's secret store. */
export type RunLogin = "claude" | "codex" | "openrouter";

/** Create the run's home in `runDir` and return the variables that point the engines at it. */
export async function makeRunHome({ runDir, home, login, proxyUrl }: {
  runDir: string;
  /** The person's real home directory. */
  home: string;
  login: RunLogin;
  proxyUrl: string;
}): Promise<Record<string, string>> {
  const runHome = path.join(runDir, "home");
  const claudeBinary = resolveClaudeCodeBinary();
  if (claudeBinary === null) throw new NoClaudeProgramError();
  for (const dir of [path.join(runHome, "bin"), path.join(runHome, ".claude"), path.join(runHome, ".codex")]) await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const write = (name: string, { text, mode }: { text: string; mode: number }): Promise<void> => fs.writeFile(path.join(runHome, name), text, { mode });

  // The engine starts Claude with a short list of variables that has no proxy in it, so the address goes in Claude's own settings file.
  const claudeEnv = { HTTPS_PROXY: proxyUrl, HTTP_PROXY: proxyUrl, CLAUDE_CODE_TMPDIR: runDir, DISABLE_AUTOUPDATER: "1" };
  await write(".claude.json", { text: JSON.stringify({ hasCompletedOnboarding: true, env: claudeEnv }), mode: 0o600 });
  // Codex has no such setting. Bee Box starts whatever this names, so a wrapper adds the address.
  // The certificate file is named because the system's trust service is out of reach.
  await write("bin/codex", { text: `#!/bin/sh\nHTTPS_PROXY=${proxyUrl} SSL_CERT_FILE=/etc/ssl/cert.pem exec "${process.execPath}" "${require.resolve("@openai/codex/bin/codex.js")}" "$@"\n`, mode: 0o700 });
  await write(".codex/config.toml", { text: CODEX_SETTINGS, mode: 0o600 });
  // The engine's login check runs `claude` by name; the person's own copy is out of reach.
  await fs.symlink(claudeBinary, path.join(runHome, "bin/claude"));
  await write(".gitconfig", { text: "[user]\n\tname = Bee Box\n\temail = box@example.com\n[init]\n\tdefaultBranch = main\n", mode: 0o600 });
  if (login === "claude") await write(".claude/.credentials.json", { text: claudeRunLogin(await claudeLoginFromKeychain(), { now: Date.now() }), mode: 0o600 });
  else if (login === "codex") await write(".codex/auth.json", { text: codexRunLogin(await fs.readFile(path.join(home, ".codex/auth.json"), "utf8")), mode: 0o600 });

  return {
    HOME: runHome,
    PATH: [path.join(runHome, "bin"), path.dirname(process.execPath), ...SYSTEM_PATH].join(":"),
    TMPDIR: runDir,
    CODEX_HOME: path.join(runHome, ".codex"),
    BBX_CODEX_BINARY: path.join(runHome, "bin/codex"),
    HTTPS_PROXY: proxyUrl,
    HTTP_PROXY: proxyUrl,
  };
}
