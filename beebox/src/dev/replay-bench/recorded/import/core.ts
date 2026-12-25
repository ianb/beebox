/** Turns one fetched box (`../fetch/core.ts`) into recorded cases and a list of its background jobs. */

import { execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { caseFileSchema, type CaseFile } from "../case-file.js";
import { changedCardsAmong } from "../checks.js";
import { annexedFiles, commitsMadeBy, mainLineCommits, parseReflog, reachableRevisions, revisionAt, type RevisionEvidence } from "./box-history.js";
import { holdsSealedEntry } from "../fetch/core.js";
import { jobTypeOf } from "./job-type.js";
import { missingEvidenceOf } from "./missing-evidence.js";
import { historyBefore, splitTurns, type RecordedTurn } from "./transcript.js";

const execFileAsync = promisify(execFile);

/** Commits older than this cannot be a starting revision: no kept transcript reaches back so far. */
const HISTORY_SINCE = "2026-08-01T00:00:00Z";
/** A turn's last commit can land just after its last line. */
const SETTLE_MS = 2000;

export interface ImportSummary {
  box: string;
  chats: number;
  casesByJobType: Record<string, number>;
  skippedByReason: Record<string, number>;
  casesWithMissingEvidence: number;
  backgroundJobs: number;
}

const manifestSchema = z.object({ sessionId: z.string(), task: z.string(), timestamp: z.string() });
const markerSchema = z.object({ head: z.string(), time: z.string() });

interface Session {
  id: string;
  /** The box directory the chat worked in; empty for the box root. */
  contextDir: string;
  turns: RecordedTurn[];
}

interface FetchedBox {
  name: string;
  root: string;
  repo: string;
}

/** The bundle as a bare repository, made on first use. */
async function openRepo(root: string): Promise<string> {
  const repo = path.join(root, "box.git");
  const made = await fs.stat(path.join(repo, "refs/heads/main")).then(() => true, () => false);
  if (!made) {
    await execFileAsync("git", ["init", "-q", "--bare", repo]);
    await execFileAsync("git", ["-C", repo, "fetch", "-q", path.join(root, "box.bundle"), "refs/heads/main:refs/heads/main"]);
  }
  return repo;
}

class SealedSessionError extends Error {
  constructor() {
    super("A fetched transcript holds an entry from the sealed period; fetch the box again into an empty directory");
    this.name = "SealedSessionError";
  }
}

async function readSessions(root: string): Promise<Session[]> {
  const projects = path.join(root, "projects");
  const files = (await fs.readdir(projects, { recursive: true })).filter((name) => /^[^/]+\/[^/]+\.jsonl$/.test(name)).toSorted();
  return Promise.all(files.map(async (name) => {
    const text = await fs.readFile(path.join(projects, name), "utf8");
    // The exporter refused these too, but a copy from an older export can outlive a later refusal.
    if (holdsSealedEntry(text)) throw new SealedSessionError();
    const cwd = /"cwd":"([^"]*)"/.exec(text)?.[1] ?? "";
    return { id: path.basename(name, ".jsonl"), contextDir: /\/box\/(.+)$/.exec(cwd)?.[1] ?? "", turns: splitTurns(text.split("\n")) };
  }));
}

function count(counts: Record<string, number>, name: string): void {
  counts[name] = (counts[name] ?? 0) + 1;
}

async function revisionEvidence({ root, repo }: FetchedBox, sessionId: string): Promise<RevisionEvidence> {
  const moves = parseReflog(await fs.readFile(path.join(root, "reflog.txt"), "utf8"));
  const marker = await fs.readFile(path.join(root, "markers", `${sessionId}.json`), "utf8").catch((_e: unknown) => null /* ignore: most chats have no marker */);
  if (marker !== null) {
    const { head, time } = markerSchema.parse(JSON.parse(marker));
    moves.push({ revision: head, at: Date.parse(time) });
  }
  const held = await reachableRevisions(repo);
  return { moves, commits: await mainLineCommits(repo, { since: HISTORY_SINCE }), holds: (revision) => held.has(revision) };
}

/** The case for one turn, or the reason there is none. */
async function caseFor(session: Session, { index, box, evidence }: { index: number; box: FetchedBox; evidence: RevisionEvidence }): Promise<CaseFile | string> {
  const turn = session.turns[index];
  if (turn === undefined || !turn.fromPerson) return "not-sent-by-a-person";
  if (turn.duringTurn) return "sent-during-a-running-turn";
  const start = revisionAt(Date.parse(turn.sentAt), evidence);
  if (!start.found) return start.reason;
  const end = revisionAt(Date.parse(turn.endedAt) + SETTLE_MS, evidence);

  const commands = turn.tools.flatMap(({ input }) => (typeof input["command"] === "string" ? [input["command"]] : []));
  const commits = end.found ? await commitsMadeBy(commands, { repo: box.repo, from: start.revision, to: end.revision }) : [];
  const changedFiles = [...new Set(commits.flatMap(({ files }) => files))].toSorted();
  const previous = session.turns[index - 1];
  const quietMs = previous === undefined ? null : Date.parse(turn.sentAt) - Date.parse(previous.endedAt);
  const jobType = jobTypeOf({ message: turn.message, reply: turn.reply, toolCount: turn.tools.length, changedFiles: changedFiles.length, quietMs });
  return caseFileSchema.parse({
    id: `${box.name}-${session.id.slice(0, 8)}-${String(index + 1).padStart(3, "0")}`,
    jobType,
    title: `A recorded ${jobType} turn from the box ${box.name}, ${turn.sentAt.slice(0, 10)}`,
    origin: "recorded",
    at: turn.sentAt,
    history: historyBefore(session.turns, index),
    messages: [turn.message],
    files: {},
    silenceExpected: turn.reply === "" && !turn.interrupted,
    missingEvidence: missingEvidenceOf(turn, { annexed: await annexedFiles(box.repo, start) }),
    box: { name: box.name, revision: start.revision, revisionFrom: start.source },
    send: { ...turn.context, contextDir: session.contextDir },
    original: {
      reply: turn.reply, commits, changedFiles, tools: turn.tools.map(({ name }) => name), models: turn.models,
      durationMs: Date.parse(turn.endedAt) - Date.parse(turn.sentAt), interrupted: turn.interrupted,
    },
    expected: turn.interrupted ? null : { replied: turn.reply !== "", changedCards: changedCardsAmong(changedFiles) },
  } satisfies CaseFile);
}

/** Import `<dataDir>/raw/<box>/` into `<dataDir>/cases/` and `<dataDir>/background-jobs/<box>.json`. */
export async function importBox(name: string, { dataDir }: { dataDir: string }): Promise<ImportSummary> {
  const root = path.join(dataDir, "raw", name);
  const box: FetchedBox = { name, root, repo: await openRepo(root) };
  const casesDir = path.join(dataDir, "cases");
  const jobsDir = path.join(dataDir, "background-jobs");
  for (const dir of [casesDir, jobsDir]) await fs.mkdir(dir, { recursive: true, mode: 0o700 });

  const manifest = (await fs.readFile(path.join(root, "session-manifest.jsonl"), "utf8")).split("\n")
    .filter((line) => line !== "").map((line) => manifestSchema.parse(JSON.parse(line)));
  const tasks = new Map(manifest.map((entry) => [entry.sessionId, entry]));
  const sessions = await readSessions(root);
  const summary: ImportSummary = { box: name, chats: 0, casesByJobType: {}, skippedByReason: {}, casesWithMissingEvidence: 0, backgroundJobs: 0 };

  const jobs: unknown[] = [];
  for (const session of sessions) {
    const entry = tasks.get(session.id);
    if (entry !== undefined) {
      jobs.push({
        sessionId: session.id, task: entry.task, startedAt: entry.timestamp,
        models: [...new Set(session.turns.flatMap(({ models }) => models))],
        durationMs: session.turns.reduce((total, turn) => total + Date.parse(turn.endedAt) - Date.parse(turn.sentAt), 0),
        tools: session.turns.flatMap(({ tools }) => tools).length,
      });
      continue;
    }
    summary.chats += 1;
    const evidence = await revisionEvidence(box, session.id);
    for (const index of session.turns.keys()) {
      const made = await caseFor(session, { index, box, evidence });
      if (typeof made === "string") {
        count(summary.skippedByReason, made);
        continue;
      }
      await fs.writeFile(path.join(casesDir, `${made.id}.json`), JSON.stringify(made, null, 2), { mode: 0o600 });
      count(summary.casesByJobType, made.jobType);
      if (made.missingEvidence.length > 0) summary.casesWithMissingEvidence += 1;
    }
  }
  await fs.writeFile(path.join(jobsDir, `${name}.json`), JSON.stringify(jobs, null, 2), { mode: 0o600 });
  summary.backgroundJobs = jobs.length;
  return summary;
}
