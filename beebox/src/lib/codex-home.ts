/**
 * Which Codex home (login, config, threads) Bee Box's Codex processes use.
 *
 * On a developer's machine Codex's default, `~/.codex`, also belongs to the
 * developer's own Codex sessions, and the ChatGPT app lists every thread in it.
 * Making the dedicated folder below gives Bee Box a home of its own; without
 * it (a server, where each box has its own user, or the container) nothing
 * changes. Setup: docs/server/configuration.md, "A separate Codex home".
 */

import { existsSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/** Bee Box's own Codex home, used when the folder exists. */
export function dedicatedCodexHome(homeDir: string): string {
  return path.join(homeDir, ".local/share/beebox/codex-home");
}

/** `CODEX_HOME` when set, else the dedicated home when it exists, else undefined: Codex's default. */
export function configuredCodexHome(env: NodeJS.ProcessEnv, homeDir?: string): string | undefined {
  if (env.CODEX_HOME !== undefined) return env.CODEX_HOME;
  const dedicated = dedicatedCodexHome(homeDir ?? os.homedir());
  return existsSync(dedicated) ? dedicated : undefined;
}
