/**
 * Commits what a chat turn changed and left uncommitted (Track 8 of
 * plan:fast-cheap-box). The prompt asks the agent to commit; a small model
 * forgets about one time in three. No model is called here.
 *
 * Claude Code reports each `Edit` and `Write` with the file's text before it, so
 * the chat holds a chain of texts for every file it edited. A file is committed
 * only when that chain accounts for the whole difference between HEAD and the
 * disk. Anything else in the file belongs to the person, a sync, another chat, a
 * subagent or a shell command, and the file is left with a note for the agent.
 */

import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { z } from "zod";
import type { ChatBackendMessage } from "../../../../services/claude-chat-types.js";
import { acquireBoxWork } from "../../../../lib/box-maintenance/admission.js";
import { changedFiles, stageAndCommitPaths, unstageFiles, withBoxGitLock } from "../../../../lib/git/core/operations.js";
import { boxGit } from "../../../../lib/git/env.js";
import { errnoCode, errorMessage } from "../../../../shared/error-guards.js";
import { noteLeftFiles, type LeftFile } from "../../turn-marker.js";

/** Git's id for a text, or null for no file. */
type TextId = string | null;

interface FileEdit {
  /** Undefined when Claude Code did not report it. */
  before: TextId | undefined;
  after: string;
  /** Its turn finished. Only then can it be committed. */
  finished: boolean;
}

interface EditedFile {
  edits: FileEdit[];
  /** Its note is written. The file is then the agent's to settle, until the agent edits it again. */
  noted: boolean;
}

const editResultSchema = z.object({
  filePath: z.string(), oldString: z.string(), newString: z.string(), replaceAll: z.boolean(),
  originalFile: z.string().nullable(), staged: z.literal(false).optional(),
});
const writeResultSchema = z.object({
  type: z.enum(["create", "update"]), filePath: z.string(), content: z.string(),
  originalFile: z.string().nullable(), staged: z.literal(false).optional(),
});

const REASONS = {
  mixed: "it also holds a change you did not make with Edit or Write. If that change is not yours, leave the file to them",
  gone: "you edited it, and then it was moved or deleted. Finish that and commit it, if it was you",
  stopped: "your turn ended before it was finished. Commit it or undo it, as they want",
} as const;

function textId(text: string): string {
  const bytes = Buffer.from(text, "utf8");
  return createHash("sha1").update(`blob ${String(bytes.length)}\0`).update(bytes).digest("hex");
}

/** What Claude Code's `Edit` writes. Deleting whole lines takes their last newline too. */
function applyEdit(original: string, edit: { oldString: string; newString: string; replaceAll: boolean }): string {
  const { oldString, newString, replaceAll } = edit;
  const old = newString === "" && !oldString.endsWith("\n") && original.includes(`${oldString}\n`) ? `${oldString}\n` : oldString;
  return replaceAll ? original.replaceAll(old, () => newString) : original.replace(old, () => newString);
}

/** The file edit a tool result reports, or null for any other message. */
function editIn(msg: ChatBackendMessage): { file: string; edit: FileEdit } | null {
  if ("provider" in msg || msg.type !== "user" || msg.parent_tool_use_id !== null) return null;
  const edited = editResultSchema.safeParse(msg.tool_use_result);
  if (edited.success) {
    const { filePath, originalFile } = edited.data;
    // With no original text the result cannot be known, so nothing on disk will match it.
    if (originalFile === null) return { file: filePath, edit: { before: undefined, after: "", finished: false } };
    return { file: filePath, edit: { before: textId(originalFile), after: textId(applyEdit(originalFile, edited.data)), finished: false } };
  }
  const written = writeResultSchema.safeParse(msg.tool_use_result);
  if (!written.success) return null;
  const { type, filePath, content, originalFile } = written.data;
  const unreported = type === "create" ? null : undefined;
  return { file: filePath, edit: { before: originalFile === null ? unreported : textId(originalFile), after: textId(content), finished: false } };
}

interface GitEntry { id: string; executable: boolean }
interface FileState { head: GitEntry | undefined; index: GitEntry | undefined; disk: { id: TextId; executable: boolean } }

/**
 * Whether these edits are the only thing that differs from HEAD: unbroken, they
 * lead from the text in HEAD to the text on disk, nobody staged another text or a
 * deletion, and nobody changed whether the file is executable.
 */
function accountsFor(edits: readonly FileEdit[], { head, index, disk }: FileState): boolean {
  const from = head?.id ?? null;
  if (head !== undefined && (head.executable !== disk.executable || index?.executable === !head.executable)) return false;
  const stageable = new Set([from]);
  let reached: TextId | undefined = disk.id;
  for (const { before, after } of edits.toReversed()) {
    if (after !== reached) return false;
    stageable.add(after);
    if (before === from) return index === undefined ? head === undefined : stageable.has(index.id);
    reached = before;
  }
  return false;
}

/** The path with links followed; for a file that is gone, through its folder. */
function realPath(file: string): string {
  try {
    return realpathSync.native(file);
  } catch (e) {
    if (errnoCode(e) !== "ENOENT" || path.dirname(file) === file) throw e;
    return path.join(realPath(path.dirname(file)), path.basename(file));
  }
}

/** Box-relative, or null for a file outside the box. */
function pathInBox(boxRoot: string, file: string): string | null {
  try {
    const relative = path.relative(realPath(boxRoot), realPath(file));
    return relative === ".." || relative.startsWith(`..${path.sep}`) ? null : relative;
  } catch (e) {
    // Thrown from here it would end the chat's run.
    console.warn(`[ChatSession] ${boxRoot}: could not place ${file}, so Bee Box will not check that it is committed:`, e);
    return null;
  }
}

async function diskState(file: string): Promise<FileState["disk"]> {
  try {
    const stat = await fs.lstat(file);
    // Something else now stands in its place, a link for one; no edit accounts for that.
    if (!stat.isFile()) return { id: "", executable: false };
    return { id: textId(await fs.readFile(file, "utf8")), executable: (stat.mode & 0o100) !== 0 };
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return { id: null, executable: false };
    throw e;
  }
}

/** The files git lists, from `ls-tree` (`<mode> blob <id>\t<path>`) or `ls-files --stage` (`<mode> <id> <stage>\t<path>`). */
async function gitEntries(boxRoot: string, args: string[]): Promise<Map<string, GitEntry>> {
  const listed = await boxGit(boxRoot).raw(args);
  return new Map(listed.split("\0").filter((entry) => entry !== "").map((entry) => {
    const tab = entry.indexOf("\t");
    const [mode, ...rest] = entry.slice(0, tab).split(" ");
    return [entry.slice(tab + 1), { id: rest.find((field) => field.length >= 40) ?? "", executable: mode === "100755" }];
  }));
}

async function commitFiles(boxRoot: string, { paths, sessionId }: { paths: string[]; sessionId: string }): Promise<void> {
  const [only] = paths;
  const what = paths.length === 1 && only !== undefined ? path.basename(only) : `${String(paths.length)} files`;
  try {
    await stageAndCommitPaths(boxRoot, {
      paths,
      message: `Chat: update ${what}\n\nThe agent made this change in a chat and did not commit it, so Bee Box did.`,
      trailers: { "Commit-Source": "chat-fallback", Session: sessionId },
    });
  } catch (e) {
    await unstageFiles(boxRoot, paths);
    throw e;
  }
}

export interface Leftovers {
  /** A raw backend message of the live run. */
  observe(msg: ChatBackendMessage): void;
  /**
   * A turn finished, and the page has been told. With `commitNow` its leftovers are
   * committed in the background; without, they wait for the end of the next turn.
   */
  finished(turn: { commitNow: boolean }): void;
  /** The turn was stopped or failed: what it changed is left, with a note. Edits that waited behind it are committed. */
  stopped(turn: { commitNow: boolean }): void;
  /** The turn that finished edits waited for will not come: commit them now. */
  abandoned(): void;
  /** Settles when no commit is under way. Never rejects. */
  settled(): Promise<void>;
}

export function createLeftovers({ boxRoot, sessionId }: { boxRoot: string; sessionId: () => string | null }): Leftovers {
  /** By box-relative path. */
  const files = new Map<string, EditedFile>();
  let working: Promise<void> = Promise.resolve();

  /** Forget these edits: they are committed, or there was nothing to commit. */
  function forget(relative: string, done: readonly FileEdit[]): void {
    const file = files.get(relative);
    if (file === undefined) return;
    file.edits = file.edits.filter((edit) => !done.includes(edit));
    if (file.edits.length === 0) files.delete(relative);
  }

  /** Commit the files whose `turn` edits account for them; return the files left and why. */
  async function commitTurn(id: string, turn: ReadonlyMap<string, FileEdit[]>): Promise<LeftFile[]> {
    const paths = [...turn.keys()];
    const changed = new Set(await changedFiles(boxRoot, paths));
    const heads = await gitEntries(boxRoot, ["ls-tree", "-z", "HEAD", "--", ...paths]);
    const indexed = await gitEntries(boxRoot, ["ls-files", "--stage", "-z", "--", ...paths]);
    const ready: string[] = [];
    const left: LeftFile[] = [];
    for (const [relative, edits] of turn) {
      if (!changed.has(relative)) { forget(relative, edits); continue; }
      const disk = await diskState(path.join(boxRoot, relative));
      // Git reads `*`, `?`, `[` and `\` in a path as a pattern, which could take in another file.
      const exact = !/[*?[\\]/.test(relative) && accountsFor(edits, { head: heads.get(relative), index: indexed.get(relative), disk });
      if (disk.id !== null && exact) ready.push(relative);
      else left.push({ path: relative, reason: disk.id === null ? REASONS.gone : REASONS.mixed });
    }
    if (ready.length === 0) return left;
    try {
      await commitFiles(boxRoot, { paths: ready, sessionId: id });
      for (const relative of ready) forget(relative, turn.get(relative) ?? []);
      return left;
    } catch (e) {
      console.warn(`[ChatSession] ${boxRoot}: chat ${id} left ${ready.join(", ")} uncommitted, and Bee Box could not commit it:`, e);
      const reason = `the commit was refused. Fix it and commit it. ${errorMessage(e).trim().slice(0, 800)}`;
      return [...left, ...ready.map((relative) => ({ path: relative, reason }))];
    }
  }

  async function commitAndNote(id: string, turn: ReadonlyMap<string, FileEdit[]>): Promise<void> {
    const work = await acquireBoxWork(boxRoot, { reason: "chat turn commit", inherited: null });
    try {
      const left = await work.run(() => withBoxGitLock(boxRoot, () => commitTurn(id, turn)));
      noteLeftFiles(boxRoot, { sessionId: id, left: left.filter(({ path: relative }) => {
        const file = files.get(relative);
        // A turn that opened meanwhile edited it, or was stopped and noted it: that turn's end decides.
        if (file === undefined || file.noted || file.edits.at(-1) !== turn.get(relative)?.at(-1)) return false;
        file.noted = true;
        return true;
      }) });
    } finally {
      await work.release();
    }
  }

  /** Commit in the background what finished turns left. */
  function commitFinished(): void {
    const id = sessionId();
    const turn = new Map([...files].filter(([, file]) => !file.noted && file.edits.every((edit) => edit.finished)).map(([relative, file]) => [relative, [...file.edits]]));
    if (id === null || turn.size === 0) return;
    working = working.then(() => commitAndNote(id, turn)).catch((e: unknown) => {
      // Box maintenance refuses the work, for one. The files stay open for the next turn's end.
      console.warn(`[ChatSession] ${boxRoot}: could not check what chat ${id} left uncommitted:`, e);
    });
  }

  return {
    observe(msg) {
      const found = editIn(msg);
      const relative = found === null ? null : pathInBox(boxRoot, found.file);
      if (found === null || relative === null) return;
      const file = files.get(relative) ?? { edits: [], noted: false };
      file.edits.push(found.edit);
      file.noted = false;
      files.set(relative, file);
    },
    finished({ commitNow }) {
      for (const file of files.values()) for (const edit of file.edits) edit.finished = true;
      if (commitNow) commitFinished();
    },
    stopped({ commitNow }) {
      const left: LeftFile[] = [];
      for (const [relative, file] of files) {
        const unfinished = file.edits.filter((edit) => !edit.finished);
        if (unfinished.length === 0) continue;
        file.noted = true;
        // Dropped for good, so that a later edit on top of them cannot commit them.
        forget(relative, unfinished);
        left.push({ path: relative, reason: REASONS.stopped });
      }
      const id = sessionId();
      if (id !== null) noteLeftFiles(boxRoot, { sessionId: id, left });
      if (commitNow) commitFinished();
    },
    abandoned: commitFinished,
    settled: () => working,
  };
}
