// # What a chat turn leaves uncommitted
//
// A small model makes the right edit and forgets to commit it: 12 of 40 bench
// runs on 2026-12-25. Bee Box then commits it (Track 8 of plan:fast-cheap-box),
// but only a file whose whole difference from HEAD is this chat's own `Edit` and
// `Write` calls. These tests drive real sessions on the fake backend in a real
// repository; `edit` and `write` change the file and report it as Claude Code
// does, with the text the file held before.
import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ChatSession } from "../../../../../src/core/chat/session/run/core.js";
import { ensureIncomingDir } from "../../../../../src/core/incoming.js";
import { installValidationHooks } from "../../../../../src/core/install-validation-hooks.js";
import { PACKAGE_ROOT } from "../../../../../src/lib/package-root.js";
import { createFakeChatBackend, type FakeChatBackend, type FakeChatBackendRun } from "../../../../../src/services/claude-chat/core.js";
import { withBoxGitLock } from "../../../../../src/lib/git/core/operations.js";
import { invariant } from "../../../../../src/shared/invariant.js";
import { consoleLines } from "../../../../helpers/console-lines.js";
import { makeTmpBox, type TmpBox } from "../../../../helpers/test-helpers.js";

const ERRANDS = "_content/Errands.doc.card";
const NOTES = "_content/Notes.doc.card";
const card = (body: string): string => `---\ntitle: A list\n---\n${body}`;

async function boxWithCards(t: Test): Promise<TmpBox> {
  const box = await makeTmpBox({ git: true });
  t.teardown(() => box.cleanup());
  await box.write(ERRANDS, card("- bread\n- milk\n"));
  await box.write(NOTES, card("- beans\n"));
  box.commitAll("seed");
  return box;
}

interface Chat { backend: FakeChatBackend; session: ChatSession; id: string }

function chat(t: Test, { box, id }: { box: TmpBox; id: string }): Chat {
  const backend = createFakeChatBackend();
  const session = new ChatSession(box.root, { backend, engine: "claude", sessionFile: null, initialSessionId: id });
  t.teardown(async () => { session.stop(); await session.whenLeftoversSettled(); });
  return { backend, session, id };
}

function liveRun({ backend }: Chat): FakeChatBackendRun {
  const run = backend.lastRun();
  invariant(run !== null, "the send started a run");
  return run;
}

function report(run: FakeChatBackendRun, { result, parent }: { result: Record<string, unknown>; parent?: string | undefined }): void {
  run.emitMessage({ type: "user", session_id: "s", parent_tool_use_id: parent ?? null, message: { role: "user", content: [] }, tool_use_result: result });
}

interface Edit { path: string; old: string; to: string; parent?: string }

function edit(run: FakeChatBackendRun, { box, path, old, to, parent }: Edit & { box: TmpBox }): void {
  const filePath = join(box.root, path);
  const originalFile = readFileSync(filePath, "utf8");
  writeFileSync(filePath, originalFile.replace(old, to));
  report(run, { parent, result: { filePath, oldString: old, newString: to, originalFile, structuredPatch: [], userModified: false, replaceAll: false } });
}

function write(run: FakeChatBackendRun, { box, path, content }: { box: TmpBox; path: string; content: string }): void {
  const filePath = join(box.root, path);
  const originalFile = existsSync(filePath) ? readFileSync(filePath, "utf8") : null;
  writeFileSync(filePath, content);
  report(run, { result: { type: originalFile === null ? "create" : "update", filePath, content, originalFile, structuredPatch: [] } });
}

/** End the turn, then wait for the check behind it. Returns HEAD's subject as the page is told "done". */
async function endTurn({ backend, session }: Chat, opts?: { isError: boolean }): Promise<string> {
  const head = new Promise<string>((resolve) => { session.once("done", () => { resolve(execFileSync("git", ["log", "-1", "--format=%s"], { cwd: session["boxRoot"] }).toString().trim()); }); });
  backend.lastRun()?.emitResult(opts);
  const subject = await head;
  await new Promise((resolve) => { setImmediate(resolve); });
  await session.whenLeftoversSettled();
  return subject;
}

function git(box: TmpBox, ...args: string[]): string {
  return execFileSync("git", args, { cwd: box.root }).toString().trimEnd();
}

/** What the last send told the agent about uncommitted files. */
function uncommittedNote(run: FakeChatBackendRun): string | null {
  const text = (run.sent.at(-1) ?? []).map((block) => (block.type === "text" ? block.text : "")).join("");
  return /<uncommitted>[\S\s]*<\/uncommitted>/.exec(text)?.[0] ?? null;
}

// The page hears "done" while HEAD is still "seed", so nothing waits for the
// commit. `_content/incoming/` ignores itself in git: a card there waits to be filed.
void test("a forgotten edit and a new card are committed after the page has its answer", async (t) => {
  const box = await boxWithCards(t);
  const priya = chat(t, { box, id: "s1" });
  await priya.session.send("add a furnace filter");
  const run = liveRun(priya);
  edit(run, { box, path: ERRANDS, old: "- milk\n", to: "- milk\n- furnace filter\n" });
  edit(run, { box, path: ERRANDS, old: "filter", to: "filter, 16x25" });
  write(run, { box, path: "_content/Sizes.doc.card", content: card("Filter: 16x25\n") });
  await ensureIncomingDir(box.root);
  write(run, { box, path: "_content/incoming/Page.doc.card", content: card("A page\n") });

  t.check(await endTurn(priya), "seed");
  t.check(git(box, "log", "-1", "--format=%B", "--name-status"), `Chat: update 2 files

The agent made this change in a chat and did not commit it, so Bee Box did.

Commit-Source: chat-fallback
Session: s1


M\t_content/Errands.doc.card
A\t_content/Sizes.doc.card`);
  t.check(git(box, "status", "--porcelain"), "");
});

// Deleting `- bread` without its newline removes the whole line, as Claude Code
// was seen to do on 2026-12-25; the tool's result still says only "- bread".
void test("a deleted line is this chat's change too", async (t) => {
  const box = await boxWithCards(t);
  const priya = chat(t, { box, id: "s1" });
  await priya.session.send("we have bread");
  const originalFile = await box.read(ERRANDS);
  await box.write(ERRANDS, card("- milk\n"));
  report(liveRun(priya), { result: { filePath: box.path(ERRANDS), oldString: "- bread", newString: "", originalFile, structuredPatch: [], userModified: false, replaceAll: false } });
  await endTurn(priya);
  t.check(git(box, "status", "--porcelain"), "");
});

// The agent's own commit moves HEAD to the middle of the chain, and only the
// edit after it is left over.
void test("an edit after the agent's own commit is committed alone", async (t) => {
  const box = await boxWithCards(t);
  const priya = chat(t, { box, id: "s1" });
  await priya.session.send("add two things");
  const run = liveRun(priya);
  edit(run, { box, path: ERRANDS, old: "- milk\n", to: "- milk\n- tape\n" });
  box.commitAll("Add tape");
  edit(run, { box, path: ERRANDS, old: "- tape\n", to: "- tape\n- glue\n" });
  await endTurn(priya);
  t.check(git(box, "log", "--format=%s", "-3"), "Chat: update Errands.doc.card\nAdd tape\nseed");
});

// Each chat commits the file only it changed. The errands hold both chats' lines,
// so neither chat can account for the whole difference and neither commits it.
void test("two chats at once commit their own files and leave the one they share", async (t) => {
  const box = await boxWithCards(t);
  await box.write("_content/Sizes.doc.card", card("Filter\n"));
  box.commitAll("seed sizes");
  const priya = chat(t, { box, id: "priya" });
  const bram = chat(t, { box, id: "bram" });
  await priya.session.send("one");
  await bram.session.send("two");
  edit(liveRun(priya), { box, path: ERRANDS, old: "- bread\n", to: "- bread\n- from Priya\n" });
  edit(liveRun(bram), { box, path: ERRANDS, old: "- milk\n", to: "- milk\n- from Bram\n" });
  edit(liveRun(priya), { box, path: NOTES, old: "beans", to: "peas" });
  edit(liveRun(bram), { box, path: "_content/Sizes.doc.card", old: "Filter", to: "Filter 16x25" });
  await Promise.all([endTurn(priya), endTurn(bram)]);

  t.check(git(box, "log", "-2", "--format=%(trailers:key=Session,valueonly,separator=)", "--name-only").split("\n").filter((line) => line !== "").toSorted(), [
    "_content/Notes.doc.card", "_content/Sizes.doc.card", "bram", "priya",
  ]);
  t.check(git(box, "status", "--porcelain"), " M _content/Errands.doc.card");
});

// The person is half way through a line in the same card, and has another card
// open. Neither is committed or staged. The agent hears of the shared card once,
// and not of the one it never touched.
void test("a person's unfinished text is never committed under the chat's name", async (t) => {
  const box = await boxWithCards(t);
  const priya = chat(t, { box, id: "s1" });
  await priya.session.send("add tape");
  edit(liveRun(priya), { box, path: ERRANDS, old: "- milk\n", to: "- milk\n- tape\n" });
  await box.write(ERRANDS, `${await box.read(ERRANDS)}- ask Bram whether the`);
  await box.write(NOTES, card("- beans\n- half a thou"));
  await endTurn(priya);
  t.check({ head: git(box, "log", "-1", "--format=%s"), status: git(box, "status", "--porcelain") }, {
    head: "seed",
    status: " M _content/Errands.doc.card\n M _content/Notes.doc.card",
  });

  await priya.session.send("thanks");
  t.check(uncommittedNote(liveRun(priya)), `<uncommitted>
You changed these files in an earlier turn and they are not committed:
- _content/Errands.doc.card: it also holds a change you did not make with Edit or Write. If that change is not yours, leave the file to them
</uncommitted>`);
  await endTurn(priya);
  await priya.session.send("and again");
  t.check(uncommittedNote(liveRun(priya)), null);
});

// The box's real commit check refuses a card with a home directory in it. The
// person already has the answer; the card stays as the agent left it, unstaged,
// and the agent hears why at its next turn.
void test("a card the box refuses stays on disk and the agent is told why", async (t) => {
  const box = await boxWithCards(t);
  const before = process.env["BBX_HOOK_BIN"];
  process.env["BBX_HOOK_BIN"] = join(PACKAGE_ROOT, "bin/bbx");
  try {
    await installValidationHooks(box.root);
  } finally {
    if (before === undefined) delete process.env["BBX_HOOK_BIN"]; else process.env["BBX_HOOK_BIN"] = before;
  }
  box.commitAll("hooks");
  const warnings = consoleLines(t, "warn");
  const priya = chat(t, { box, id: "s1" });
  await priya.session.send("note where the scan is");
  // Assembled, so that the repository's own path check does not read it as a leak.
  const home = ["", "Users", "someone", ""].join("/");
  edit(liveRun(priya), { box, path: ERRANDS, old: "- milk\n", to: `- milk\n- file ${home}scan.pdf\n` });
  await endTurn(priya);
  t.check({ head: git(box, "log", "-1", "--format=%s"), status: git(box, "status", "--porcelain") }, { head: "hooks", status: " M _content/Errands.doc.card" });
  t.check(warnings(), [any(String).includes("chat s1 left _content/Errands.doc.card uncommitted, and Bee Box could not commit it")]);

  await priya.session.send("thanks");
  t.check(uncommittedNote(liveRun(priya)), any(String).includes(`Absolute machine path in card content: ${home}`));
});

// `git mv` after the edit: the chain names the old path only, so committing it
// would record a deletion with no new file. Both halves are left for the agent.
void test("an edited card that was then moved is left whole", async (t) => {
  const box = await boxWithCards(t);
  const priya = chat(t, { box, id: "s1" });
  await priya.session.send("file this under done");
  edit(liveRun(priya), { box, path: ERRANDS, old: "- milk\n", to: "- milk\n- tape\n" });
  git(box, "mv", ERRANDS, "_content/Done.doc.card");
  await endTurn(priya);
  t.check(git(box, "log", "-1", "--format=%s"), "seed");
  await priya.session.send("thanks");
  t.check(uncommittedNote(liveRun(priya)), any(String).includes("- _content/Errands.doc.card: you edited it, and then it was moved or deleted"));
});

// The subagent is still building and commits its own work. The parent's file does
// not wait for it.
void test("a live subagent's file is left alone and the parent's is committed", async (t) => {
  const box = await boxWithCards(t);
  const priya = chat(t, { box, id: "s1" });
  await priya.session.send("build me a view, and add tape");
  const run = liveRun(priya);
  run.emitBackgroundTasks(["Build the view"]);
  edit(run, { box, path: NOTES, old: "beans", to: "half built", parent: "agent-call" });
  edit(run, { box, path: ERRANDS, old: "- milk\n", to: "- milk\n- tape\n" });
  await endTurn(priya);
  t.check({ committed: git(box, "show", "--format=", "--name-only"), status: git(box, "status", "--porcelain") }, {
    committed: ERRANDS,
    status: " M _content/Notes.doc.card",
  });
});

// The second message opens a turn as the first ends, so git is left to that
// turn. Its end commits both turns' edits.
void test("with a queued message, the next turn's end commits both", async (t) => {
  const box = await boxWithCards(t);
  const priya = chat(t, { box, id: "s1" });
  await priya.session.send("add tape");
  const run = liveRun(priya);
  priya.session.enqueue("and glue");
  edit(run, { box, path: ERRANDS, old: "- milk\n", to: "- milk\n- tape\n" });
  await endTurn(priya);
  while (run.sent.length < 2) await new Promise((resolve) => { setImmediate(resolve); });
  t.check(git(box, "log", "-1", "--format=%s"), "seed");
  edit(run, { box, path: ERRANDS, old: "- tape\n", to: "- tape\n- glue\n" });
  await endTurn(priya);
  t.check({ log: git(box, "log", "-2", "--format=%s"), status: git(box, "status", "--porcelain") }, { log: "Chat: update Errands.doc.card\nseed", status: "" });
});

// The first turn's edit waited for the second, and the second was stopped. What
// the first finished is still committed; only the stopped turn's card is left.
void test("a stopped turn does not strand the finished one before it", async (t) => {
  const box = await boxWithCards(t);
  t.capture(console, "warn"); // the failed result's own log line
  const priya = chat(t, { box, id: "s1" });
  await priya.session.send("add tape");
  const run = liveRun(priya);
  priya.session.enqueue("and peas");
  edit(run, { box, path: ERRANDS, old: "- milk\n", to: "- milk\n- tape\n" });
  await endTurn(priya);
  while (run.sent.length < 2) await new Promise((resolve) => { setImmediate(resolve); });
  edit(run, { box, path: NOTES, old: "beans", to: "peas" });
  await endTurn(priya, { isError: true });
  t.check({ committed: git(box, "show", "--format=", "--name-only"), status: git(box, "status", "--porcelain") }, {
    committed: ERRANDS,
    status: " M _content/Notes.doc.card",
  });
});

// The person pressed stop, so the edit may be the thing they stopped. It is
// named to the agent. A later good turn does not commit it, even by editing the
// same card on top of it.
void test("a stopped turn's edit is left, and stays left", async (t) => {
  const box = await boxWithCards(t);
  t.capture(console, "warn"); // the failed result's own log line
  const priya = chat(t, { box, id: "s1" });
  await priya.session.send("add tape");
  edit(liveRun(priya), { box, path: ERRANDS, old: "- milk\n", to: "- milk\n- tape\n" });
  await endTurn(priya, { isError: true });
  await priya.session.send("what time is it?");
  t.check(uncommittedNote(liveRun(priya)), any(String).includes("- _content/Errands.doc.card: your turn ended before it was finished"));
  await endTurn(priya);
  await priya.session.send("add glue");
  edit(liveRun(priya), { box, path: ERRANDS, old: "- tape\n", to: "- tape\n- glue\n" });
  await endTurn(priya);
  t.check({ head: git(box, "log", "-1", "--format=%s"), status: git(box, "status", "--porcelain") }, { head: "seed", status: " M _content/Errands.doc.card" });
});

// The first turn's commit waits for git while the person sends again. When git is
// free, only the first turn's card is committed: the second turn is not finished.
void test("a commit that had to wait takes only the finished turn's files", async (t) => {
  const box = await boxWithCards(t);
  const priya = chat(t, { box, id: "s1" });
  await priya.session.send("add tape");
  const run = liveRun(priya);
  edit(run, { box, path: ERRANDS, old: "- milk\n", to: "- milk\n- tape\n" });
  let free = (): void => {};
  const busy = withBoxGitLock(box.root, () => new Promise<void>((resolve) => { free = resolve; }));
  const done = once(priya.session, "done");
  run.emitResult();
  await done;
  await priya.session.send("and peas");
  edit(run, { box, path: NOTES, old: "beans", to: "peas" });
  await new Promise((resolve) => { setImmediate(resolve); });
  free();
  await busy;
  await priya.session.whenLeftoversSettled();
  t.check({ committed: git(box, "show", "--format=", "--name-only"), status: git(box, "status", "--porcelain") }, {
    committed: ERRANDS,
    status: " M _content/Notes.doc.card",
  });
});

// What a person staged exists nowhere else, so staging the chat's text over it
// would lose it.
void test("a card someone staged another version of is left", async (t) => {
  const box = await boxWithCards(t);
  const original = await box.read(ERRANDS);
  await box.write(ERRANDS, card("- staged by Bram\n"));
  git(box, "add", ERRANDS);
  await box.write(ERRANDS, original);
  const priya = chat(t, { box, id: "s1" });
  await priya.session.send("add tape");
  edit(liveRun(priya), { box, path: ERRANDS, old: "- milk\n", to: "- milk\n- tape\n" });
  await endTurn(priya);
  t.check({ head: git(box, "log", "-1", "--format=%s"), staged: git(box, "show", `:${ERRANDS}`) }, { head: "seed", staged: card("- staged by Bram") });
});

// `git rm --cached` keeps the file and stages its deletion. Committing the chat's
// edit would add the card back.
void test("a card whose deletion someone staged is left", async (t) => {
  const box = await boxWithCards(t);
  git(box, "rm", "--cached", "--quiet", ERRANDS);
  const priya = chat(t, { box, id: "s1" });
  await priya.session.send("add tape");
  edit(liveRun(priya), { box, path: ERRANDS, old: "- milk\n", to: "- milk\n- tape\n" });
  await endTurn(priya);
  t.check({ head: git(box, "log", "-1", "--format=%s"), status: git(box, "status", "--porcelain") }, { head: "seed", status: "D  _content/Errands.doc.card\n?? _content/Errands.doc.card" });
});

// The first turn left its commit to the queued one, and the person pressed stop
// before that one reached the run. No later turn will end, so the stop commits it.
void test("stopping before a queued message starts still commits the finished turn", async (t) => {
  const box = await boxWithCards(t);
  const priya = chat(t, { box, id: "s1" });
  await priya.session.send("add tape");
  const run = liveRun(priya);
  priya.session.enqueue("and glue");
  edit(run, { box, path: ERRANDS, old: "- milk\n", to: "- milk\n- tape\n" });
  priya.session.once("done", () => { setImmediate(() => { priya.session.stop(); }); });
  const closed = once(priya.session, "close");
  run.emitResult();
  await closed;
  await priya.session.whenStarted();
  await priya.session.whenLeftoversSettled();
  t.check({ sent: run.sent.length, log: git(box, "log", "-2", "--format=%s"), status: git(box, "status", "--porcelain") }, { sent: 1, log: "Chat: update Errands.doc.card\nseed", status: "" });
});

// A run that dies mid-turn sends no result at all.
void test("an edit in a run that closed mid-turn is named to the next turn", async (t) => {
  const box = await boxWithCards(t);
  const priya = chat(t, { box, id: "s1" });
  await priya.session.send("hello");
  await endTurn(priya);
  await priya.session.send("add tape");
  const run = liveRun(priya);
  edit(run, { box, path: ERRANDS, old: "- milk\n", to: "- milk\n- tape\n" });
  const closed = once(priya.session, "close");
  await run.close();
  await closed;
  await priya.session.whenLeftoversSettled();
  await priya.session.send("still there?");
  t.check(uncommittedNote(liveRun(priya)), any(String).includes("your turn ended before it was finished"));
});
