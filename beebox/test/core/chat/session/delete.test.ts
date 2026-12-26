// # Chat session deletion
//
// Deletion severs beebox resume pointers before removing SDK storage, then
// permanently deletes the owned husk card. The SDK deletion function is
// injected here so the fixture never touches the developer's real Claude data.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { access, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { deleteChatSession } from "../../../../src/core/chat/session/delete/apply/core.js";
import { encodeProjectDir } from "../../../../src/core/chat/session/transcript-paths.js";
import { appendHistory, getMostActive, loadHistory, setMostActive } from "../../../../src/core/chat/session/history.js";
import { emptyReviewState, emptySessionState, loadReviewState, saveReviewState } from "../../../../src/core/chat/review/state.js";
import { ChatSessionRegistry } from "../../../../src/core/chat/session/registry/core.js";
import { ChatScheduleManager } from "../../../../src/core/chat/schedules/core.js";
import { createFakeChatBackend } from "../../../../src/services/claude-chat/core.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";
import { piSessionsDir } from "../../../../src/core/pi-sessions.js";
import { isRecord } from "../../../../src/shared/is-record.js";

/** The console.error calls made while `t` runs, with each logged `error` reduced to `Name: message` so the expected value holds no stack. */
function loggedErrors(t: Test) {
  const calls = t.capture(console, "error");
  return () => calls.args().map((args: unknown[]) => {
    const [message, detail] = args;
    if (typeof message !== "string" || !isRecord(detail) || !(detail["error"] instanceof Error)) throw new Error("unexpected console.error arguments");
    const sessionId = detail["sessionId"];
    return {
      message,
      ...(typeof sessionId === "string" ? { sessionId } : {}),
      error: `${detail["error"].name}: ${detail["error"].message}`,
    };
  });
}

async function missing(target: string): Promise<boolean> {
  try { await access(target); return false; } catch (_error) { return true; }
}

async function deletionErrorName(options: Parameters<typeof deleteChatSession>[0]): Promise<string> {
  try {
    await deleteChatSession(options);
    return "no error";
  } catch (error) {
    return error instanceof Error ? error.name : "unknown";
  }
}

/**
 * A box holding one chat session: its card, optionally its SDK transcript
 * (under a per-box projects dir the env var points at) and a history entry,
 * plus a registry and schedule manager to hand to `deleteChatSession`.
 * `digit` makes the session id and card name unique per example.
 */
async function chatFixture(opts: {
  digit: string;
  git?: boolean;
  title?: string;
  transcript?: boolean;
  history?: false | { contextDir?: string; engine?: "pi" };
  /** The engine stamped on the chat card. */
  engine?: "pi";
}) {
  const d = opts.digit;
  const box = await makeTmpBox(opts.git ? { git: true } : {});
  const sessionId = `${d.repeat(8)}-${d.repeat(4)}-4${d.repeat(3)}-8${d.repeat(3)}-${d.repeat(12)}`;
  const cardPath = `_content/chat/web/2026-08-07_${d.repeat(8)}.chat.card`;
  const oldProjectsRoot = process.env.BBX_CLAUDE_PROJECTS_DIR;
  const projectsRoot = join(box.root, "claude-projects");
  const projectDir = join(projectsRoot, encodeProjectDir(await realpath(box.root)));
  const jsonl = join(projectDir, `${sessionId}.jsonl`);
  if (opts.transcript) {
    process.env.BBX_CLAUDE_PROJECTS_DIR = projectsRoot;
    await mkdir(projectDir, { recursive: true });
    await writeFile(jsonl, "{}\n");
  }
  const titleLine = opts.title ? `title: ${opts.title}\n` : "";
  const engineLine = opts.engine === undefined ? "" : `engine: ${opts.engine}\n`;
  await box.write(cardPath, `---\ntype: chat\nsession: ${sessionId}\n${titleLine}${engineLine}---\n`);
  if (opts.history !== false && opts.history !== undefined) await appendHistory(box.root, { sessionId, ...opts.history });
  const registry = new ChatSessionRegistry(box.root, { backend: createFakeChatBackend() });
  const scheduleManager = new ChatScheduleManager(box.root, { onFire: () => {} });
  return {
    box, sessionId, cardPath, projectDir, jsonl, registry, scheduleManager,
    runtime: { registry, scheduleManager },
    /** Stops the managers, restores the projects env var, removes the box. */
    async cleanup() {
      scheduleManager.stopAll();
      registry.shutdown();
      if (oldProjectsRoot === undefined) delete process.env.BBX_CLAUDE_PROJECTS_DIR;
      else process.env.BBX_CLAUDE_PROJECTS_DIR = oldProjectsRoot;
      await box.cleanup();
    },
  };
}

// ## Full ordered delete
void test("Full ordered delete", async (t) => {
  t.teardown(async () => {
    try {
      await fx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const fx = await chatFixture({ digit: "1", git: true, title: "Junk chat", transcript: true, history: {} });
  const { box, sessionId, projectDir, jsonl, registry, scheduleManager } = fx;
  const sidecar = join(projectDir, sessionId);
  await mkdir(sidecar, { recursive: true });
  await writeFile(join(sidecar, "subagent.jsonl"), "{}\n");
  await setMostActive(box.root, sessionId);
  const review = emptyReviewState();
  review.sessions[sessionId] = emptySessionState();
  await saveReviewState(box.root, review);
  await box.write(`.beebox/activity-cursor/${sessionId}.json`, "{}\n");
  box.commitAll("seed chat");

  scheduleManager.addSchedule({
    label: "linked", alarm: false, announce: null, content: "later",
    durationMs: 60_000, sessionId,
  });
  const result = await deleteChatSession({
    boxRoot: box.root,
    sessionId,
    runtime: { registry, scheduleManager, maintenance: Promise.resolve() },
    sdkDelete: async (id) => {
      await rm(join(projectDir, `${id}.jsonl`), { force: true });
      await rm(join(projectDir, id), { recursive: true, force: true });
    },
  });
  t.check(result, {
    status: "deleted",
    sessionId: "11111111-1111-4111-8111-111111111111",
    schedulesCancelled: 1,
  });

  // All resumable state and the chat card are gone from the working tree:

  t.check(
    {
      transcript: await missing(jsonl),
      sidecar: await missing(sidecar),
      history: await loadHistory(box.root),
      active: await getMostActive(box.root),
      review: Object.keys((await loadReviewState(box.root)).sessions),
      schedules: scheduleManager.getActive().length,
      activityCursor: await missing(join(box.root, `.beebox/activity-cursor/${sessionId}.json`)),
      card: await missing(join(box.root, fx.cardPath)),
      trash: await box.list("_bookkeeping/trash"),
    },
    {
    transcript: true,
    sidecar: true,
    history: [],
    active: null,
    review: [],
    schedules: 0,
    activityCursor: true,
    card: true,
    trash: "_bookkeeping/trash/.gitkeep",
  },
  );
});

// ## Malformed callback state aborts before deletion
void test("Malformed callback state aborts before deletion", async (t) => {
  t.teardown(async () => {
    try {
      await fx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const fx = await chatFixture({ digit: "6" });
  const { box, sessionId, registry } = fx;
  await box.write(".beebox/chat-session-history.json", "{broken");
  const errorName = await deletionErrorName({ boxRoot: box.root, sessionId, runtime: fx.runtime });
  t.check({ errorName, blocked: registry.deletion.isBlocked(sessionId), huskMissing: await missing(join(box.root, fx.cardPath)) }, {
    errorName: "SyntaxError",
    blocked: false,
    huskMissing: false,
  });
});

// ## Context disagreement aborts before mutation
//
// The editable husk and the history index must name the same SDK cwd. A mismatch
// cannot be treated as an already-absent transcript.
void test("The editable husk and the history index must name the same SDK cwd.", async (t) => {
  t.teardown(async () => {
    try {
      await fx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const fx = await chatFixture({ digit: "3", history: { contextDir: "_content/landmark" } });
  const { box, sessionId } = fx;
  await box.write("_content/landmark/.keep", "");
  const errorName = await deletionErrorName({ boxRoot: box.root, sessionId, runtime: fx.runtime });
  t.check({ errorName, history: await loadHistory(box.root), huskMissing: await missing(join(box.root, fx.cardPath)) }, {
    errorName: "SessionStorageContextMismatchError",
    history: [
      "33333333-3333-4333-8333-333333333333",
    ],
    huskMissing: false,
  });
});

// ## A failed delete commit can be retried after restart
//
// If the git commit fails after permanent storage deletion, a fresh registry can
// finish cleanup after the permanent card deletion.
void test("If the git commit fails after permanent storage deletion, a fresh registry ca...", async (t) => {
  t.teardown(async () => {
    try {
      restartedRegistry.shutdown();
      await fx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const fx = await chatFixture({ digit: "4", git: true, transcript: true, history: {} });
  const { box, sessionId, projectDir, registry, scheduleManager } = fx;
  await box.write(`.beebox/activity-cursor/${sessionId}.json`, "{}\n");
  await box.commitAll("seed retry chat");
  const errors = loggedErrors(t);
  const first = await deleteChatSession({
    boxRoot: box.root,
    sessionId,
    runtime: fx.runtime,
    sdkDelete: async (id) => rm(join(projectDir, `${id}.jsonl`), { force: true }),
    commitHusks: async () => { throw new Error("fixture commit failure"); },
  });
  // The log tells an operator the transcript is gone but the card commit still has to be retried:
  t.check(errors(), [{ message: "chat-delete: card deletion commit failed after transcript deletion", error: "Error: fixture commit failure" }]);
  registry.shutdown();
  const restartedRegistry = new ChatSessionRegistry(box.root, { backend: createFakeChatBackend() });
  const second = await deleteChatSession({ boxRoot: box.root, sessionId, runtime: { registry: restartedRegistry, scheduleManager } });
  t.check({ first, second, cursorGone: await missing(join(box.root, `.beebox/activity-cursor/${sessionId}.json`)), cardGone: await missing(join(box.root, fx.cardPath)), latest: await import("simple-git").then(async ({ simpleGit }) => (await simpleGit(box.root).log()).latest?.message), trash: await box.list("_bookkeeping/trash") }, {
    first: {
      status: "cleanup-required",
      sessionId: "44444444-4444-4444-8444-444444444444",
      storage: "absent",
      retry: "delete-husk",
    },
    second: {
      status: "deleted",
      sessionId: "44444444-4444-4444-8444-444444444444",
      schedulesCancelled: 0,
    },
    cursorGone: true,
    cardGone: true,
    latest: "Delete chat conversation",
    trash: "_bookkeeping/trash/.gitkeep",
  });
});

// ## An uncommitted chat card is deleted without a commit
void test("An uncommitted chat card is deleted without a commit", async (t) => {
  t.teardown(async () => {
    try {
      await fx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const fx = await chatFixture({ digit: "5", git: true, transcript: true, history: {} });
  const { box, sessionId, projectDir } = fx;
  const result = await deleteChatSession({ boxRoot: box.root, sessionId, runtime: fx.runtime, sdkDelete: async (id) => rm(join(projectDir, `${id}.jsonl`), { force: true }) });
  t.check({ result, cardGone: await missing(join(box.root, fx.cardPath)), commit: await import("simple-git").then(({ simpleGit }) => simpleGit(box.root).log().then((log) => log.total)) }, {
    result: {
      status: "deleted",
      sessionId: "55555555-5555-4555-8555-555555555555",
      schedulesCancelled: 0,
    },
    cardGone: true,
    commit: 1,
  });
});

// ## SDK no-change failure restores beebox state
void test("SDK no-change failure restores beebox state", async (t) => {
  t.teardown(async () => {
    try {
      await fx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const fx = await chatFixture({ digit: "2", transcript: true, history: {} });
  const { box, sessionId, jsonl, registry, scheduleManager } = fx;
  await setMostActive(box.root, sessionId);
  const review = emptyReviewState();
  review.sessions[sessionId] = emptySessionState();
  await saveReviewState(box.root, review);
  scheduleManager.addSchedule({
    label: "restore-me", alarm: false, announce: null, content: "later",
    durationMs: 60_000, sessionId,
  });
  const errors = loggedErrors(t);
  t.check(
    await deletionErrorName({
      boxRoot: box.root,
      sessionId,
      runtime: { registry, scheduleManager, maintenance: Promise.resolve() },
      sdkDelete: async () => { throw new TypeError("fixture SDK failure"); },
    }),
    "TypeError",
  );
  // The log says nothing was deleted and the beebox state is back:
  t.check(errors(), [{ message: "chat-delete: failed before transcript deletion; state restored", sessionId, error: "TypeError: fixture SDK failure" }]);

  t.check(
    {
      transcriptPresent: !(await missing(jsonl)),
      history: await loadHistory(box.root),
      active: await getMostActive(box.root),
      reviewed: Object.keys((await loadReviewState(box.root)).sessions),
      schedules: scheduleManager.getActive().map((schedule) => schedule.label),
      blocked: registry.deletion.isBlocked(sessionId),
    },
    {
    transcriptPresent: true,
    history: [
      "22222222-2222-4222-8222-222222222222",
    ],
    active: "22222222-2222-4222-8222-222222222222",
    reviewed: [
      "22222222-2222-4222-8222-222222222222",
    ],
    schedules: [
      "restore-me",
    ],
    blocked: false,
  },
  );
});

// ## A pi chat's session file is its storage
// The card's engine stamp names pi when the history entry is gone.
for (const [name, opts] of [["history", { history: { engine: "pi" } }], ["card", { engine: "pi" }]] as const) {
  void test(`A pi chat's session file is its storage (engine from the ${name})`, async (t) => {
    const fx = await chatFixture({ digit: "3", ...opts });
    t.teardown(() => fx.cleanup());
    const { box, sessionId, registry, scheduleManager } = fx;
    const piFile = join(piSessionsDir(box.root), `2026-10-29T21-33-48-061Z_${sessionId}.jsonl`);
    const otherFile = join(piSessionsDir(box.root), "2026-10-29T21-33-48-061Z_33333333-0000-4000-8000-000000000000.jsonl");
    await mkdir(piSessionsDir(box.root), { recursive: true });
    await writeFile(piFile, "{}\n");
    await writeFile(otherFile, "{}\n");

    const result = await deleteChatSession({ boxRoot: box.root, sessionId, runtime: { registry, scheduleManager, maintenance: Promise.resolve() } });
    t.check(
      { status: result.status, piFileGone: await missing(piFile), otherKept: !(await missing(otherFile)), history: await loadHistory(box.root) },
      { status: "deleted", piFileGone: true, otherKept: true, history: [] },
    );
  });
}
