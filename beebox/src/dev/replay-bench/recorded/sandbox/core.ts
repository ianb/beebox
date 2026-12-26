/**
 * The sandbox around one recorded run. `openSandbox` starts the proxy and makes
 * the run's home; the caller then starts its process as
 * `[...sandbox.command, node, …]` with `sandbox.env` over its own variables.
 *
 * What the profile cannot cover: a web search runs on the model provider's
 * servers, so it leaves through an allowed host. Each engine's own settings
 * turn it off: `../checkout.ts` for Claude, `run-home.ts` for Codex.
 */

import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { PACKAGE_ROOT } from "../../../../lib/package-root.js";
import { claudeRunTemp, sandboxProfile } from "./profile.js";
import { MODEL_HOSTS, OPENROUTER_HOSTS, startAllowListProxy } from "./proxy.js";
import { makeRunHome, type RunLogin } from "./run-home.js";

/** Tools that send words to the web through the model provider, where the proxy cannot see them. */
export const WEB_TOOLS: readonly string[] = ["WebSearch", "WebFetch"];

const CLAUDE_TEMP = `/private/tmp/claude-${String(os.userInfo().uid)}`;

/** The words that go in front of a command to run it in the sandbox. `runDir` must be a real path. */
export function sandboxCommand({ runDir, proxyPort }: { runDir: string; proxyPort: number }): string[] {
  const profile = sandboxProfile({
    runDir,
    home: os.homedir(),
    engineRoot: path.dirname(PACKAGE_ROOT),
    nodeRoot: path.resolve(process.execPath, "../.."),
    claudeTemp: CLAUDE_TEMP,
  }, { proxyPort });
  return ["/usr/bin/sandbox-exec", "-p", profile];
}

export interface Sandbox {
  command: string[];
  env: Record<string, string>;
  /** Hosts the run asked for and did not get, as `host:port`. */
  refusedHosts: readonly string[];
  /** Stop the proxy, and delete the run's copy of the login and what Claude Code left outside `runDir`. */
  close: () => Promise<void>;
}

export async function openSandbox({ runDir: givenDir, login }: { runDir: string; login: RunLogin }): Promise<Sandbox> {
  const runDir = await fs.realpath(givenDir);
  const proxy = await startAllowListProxy(login === "openrouter" ? OPENROUTER_HOSTS : MODEL_HOSTS);
  try {
    const env = await makeRunHome({ runDir, home: os.homedir(), login, proxyUrl: `http://127.0.0.1:${String(proxy.port)}` });
    return {
      command: sandboxCommand({ runDir, proxyPort: proxy.port }),
      env,
      refusedHosts: proxy.refused,
      close: async () => {
        await proxy.close();
        for (const file of [".claude/.credentials.json", ".codex/auth.json"]) await fs.rm(path.join(runDir, "home", file), { force: true });
        const leftName = path.basename(claudeRunTemp({ runDir, claudeTemp: CLAUDE_TEMP }));
        const left = (await fs.readdir(CLAUDE_TEMP)).filter((name) => name === leftName || name.startsWith(`${leftName}-`));
        for (const name of left) await fs.rm(path.join(CLAUDE_TEMP, name), { recursive: true });
      },
    };
  } catch (error) {
    await proxy.close();
    throw error;
  }
}
