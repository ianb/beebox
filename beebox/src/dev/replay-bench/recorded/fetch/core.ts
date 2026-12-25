/**
 * Copies the replayable part of a production box to this machine: a git bundle
 * and the sessions that pass the exclusion rule (`eligibility.ts`). Everything
 * lands in the private data directory, outside every repository.
 */

import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { build } from "esbuild";
import { jsonlLines } from "../../../../lib/jsonl-lines.js";
import { PACKAGE_ROOT } from "../../../../lib/package-root.js";
import { SEALED_FROM, SessionDates, type SessionVerdict } from "./eligibility.js";
import type { Frame } from "./server-export.js";

class ServerScriptError extends Error {
  constructor() {
    super("The export script for the server did not build");
    this.name = "ServerScriptError";
  }
}

class ServerRunError extends Error {
  constructor(mode: string, code: number | null) {
    super(`The ${mode} export on the server ended with code ${String(code)}`);
    this.name = "ServerRunError";
  }
}

class UnsafeNameError extends Error {
  constructor(name: string) {
    super(`Refused a box or file name: ${name}`);
    this.name = "UnsafeNameError";
  }
}

export interface FetchSummary {
  box: string;
  /** Sessions on the server by verdict; only `eligible` ones were copied. */
  sessions: Partial<Record<SessionVerdict, number>>;
  files: number;
  bundleBytes: number;
}

async function serverScript(): Promise<string> {
  const built = await build({
    entryPoints: [path.join(PACKAGE_ROOT, "src/dev/replay-bench/recorded/fetch/server-export.ts")],
    bundle: true, platform: "node", format: "esm", write: false,
  });
  const text = built.outputFiles[0]?.text;
  if (text === undefined) throw new ServerScriptError();
  return text;
}

/** Run the export script on the server in `mode`; its stdout, and a promise of its exit. */
function runOnServer(mode: "sessions" | "git", { box, script }: { box: string; script: string }): { stdout: NodeJS.ReadableStream; done: Promise<void> } {
  const remote = `nice -n 19 node --input-type=module - ${mode} /var/lib/beebox/${box} ${SEALED_FROM}`;
  const child = spawn(path.join(PACKAGE_ROOT, "deploy/prod-ssh"), [remote], { stdio: ["pipe", "pipe", "inherit"] });
  child.stdin.end(script);
  const done = new Promise<void>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => { if (code === 0) resolve(); else reject(new ServerRunError(mode, code)); });
  });
  return { stdout: child.stdout, done };
}

/** Where a file the server names goes; a name that climbs out of `root` is refused. */
function targetIn(root: string, relative: string): string {
  const target = path.resolve(root, relative);
  if (!target.startsWith(`${root}${path.sep}`)) throw new UnsafeNameError(relative);
  return target;
}

function writeFrame(root: string, frame: Frame): void {
  const write = (relative: string, content: string | Buffer): void => {
    const target = targetIn(root, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    fs.writeFileSync(target, content, { mode: 0o600 });
  };
  switch (frame.kind) {
    case "file": write(path.join("projects", frame.path), Buffer.from(frame.base64, "base64")); return;
    case "marker": write(path.join("markers", `${frame.sessionId}.json`), frame.text); return;
    case "reflog": write("reflog.txt", `${frame.lines.join("\n")}\n`); return;
    case "manifest": write("session-manifest.jsonl", `${frame.lines.join("\n")}\n`); return;
    case "verdicts": write("verdicts.json", JSON.stringify(frame.counts)); return;
  }
}

/** Fetch one box into `<dataDir>/raw/<box>/`. A git bundle that is already there is kept: its end is fixed by the cutoff. */
export async function fetchBox(box: string, { dataDir }: { dataDir: string }): Promise<FetchSummary> {
  if (!/^[a-z][\da-z-]*$/.test(box)) throw new UnsafeNameError(box);
  const root = path.join(dataDir, "raw", box);
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  fs.chmodSync(dataDir, 0o700);
  const script = await serverScript();

  const summary: FetchSummary = { box, sessions: {}, files: 0, bundleBytes: 0 };
  const sessions = runOnServer("sessions", { box, script });
  const gunzip = createGunzip();
  const received = pipeline(sessions.stdout, gunzip);
  for await (const line of jsonlLines(gunzip)) {
    // Our own script, from this commit, wrote the line.
    const frame: Frame = JSON.parse(line);
    writeFrame(root, frame);
    if (frame.kind === "file") summary.files += 1;
    if (frame.kind === "verdicts") summary.sessions = frame.counts;
  }
  await Promise.all([received, sessions.done]);

  const bundle = path.join(root, "box.bundle");
  if (fs.existsSync(bundle)) return { ...summary, bundleBytes: fs.statSync(bundle).size };
  const git = runOnServer("git", { box, script });
  await Promise.all([pipeline(git.stdout, fs.createWriteStream(bundle, { mode: 0o600 })), git.done]);
  summary.bundleBytes = fs.statSync(bundle).size;
  return summary;
}

/** Whether a transcript already on this machine holds an entry from the sealed period. */
export function holdsSealedEntry(transcript: string): boolean {
  const dates = new SessionDates(SEALED_FROM);
  for (const line of transcript.split("\n")) dates.observe(line);
  return dates.verdict() === "dated-after-cutoff";
}
