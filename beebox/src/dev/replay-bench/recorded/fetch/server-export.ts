/**
 * Runs on the server, sent there over ssh as one bundled script. It reads a
 * box's data and writes to stdout only; it changes nothing on the server.
 *
 * `sessions` prints gzipped JSON lines (`Frame`): the files of each session
 * that passes `SessionDates`, and the parts of the box's own records dated
 * before the cutoff. The bytes sent are the bytes that were judged, so a
 * session that grows between the two steps cannot slip through.
 *
 * `git` prints a git bundle that ends at the last commit before the cutoff.
 * `git bundle create` can only end at an existing ref, and making one would
 * write to the box, so the two-line bundle header is written here, followed by
 * the pack from `git pack-objects`.
 */

import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { createGzip } from "node:zlib";
import { refuseSessionsNamingSealed, SessionDates, type JudgedSession, type SessionVerdict } from "./eligibility.js";

export type Frame =
  | { kind: "file"; path: string; base64: string }
  | { kind: "reflog"; lines: string[] }
  | { kind: "manifest"; lines: string[] }
  | { kind: "marker"; sessionId: string; text: string }
  | { kind: "verdicts"; counts: Partial<Record<SessionVerdict, number>> };

class GitFailedError extends Error {
  constructor(command: string | undefined, stderr: string) {
    super(`git ${String(command)} failed: ${stderr}`);
    this.name = "GitFailedError";
  }
}

class LateHistoryError extends Error {
  constructor(late: number) {
    super(`Nothing was sent: ${String(late)} commits under the chosen tip are dated after the cutoff, or there is no tip`);
    this.name = "LateHistoryError";
  }
}

class UsageError extends Error {
  constructor() {
    super("usage: <sessions|git> <box home> <cutoff>");
    this.name = "UsageError";
  }
}

const GIT = ["-c", "safe.directory=*", "-c", "pack.threads=1"];

function gitText(repo: string, args: string[]): string {
  const done = spawnSync("git", [...GIT, "-C", repo, ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (done.status !== 0) throw new GitFailedError(args[0], done.stderr);
  return done.stdout.trim();
}

function exportGit(repo: string, sealedFrom: string): void {
  const tip = gitText(repo, ["rev-list", "-1", `--before=${sealedFrom}`, "main"]);
  if (tip === "") throw new LateHistoryError(0);
  const cutoff = Date.parse(sealedFrom) / 1000;
  // `--before` tests the tip only. A commit merged into it could carry a later date.
  const late = gitText(repo, ["log", "--format=%ct %at", tip]).split("\n")
    .filter((line) => line.split(" ").some((seconds) => Number(seconds) >= cutoff));
  if (late.length > 0) throw new LateHistoryError(late.length);
  process.stdout.write(`# v2 git bundle\n${tip} refs/heads/main\n\n`);
  const pack = spawn("git", [...GIT, "-C", repo, "pack-objects", "--stdout", "--revs", "--delta-base-offset", "-q"], { stdio: ["pipe", "inherit", "inherit"] });
  pack.stdin.end(`${tip}\n`);
  pack.on("close", (code) => { process.exitCode = code ?? 1; });
}

function filesUnder(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

/** The session's main transcript and its subagent files. */
function sessionFiles(projectDir: string, sessionId: string): string[] {
  const nested = filesUnder(path.join(projectDir, sessionId, "subagents"));
  return [path.join(projectDir, `${sessionId}.jsonl`), ...nested];
}

interface Candidate extends JudgedSession {
  files: string[];
  contents: Buffer[];
}

function judge(projectDir: string, { sessionId, sealedFrom }: { sessionId: string; sealedFrom: string }): Candidate {
  const files = sessionFiles(projectDir, sessionId);
  const dates = new SessionDates(sealedFrom);
  const contents = files.map((file) => fs.readFileSync(file));
  for (const [index, content] of contents.entries()) {
    // Subagent `.meta.json` files hold a name and no entries.
    if (!files[index]?.endsWith(".jsonl")) continue;
    for (const line of content.toString("utf8").split("\n")) dates.observe(line);
  }
  const verdict = dates.verdict();
  // Only an eligible session's bytes are kept; the sealed ones are large and go nowhere.
  const kept = verdict === "eligible" ? contents : [];
  return { sessionId, verdict, files, contents: kept, holds: (text) => kept.some((content) => content.includes(text)) };
}

function linesBefore(file: string, isBefore: (line: string) => boolean): string[] {
  return fs.readFileSync(file, "utf8").split("\n").filter((line) => line !== "" && isBefore(line));
}

function exportSessions(home: string, sealedFrom: string): void {
  const out = createGzip();
  out.pipe(process.stdout);
  const send = (frame: Frame): void => { out.write(`${JSON.stringify(frame)}\n`); };
  const counts: Partial<Record<SessionVerdict, number>> = {};
  const box = path.join(home, "box");
  const projects = path.join(home, ".claude/projects");

  const candidates = fs.readdirSync(projects).flatMap((project) => {
    const projectDir = path.join(projects, project);
    return fs.readdirSync(projectDir).filter((entry) => entry.endsWith(".jsonl"))
      .map((name) => judge(projectDir, { sessionId: path.basename(name, ".jsonl"), sealedFrom }));
  });
  const verdicts = refuseSessionsNamingSealed(candidates);
  for (const { sessionId, files, contents } of candidates) {
    const verdict = verdicts.get(sessionId) ?? "unreadable";
    counts[verdict] = (counts[verdict] ?? 0) + 1;
    if (verdict !== "eligible") continue;
    for (const [index, file] of files.entries()) {
      send({ kind: "file", path: path.relative(projects, file), base64: contents[index]?.toString("base64") ?? "" });
    }
    const marker = path.join(box, ".beebox/chat-turn-marker", `${sessionId}.json`);
    if (fs.existsSync(marker)) send({ kind: "marker", sessionId, text: fs.readFileSync(marker, "utf8") });
  }

  const cutoff = Date.parse(sealedFrom);
  // A reflog line is `<old> <new> <name> <email> <seconds> <zone>\t<subject>`; the subject is not needed and not sent.
  const reflog = linesBefore(path.join(box, ".git/logs/HEAD"), (line) => {
    const seconds = /> (\d+) [+-]\d{4}(?:\t|$)/.exec(line)?.[1];
    return seconds !== undefined && Number(seconds) * 1000 < cutoff;
  });
  send({ kind: "reflog", lines: reflog.map((line) => line.split("\t", 1)[0] ?? "") });
  const manifest = linesBefore(path.join(box, "_bookkeeping/usage/session-manifest.jsonl"), (line) => {
    const time = /"timestamp"\s*:\s*"([^"]+)"/.exec(line)?.[1];
    return time !== undefined && Date.parse(time) < cutoff;
  });
  send({ kind: "manifest", lines: manifest });
  send({ kind: "verdicts", counts });
  out.end();
}

const [mode, home, sealedFrom] = process.argv.slice(2);
if (home === undefined || sealedFrom === undefined || Number.isNaN(Date.parse(sealedFrom))) throw new UsageError();
if (mode === "git") exportGit(path.join(home, "box"), sealedFrom);
else if (mode === "sessions") exportSessions(home, sealedFrom);
else throw new UsageError();
