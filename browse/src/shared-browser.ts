/**
 * `--browser-of <host>`: a worker session works in its own tab of the host
 * session's Chrome instead of launching its own (plan:theme-check-shared-browser-and-batch).
 *
 * The host is an ordinary session of this worktree, so its Chrome is launched,
 * isolated and reaped like any other. A worker attaches once, the first time it
 * starts: it reads the host's CDP URL, opens a window and pins itself to its
 * tab. A window each, not a tab each: only a window's front tab is visible, and
 * Chrome throttles a hidden page's timers (a 50 ms `setTimeout` took 388 ms) and
 * pauses its animation frames, which slowed theme-check and could change what
 * it measures. Later
 * commands need neither (the worker's daemon stays connected), so they cost
 * nothing extra. A worker never re-attaches: a fresh tab would carry none of
 * the setup (viewport) the caller already applied, and could pass for it.
 */
import { run } from "agent-browser-typed";
import { daemonRunning } from "./launch-options.ts";
import { daemonPid } from "./reap.ts";
import { BrowseConfigError, sessionProfileDir } from "./worktree.ts";

export interface BrowserOf {
  args: string[];
  host: string | null;
}

/** Pure: pull `--browser-of <host>` out of the arguments. */
export function hoistBrowserOf(args: readonly string[]): BrowserOf {
  const indexes = args.flatMap((arg, index) => arg === "--browser-of" ? [index] : []);
  if (indexes.length > 1) throw new BrowseConfigError("--browser-of may only be specified once");
  const index = indexes[0];
  if (index === undefined) return { args: [...args], host: null };
  const host = args[index + 1];
  if (host === undefined || host === "" || host.startsWith("-")) {
    throw new BrowseConfigError("--browser-of requires a session name");
  }
  return { args: [...args.slice(0, index), ...args.slice(index + 2)], host };
}

/** Pure: the host's browser must be this machine's. */
export function isLocalCdpUrl(url: string): boolean {
  return /^ws:\/\/(?:127\.0\.0\.1|localhost):\d+\/devtools\/browser\/[\w-]+$/u.test(url);
}

/** Where a worker session stands, from its pid file. */
export type WorkerState = "never-started" | "running" | "exited";

/** Pure: a pid file that names a dead process means the worker lost its browser. */
export function workerState({ pid, alive }: { pid: number | null; alive: boolean }): WorkerState {
  if (pid === null) return "never-started";
  return alive ? "running" : "exited";
}

export function lostBrowserMessage(worker: string, how: string): string {
  return `--browser-of: session ${worker} lost its shared browser (its daemon ${how}); close it and start the run again`;
}

/**
 * Before the worker's first upstream call. `close` never comes here: a worker
 * disconnects with a plain `close`, and its tab ends with the host's browser.
 */
export async function joinSharedBrowser({ socketDir, worker, host, hostName }: {
  socketDir: string;
  worker: string;
  /** The host's session as the daemon knows it (after `fitSessionName`). */
  host: string;
  /** The name the caller gave, which names the host's profile. */
  hostName: string;
}): Promise<void> {
  if (host === worker) throw new BrowseConfigError("--browser-of names this session itself");
  const state = workerState({ pid: daemonPid(socketDir, worker), alive: daemonRunning(socketDir, worker) });
  if (state === "running") return;
  if (state === "exited") throw new BrowseConfigError(lostBrowserMessage(worker, "exited"));
  if (!daemonRunning(socketDir, host)) {
    throw new BrowseConfigError(`--browser-of: session ${host} is not running; open it first`);
  }
  // The query carries the host's own profile. agent-browser 0.41 restarts a
  // daemon's browser when a command arrives with other launch settings, so a
  // query with this worker's profile relaunched the host's Chrome and cut off
  // every worker attached before (seen 2026-11-22: CDP connection refused).
  const hostPid = daemonPid(socketDir, host);
  const hostEnv = { AGENT_BROWSER_SESSION: host, AGENT_BROWSER_PROFILE: await sessionProfileDir(hostName) };
  const url = (await run(["get", "cdp-url"], { env: hostEnv })).stdout.trim();
  if (daemonPid(socketDir, host) !== hostPid) {
    throw new BrowseConfigError(`--browser-of: session ${host} restarted its browser while this worker attached`);
  }
  if (!isLocalCdpUrl(url)) throw new BrowseConfigError(`--browser-of: session ${host} gave no local browser URL: ${url}`);
  const targetId = await openWindow(url);
  await run(["tab", targetId], { env: { AGENT_BROWSER_CDP: url, AGENT_BROWSER_PIN_TAB: "1" } });
}

const OPEN_WINDOW_TIMEOUT_MS = 10_000;

/** A new browser window over CDP (`Target.createTarget`); resolves to its page's target id. */
async function openWindow(browserUrl: string): Promise<string> {
  const socket = new WebSocket(browserUrl);
  try {
    return await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => { reject(new BrowseConfigError(`--browser-of: the shared browser did not open a window within ${String(OPEN_WINDOW_TIMEOUT_MS / 1000)} s`)); }, OPEN_WINDOW_TIMEOUT_MS);
      socket.addEventListener("error", () => { clearTimeout(timer); reject(new BrowseConfigError(`--browser-of: could not reach the shared browser at ${browserUrl}`)); });
      socket.addEventListener("open", () => {
        socket.send(JSON.stringify({ id: 1, method: "Target.createTarget", params: { url: "about:blank", newWindow: true } }));
      });
      socket.addEventListener("message", (event) => {
        const targetId = createdTargetId(String(event.data));
        if (targetId === undefined) return;
        clearTimeout(timer);
        if (targetId === null) reject(new BrowseConfigError(`--browser-of: the shared browser refused a new window: ${String(event.data)}`));
        else resolve(targetId);
      });
    });
  } finally {
    socket.close();
  }
}

/** Pure: the target id in a reply to request 1; null for an error reply; undefined for another message. */
export function createdTargetId(message: string): string | null | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(message);
  } catch (_e) {
    return undefined; // Not JSON: not the reply.
  }
  if (typeof parsed !== "object" || parsed === null || !("id" in parsed) || parsed.id !== 1) return undefined;
  const result = "result" in parsed && typeof parsed.result === "object" && parsed.result !== null ? parsed.result : null;
  const targetId = result !== null && "targetId" in result ? result.targetId : null;
  return typeof targetId === "string" && targetId !== "" ? targetId : null;
}
