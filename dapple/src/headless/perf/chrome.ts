// Launch a Chrome of its own for `cli perf`: a fresh profile, a DevTools port
// the browser picks, background throttling off, and one page target attached
// over a flat session. DAPPLE_CHROME names the binary; otherwise the
// newest Chrome for Testing that agent-browser (bin/browse) installed, else an
// installed Google Chrome.
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { Cdp, CdpError, Page } from "./cdp.js";

const APP_CHROME = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
];

/** `p`, or nothing after `ms`; the timer is cleared either way. */
async function within(p: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([p, new Promise((r) => (timer = setTimeout(r, ms)))]);
  } finally {
    clearTimeout(timer);
  }
}

/** The Chrome binary `cli perf` runs. */
export function findChrome(): string {
  const named = process.env["DAPPLE_CHROME"];
  if (named !== undefined && named !== "") return named;
  const dir = join(homedir(), ".agent-browser/browsers");
  const testing = existsSync(dir)
    ? readdirSync(dir)
        .filter((d) => d.startsWith("chrome-"))
        .toSorted((a, b) => b.localeCompare(a, undefined, { numeric: true }))
        .map((d) => join(dir, d, "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"))
        .find((p) => existsSync(p))
    : undefined;
  const found = testing ?? APP_CHROME.find((p) => existsSync(p));
  if (found === undefined) throw new CdpError({ detail: "no Chrome found; set DAPPLE_CHROME to a Chrome or Chromium binary" });
  return found;
}

export interface Browser {
  readonly binary: string;
  readonly version: string;
  readonly page: Page;
  close: () => Promise<void>;
}

async function waitForPort(profile: string, child: ChildProcess): Promise<string> {
  const file = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 300; i++) {
    if (child.exitCode !== null) throw new CdpError({ detail: `Chrome exited (${String(child.exitCode)}) before opening its DevTools port` });
    if (existsSync(file)) {
      const [port, path] = readFileSync(file, "utf8").split("\n");
      if (port !== undefined && path !== undefined && path !== "") return `ws://127.0.0.1:${port}${path}`;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new CdpError({ detail: "Chrome did not open its DevTools port within 15 s" });
}

/** Start Chrome (`headed`: in a window; else headless), with any further command-line `args`, and attach to one blank page. */
export async function launchChrome(a: { headed: boolean; args?: readonly string[] }): Promise<Browser> {
  const binary = findChrome();
  const profile = mkdtempSync(join(tmpdir(), "dapple-perf-"));
  const args = [
    `--user-data-dir=${profile}`,
    "--remote-debugging-port=0",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
    "--disable-features=CalculateNativeWinOcclusion",
    "--enable-unsafe-webgpu",
    ...(a.headed ? [] : ["--headless=new"]),
    ...(a.args ?? []),
    "about:blank",
  ];
  const child = spawn(binary, args, { stdio: "ignore" });
  const exited = new Promise<void>((resolve) => {
    child.once("exit", () => resolve());
    // A binary that cannot start: waitForPort sees no port and reports it.
    child.once("error", () => resolve());
  });
  const cleanup = async (): Promise<void> => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await within(exited, 5000);
    rmSync(profile, { recursive: true, force: true });
  };
  try {
    const cdp = await Cdp.connect(await waitForPort(profile, child));
    const version: unknown = await cdp.send({ method: "Browser.getVersion" });
    const { targetId } = targetOf(await cdp.send({ method: "Target.createTarget", params: { url: "about:blank" } }));
    const attached: unknown = await cdp.send({ method: "Target.attachToTarget", params: { targetId, flatten: true } });
    const session: unknown = typeof attached === "object" && attached !== null ? Reflect.get(attached, "sessionId") : undefined;
    if (typeof session !== "string") throw new CdpError({ detail: "attaching to the page gave no session" });
    const close = async (): Promise<void> => {
      // Best effort: the browser may already be gone; the kill below owns cleanup.
      await within(cdp.send({ method: "Browser.close" }).catch(() => {}), 5000);
      cdp.close();
      await cleanup();
    };
    const product: unknown = typeof version === "object" && version !== null ? Reflect.get(version, "product") : undefined;
    return { binary, version: String(product ?? "?"), page: new Page({ cdp, session }), close };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

function targetOf(result: unknown): { targetId: string } {
  const id: unknown = typeof result === "object" && result !== null ? Reflect.get(result, "targetId") : undefined;
  if (typeof id !== "string") throw new CdpError({ detail: "Target.createTarget gave no target id" });
  return { targetId: id };
}
