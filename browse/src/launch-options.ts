/**
 * agent-browser launch options: read once, when the daemon starts its
 * browser. On `open`, bin/browse's browse-key cookie step runs first and
 * starts the daemon without them, so upstream then ignores the same flags on
 * the `open` itself ("ignored: daemon already running"). Hoisting each into its
 * env var makes every child command — the cookie step included — launch with
 * them.
 */

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BrowseConfigError } from "./worktree.ts";

type LaunchOption =
  | { env: string; kind: "value" }
  /** Repeatable; joined with commas, appended to any value already in the env. */
  | { env: string; kind: "list" }
  /** Bare, or followed by `true` / `false`. */
  | { env: string; kind: "bool" };

const LAUNCH_OPTIONS: ReadonlyMap<string, LaunchOption> = new Map([
  ["--args", { env: "AGENT_BROWSER_ARGS", kind: "value" }],
  ["--headed", { env: "AGENT_BROWSER_HEADED", kind: "bool" }],
  ["--extension", { env: "AGENT_BROWSER_EXTENSIONS", kind: "list" }],
  ["--init-script", { env: "AGENT_BROWSER_INIT_SCRIPTS", kind: "list" }],
  ["--enable", { env: "AGENT_BROWSER_ENABLE", kind: "list" }],
  ["--user-agent", { env: "AGENT_BROWSER_USER_AGENT", kind: "value" }],
  ["--proxy", { env: "AGENT_BROWSER_PROXY", kind: "value" }],
  ["--proxy-bypass", { env: "AGENT_BROWSER_PROXY_BYPASS", kind: "value" }],
  ["--ignore-https-errors", { env: "AGENT_BROWSER_IGNORE_HTTPS_ERRORS", kind: "bool" }],
  ["--allow-file-access", { env: "AGENT_BROWSER_ALLOW_FILE_ACCESS", kind: "bool" }],
  ["--executable-path", { env: "AGENT_BROWSER_EXECUTABLE_PATH", kind: "value" }],
  ["--color-scheme", { env: "AGENT_BROWSER_COLOR_SCHEME", kind: "value" }],
  ["--download-path", { env: "AGENT_BROWSER_DOWNLOAD_PATH", kind: "value" }],
  ["--engine", { env: "AGENT_BROWSER_ENGINE", kind: "value" }],
  // Not --state: `wait --state hidden` shares the name. Use AGENT_BROWSER_STATE.
  ["--session-name", { env: "AGENT_BROWSER_SESSION_NAME", kind: "value" }],
]);

const ISOLATED = "bin/browse drives its own local browser, and seeds it with the browse key";

/** Launch options bin/browse sets itself; a caller's value would break worktree isolation. */
const OWNED_OPTIONS: ReadonlyMap<string, string> = new Map([
  ["--profile", "bin/browse gives each worktree and --session its own profile; use --session <name>"],
  ["--cdp", ISOLATED],
  ["--auto-connect", ISOLATED],
  ["--provider", ISOLATED],
  ["-p", ISOLATED],
  ["--device", ISOLATED],
]);

export interface HoistedLaunchOptions {
  args: string[];
  /** Env assignments, in argument order. */
  env: Record<string, string>;
  /** The launch flags found, for the "browser already running" refusal. */
  flags: string[];
}

/** Pull every launch option out of `args` and into env assignments. */
export function hoistLaunchOptions(args: readonly string[], env: Readonly<Record<string, string | undefined>>): HoistedLaunchOptions {
  const rest: string[] = [];
  const out: Record<string, string> = {};
  const flags: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    const owned = OWNED_OPTIONS.get(arg);
    if (owned !== undefined) throw new BrowseConfigError(`${arg} is not supported: ${owned}`);
    const option = LAUNCH_OPTIONS.get(arg);
    if (option === undefined) {
      rest.push(arg);
      continue;
    }
    flags.push(arg);
    const next = args[i + 1];
    if (option.kind === "bool") {
      const explicit = next === "true" || next === "false";
      out[option.env] = explicit ? next : "true";
      if (explicit) i++;
      continue;
    }
    // Not "next starts with --": an --args value is itself a list of flags.
    if (next === undefined || next === "") {
      throw new BrowseConfigError(`${arg} requires a value`);
    }
    i++;
    if (option.kind === "value") {
      out[option.env] = next;
    } else {
      const prior = out[option.env] ?? env[option.env];
      out[option.env] = prior === undefined || prior === "" ? next : `${prior},${next}`;
    }
  }
  return { args: rest, env: out, flags };
}

const DAEMON_EXIT_WAIT_MS = 3000;

/**
 * Wait until `session`'s daemon has exited. Upstream's `close` answers before
 * the daemon exits (~100 ms), so a launch right after it could be refused as
 * "running". Gives up quietly after {@link DAEMON_EXIT_WAIT_MS}; the next
 * launch says so.
 */
export async function waitForDaemonExit(socketDir: string, sessions: readonly string[]): Promise<void> {
  const deadline = Date.now() + DAEMON_EXIT_WAIT_MS;
  while (sessions.some((session) => daemonRunning(socketDir, session)) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Every session with a pid file in `socketDir` (for `close --all`). */
export function knownSessions(socketDir: string): string[] {
  try {
    return readdirSync(socketDir).filter((f) => f.endsWith(".pid")).map((f) => f.slice(0, -".pid".length));
  } catch {
    return [];
  }
}

/**
 * Whether `session`'s daemon is running. Its pid file outlives `close`, so the
 * file alone says nothing; the process it names must be alive.
 */
export function daemonRunning(socketDir: string, session: string): boolean {
  let pid: number;
  try {
    pid = Number.parseInt(readFileSync(join(socketDir, `${session}.pid`), "utf8").trim(), 10);
  } catch {
    return false; // No pid file: never started.
  }
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM: alive but not ours to signal.
    return e instanceof Error && "code" in e && e.code === "EPERM";
  }
}

/**
 * Launch args with Chromium's `--mute-audio` added. Upstream splits the value
 * on newlines, or on a comma before another flag, so the flag joins with
 * whichever separator the value already uses.
 */
export function withMutedAudio(launchArgs: string | undefined): string {
  if (launchArgs === undefined || launchArgs === "") return "--mute-audio";
  if (launchArgs.split(/\n|,(?=--)/u).includes("--mute-audio")) return launchArgs;
  return `${launchArgs}${launchArgs.includes("\n") ? "\n" : ","}--mute-audio`;
}

/**
 * agent-browser refuses a session whose socket path, `<socket dir>/<name>.sock`,
 * is longer than this ("Socket path would be 104 bytes (max 103)"): macOS
 * holds a Unix socket path in 104 bytes including the terminator.
 */
const MAX_SOCKET_PATH_BYTES = 103;
const SESSION_HASH_CHARS = 8;

/**
 * Pure: `name`, or when its socket path would be too long, a shortened name
 * that still is. The socket dir carries the worktree name
 * (`~/.cache/beebox/browse/<worktree>/socket`), so a tour's or theme-check's
 * session name that fits in one worktree fails in another with a longer name.
 * The short form keeps a readable prefix and adds a hash of the whole name, so
 * every call with one name reaches the same daemon, and two long names that
 * share a prefix stay apart.
 */
export function fitSessionName(name: string, socketDir: string): string {
  const budget = MAX_SOCKET_PATH_BYTES - Buffer.byteLength(join(socketDir, ".sock"));
  if (Buffer.byteLength(name) <= budget) return name;
  const hash = createHash("sha256").update(name).digest("hex").slice(0, SESSION_HASH_CHARS);
  let prefix = name.slice(0, Math.max(0, budget - SESSION_HASH_CHARS - 1));
  while (prefix !== "" && Buffer.byteLength(prefix) > budget - SESSION_HASH_CHARS - 1) prefix = prefix.slice(0, -1);
  prefix = prefix.replace(/[-_.]+$/u, "");
  if (prefix === "") {
    throw new BrowseConfigError(`the browser socket directory leaves no room for a session name (${String(budget)} bytes): ${socketDir}`);
  }
  return `${prefix}-${hash}`;
}

/**
 * End the daemons of `sessions` that are still running after a failed
 * `close`. A worker attached to another session's browser (`--browser-of`)
 * cannot close once that browser is gone: upstream's `close` fails to connect
 * and the daemon stays alive, its pid file vouching for it to the reaper
 * forever. `close` is the recovery command, so it ends the session's own
 * daemon instead. Returns the sessions it stopped.
 */
export async function stopDaemons(socketDir: string, sessions: readonly string[]): Promise<string[]> {
  const stopped: string[] = [];
  for (const session of sessions) {
    if (!daemonRunning(socketDir, session)) continue;
    const pid = Number.parseInt(readFileSync(join(socketDir, `${session}.pid`), "utf8").trim(), 10);
    try {
      process.kill(pid, "SIGTERM");
      stopped.push(session);
    } catch (_e) {
      // Exited between the check and the signal: nothing to stop.
    }
  }
  await waitForDaemonExit(socketDir, stopped);
  return stopped;
}
