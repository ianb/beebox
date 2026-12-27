/**
 * Turn the Mac's display on and keep it on while something captures the
 * screen of a browser. With the display asleep Chrome draws no frame, so a
 * capture (`Page.captureScreenshot`) stalls and agent-browser gives up after
 * 30 s ("os error 35"). Used by `bin/browse screenshot`, `bin/tour` and the
 * card screenshot test.
 *
 * It does not first ask whether the display is on: `caffeinate -u` changes
 * nothing visible on a lit display, and nothing waits for it. The hold lasts
 * through the capture, so the display can light while the capture waits.
 *
 * No relative imports: `bin/browse` loads this under plain Node, the others
 * through tsx.
 */
import { spawn } from "node:child_process";

export interface HoldDisplayOptions {
  readonly platform?: NodeJS.Platform;
  /** The program to run in place of `caffeinate`; for tests. */
  readonly command?: string;
}

/**
 * Best-effort: does nothing off macOS, and never throws or reports a failure,
 * because the caller's own work is still worth trying. Returns the release;
 * the hold also ends when this process does (`-w`).
 */
export function holdDisplayOn(options?: HoldDisplayOptions): () => void {
  const platform = options?.platform ?? process.platform;
  const command = options?.command ?? "caffeinate";
  if (platform !== "darwin") return () => {};
  // `-u` turns a dark display on; `-d` keeps it on.
  const child = spawn(command, ["-u", "-d", "-w", String(process.pid)], { stdio: "ignore" });
  child.on("error", () => {}); // Missing or refused: the capture runs as if this were not here.
  child.unref();
  return () => { child.kill(); };
}
