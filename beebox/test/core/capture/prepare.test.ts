// # Capture preparation worker
//
// `prepareCaptureSession` turns a sealed staging session into a committed capture
// document under the target chat's `tmp-capture/`, then delivers a `<capture>`
// message. Transcription is scripted via the `fake` service so the whole pipeline
// — concat → transcribe → assemble → validate → commit → deliver — runs
// deterministically with no API key or Claude subprocess.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, str } from "@ianbicking/tap-check/check";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile, appendFile, readFile, readdir, rm, access } from "node:fs/promises";
import { parse as parseYaml } from "yaml";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";
import { makeTmpBox, type TmpBox } from "../../helpers/test-helpers.js";
import { consoleLines } from "../../helpers/console-lines.js";
import { splitCardContent } from "../../../src/exports/cards.js";
import { createEventBus, type BusEvent } from "../../../src/core/event-bus/core.js";
import type { ChatSession } from "../../../src/core/chat/session/run/core.js";
import { ChatSessionRegistry } from "../../../src/core/chat/session/registry/core.js";
import { createFakeChatBackend } from "../../../src/services/claude-chat/core.js";
import { plainTestPrompt, tick } from "../../helpers/chat-session-spawner-helpers.js";
import { appendHistory, resolveSessionLogPath } from "../../../src/core/chat/session/history.js";
import {
  createStagingSession,
  addAudioChunk,
  addPhoto,
  setStagingState,
  readStagingSession,
} from "../../../src/core/capture/staging-store/core.js";
import { prepareCaptureSession } from "../../../src/core/capture/prepare/core.js";
import { sessionBasenameFor } from "../../../src/core/capture/prepare/write-cards.js";
import { buildCaptureWrapper } from "../../../src/core/capture/prepare/deliver.js";
import { readRecent } from "../../../src/core/notification/log.js";

async function pathExists(p: string) {
  try { await access(p); return true; } catch (_e) { return false; }
}

// Arrow-free-at-call-site git inspection (keeps inline `=>` out of the
// example blocks).
function commitReport(boxRoot: string, { baseA, baseB }: { baseA: string; baseB: string }) {
  const rows = execFileSync("git", ["log", "--format=%H%x09%s"], { cwd: boxRoot })
    .toString().trim().split("\n").map((l) => l.split("\t"));
  const subjectA = "Capture: " + baseA;
  const subjectB = "Capture: " + baseB;
  const countA = rows.filter((r) => r[1] === subjectA).length;
  const countB = rows.filter((r) => r[1] === subjectB).length;
  const rowA = rows.find((r) => r[1] === subjectA);
  const rowB = rows.find((r) => r[1] === subjectB);
  function filesOf(hash: string) {
    return execFileSync("git", ["show", "--name-only", "--format=", hash], { cwd: boxRoot })
      .toString().trim().split("\n").filter(Boolean);
  }
  const hashA = rowA?.[0];
  const hashB = rowB?.[0];
  const filesA = hashA === undefined ? [] : filesOf(hashA);
  const filesB = hashB === undefined ? [] : filesOf(hashB);
  const aIsolated = filesA.length > 0 && filesA.every((f) => f.includes(baseA)) && !filesA.some((f) => f.includes(baseB));
  const bIsolated = filesB.length > 0 && filesB.every((f) => f.includes(baseB)) && !filesB.some((f) => f.includes(baseA));
  // Single combined verdict: each capture committed exactly once, and each
  // commit's files belong only to that capture (the F1 cross-contamination fix).
  return countA === 1 && countB === 1 && aIsolated && bIsolated;
}

// Persisted bus events carry `unknown` data; parse it with the event's own schema.
function userMessages(events: BusEvent[]) {
  return events.filter((e) => e.event === "chat-user-message").map((e) => e.data);
}
function captureStatuses(events: BusEvent[]) {
  return events.filter((e) => e.event === "capture-status").map((e) => e.data);
}

const GITIGNORE = ["_tmp/", ".beebox/", "**/*.attach/**/*.webm", "**/*.attach/**/*.m4a", "**/*.attach/**/*.jpg"].join("\n") + "\n";

// Scripted transcription, keyed by the concatenated clip filename.
const SCRIPT = {
  "audio-001.webm": {
    text: "Walked through the kitchen.",
    duration: 4,
    words: [
      { word: "Walked", start: 0, end: 1 },
      { word: "through", start: 1, end: 2 },
      { word: "the", start: 2, end: 3 },
      { word: "kitchen.", start: 3, end: 4 },
    ],
  },
  "audio-002.webm": {
    text: "Found the recipe.",
    duration: 3,
    words: [
      { word: "Found", start: 0, end: 1 },
      { word: "the", start: 1, end: 2 },
      { word: "recipe.", start: 2, end: 3 },
    ],
  },
  "audio-001.m4a": {
    text: "Native audio survived.",
    duration: 2,
    words: [
      { word: "Native", start: 0, end: 0.5 },
      { word: "audio", start: 0.5, end: 1 },
      { word: "survived.", start: 1, end: 2 },
    ],
  },
};

// Stage a sealed session: two audio segments (14:00:00, 14:00:30) + one photo
// (14:00:15). Media bytes are placeholders — the fake service keys on filenames.
async function stageSealedSession(boxRoot: string, options?: { photo?: Buffer; photoSource?: "camera-user" | "gallery" }) {
  const staged = await createStagingSession({ boxRoot, targetSessionId: null, createdBy: null });
  const id = staged.id;
  await addAudioChunk({ boxRoot, id, segmentId: "seg-a", segmentStartedAt: "2026-07-09T14:00:00.000Z", filename: "audio-a-001.webm", buffer: Buffer.from("A") });
  await addAudioChunk({ boxRoot, id, segmentId: "seg-b", segmentStartedAt: "2026-07-09T14:00:30.000Z", filename: "audio-b-001.webm", buffer: Buffer.from("B") });
  await addPhoto({ boxRoot, id, filename: "photo-x.jpg", capturedAt: "2026-07-09T14:00:15.000Z", source: options?.photoSource ?? "camera-user", buffer: options?.photo ?? Buffer.from("J") });
  await setStagingState({ boxRoot, id, state: "sealed" });
  return id;
}

/** Write the fake-transcription config (default: the full SCRIPT) and commit it. */
async function configureBox(box: TmpBox, options?: { extraIgnore?: string; script?: Record<string, unknown> }) {
  await box.write(".gitignore", GITIGNORE + (options?.extraIgnore ?? ""));
  await box.write("_config/transcription.json", JSON.stringify({ service: "fake" }));
  await box.write("_config/fake-transcription.json", JSON.stringify(options?.script ?? SCRIPT, null, 2));
  box.commitAll("configure fake transcription");
}

/** A real chat registry over the fake backend plus an event bus; `close()` releases both. */
function chatFor(box: TmpBox) {
  const registry = new ChatSessionRegistry(box.root, {
    backend: createFakeChatBackend(),
    buildSessionOptions: () => ({ systemPrompt: plainTestPrompt }),
  });
  const eventBus = createEventBus(box.root);
  return { registry, eventBus, close: () => { registry.shutdown(); eventBus.close(); } };
}

/** Where a capture session's cards land (the session starts at `startedAt`). */
function cardPaths(id: string, startedAt?: string) {
  const basename = sessionBasenameFor({ actualStartedAt: startedAt ?? "2026-07-09T14:00:00.000Z", id });
  return {
    basename,
    attach: `_content/tmp-capture/${basename}.attach`,
    docRel: `_content/tmp-capture/${basename}.capture-session.card`,
  };
}

/** Prepare sealed session `id` through a real chat registry; returns the chat, event bus and card paths. */
async function prepareOn(box: TmpBox, { id, startedAt }: { id: string; startedAt?: string }) {
  const chat = chatFor(box);
  await prepareCaptureSession({ boxRoot: box.root, id, eventBus: chat.eventBus, registry: chat.registry });
  await tick();
  return { ...chat, ...cardPaths(id, startedAt) };
}

// A capture staged with no target chat (the `/capture` deep link) falls back to the
// most-active chat, and the prepare log says so on every run:
const noTargetWarning = (box: TmpBox) =>
  `[capture] Capture has no target session; falling back to the most-active session for box=${box.root}`;

const gitSubjects = (boxRoot: string) => execFileSync("git", ["log", "--format=%s"], { cwd: boxRoot }).toString().trim().split("\n");
const captureCommits = (boxRoot: string) => gitSubjects(boxRoot).filter((l) => l.startsWith("Capture:")).length;

// ## Full prepare: cards, timing sidecars, exact timeline, commit, wrapper
void test("Full prepare: cards, timing sidecars, exact timeline, commit, wrapper", async (t) => {
  t.teardown(async () => {
    try {
      close();
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await configureBox(box);
  const id = await stageSealedSession(box.root);
  const warnings = consoleLines(t, "warn");
  const { eventBus, attach, docRel, close } = await prepareOn(box, { id });
  t.check(warnings(), [noTargetWarning(box)]);

  // One capture card, with its audio cards transcribed — and with nothing left
  // untranscribed, the card carries no `transcription-failed` flag. A capture that
  // succeeds sends no notification. Each clip has a `.timing.json` sidecar with
  // its words:

  const doc = await box.read(docRel);
  t.check(
    ({
      hasSessionId: doc.includes(`session-id: ${id}`),
      transcriptionFailedFlag: doc.includes("transcription-failed"),
      audioTranscribed: (await box.read(`${attach}/audio-001.audio.card`)).includes("transcript:"),
      notifications: (await readRecent(box.root, { days: 36500 })).length,
      timingWords: JSON.parse(await box.read(`${attach}/audio-001.attach/audio-001.timing.json`)).words.length,
    }),
    {
    hasSessionId: true,
    transcriptionFailedFlag: false,
    audioTranscribed: true,
    notifications: 0,
    timingWords: 4,
  },
  );

  // The assembled body interleaves speech, the photo (a markdown link to its
  // image card), and the silence gap (a plain text line) in absolute-time order (silence is measured from the last word before the gap):

  await t.checkText(splitCardContent(await box.read(docRel)).body.trim(), `Walked through the kitchen.
«blankline»
[photo-001](attach/photo-001.image.card)
«blankline»
— 26s silence —
«blankline»
Found the recipe.`);

  // The document is committed with the capture message + trailer, and delivery
  // flipped the card `new` → `delivered` in a second (card-only) commit:

  const subjects = gitSubjects(box.root);
  t.check(
    ({
      captureCommits: subjects.filter((s) => s.startsWith("Capture: ")).length,
      deliveredCommits: subjects.filter((s) => s.startsWith("Capture delivered: ")).length,
      trailer: execFileSync("git", ["log", "--format=%(trailers:key=Created-By,valueonly)"], { cwd: box.root }).toString().includes("capture"),
      delivered: (await box.read(docRel)).includes("delivered: true"),
    }),
    {
    captureCommits: 1,
    deliveredCommits: 1,
    trailer: true,
    delivered: true,
  },
  );

  // Delivery injected the `<capture>` wrapper as a chat-user-message, and a
  // `capture-status` delivered event fired with the doc path. The staging
  // session's media was cleaned up once delivered:

  const events = eventBus.readSince(0);
  const expectedWrapper = buildCaptureWrapper({ docPath: docRel, imageCount: 1, audioSeconds: 7, summary: "Walked through the kitchen." });
  t.check(
    ({
      wrapperMatches: userMessages(events)[0]?.message === expectedWrapper,
      deliveredDocPath: captureStatuses(events).find((s) => s.status === "delivered")?.docPath,
      staging: await readStagingSession({ boxRoot: box.root, id }),
    }),
    {
    wrapperMatches: true,
    deliveredDocPath: str`_content/tmp-capture/capture-20260709T1400-${any(String)}.capture-session.card`,
    staging: null,
  },
  );
});

// ## A clip with no word timing still prepares
//
// A transcription service leaves `words` out for a clip with no speech in it (a
// one-second clip cut off by a phone call did this), and some services never
// return word timing. The first kind adds nothing to the timeline; the second
// keeps its text as one run. The summary comes from the first clip with text.
void test("A clip with no word timing still prepares", async (t) => {
  t.teardown(async () => {
    try {
      close();
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await configureBox(box, {
    script: {
      "audio-001.webm": { text: "", duration: 1, wordTiming: false },
      "audio-002.webm": { text: "Found the recipe.", duration: 3, wordTiming: false },
    },
  });
  const id = await stageSealedSession(box.root);
  const warnings = consoleLines(t, "warn");
  const { eventBus, attach, docRel, close } = await prepareOn(box, { id });
  t.check(warnings(), [noTargetWarning(box)]);

  await t.checkText(splitCardContent(await box.read(docRel)).body.trim(), `[photo-001](attach/photo-001.image.card)
«blankline»
Found the recipe.`);

  const doc = await box.read(docRel);
  const expectedWrapper = buildCaptureWrapper({ docPath: docRel, imageCount: 1, audioSeconds: 4, summary: "Found the recipe." });
  t.check(
    ({
      timingKeys: Object.keys(JSON.parse(await box.read(`${attach}/audio-001.attach/audio-001.timing.json`))),
      transcriptionFailedFlag: doc.includes("transcription-failed"),
      delivered: doc.includes("delivered: true"),
      wrapperMatches: userMessages(eventBus.readSince(0))[0]?.message === expectedWrapper,
    }),
    {
    timingKeys: ["duration", "language"],
    transcriptionFailedFlag: false,
    delivered: true,
    wrapperMatches: true,
  },
  );
});

// ## Native M4A stays M4A through preparation
//
// A native segment is one complete M4A file. Preparation must not concatenate it
// under a WebM extension; transcription and the audio card both see `.m4a`.
void test("A native segment is one complete M4A file.", async (t) => {
  t.teardown(async () => {
    try {
      close();
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await configureBox(box, { script: { "audio-001.m4a": SCRIPT["audio-001.m4a"] } });
  const staged = await createStagingSession({ boxRoot: box.root, targetSessionId: null, createdBy: null });
  await addAudioChunk({
    boxRoot: box.root,
    id: staged.id,
    segmentId: "native-segment",
    segmentStartedAt: "2026-07-09T15:00:00.000Z",
    filename: "ios-audio.m4a",
    buffer: Buffer.from("COMPLETE-M4A"),
    audioFormat: "m4a-aac",
  });
  await setStagingState({ boxRoot: box.root, id: staged.id, state: "sealed" });
  const warnings = consoleLines(t, "warn");
  const { attach, close } = await prepareOn(box, { id: staged.id, startedAt: "2026-07-09T15:00:00.000Z" });
  t.check(warnings(), [noTargetWarning(box)]);
  t.check(
    ({
      media: await box.read(`${attach}/audio-001.attach/audio-001.m4a`),
      cardNamesM4A: (await box.read(`${attach}/audio-001.audio.card`)).includes("ref: attach/audio-001.m4a"),
    }),
    {
    media: "COMPLETE-M4A",
    cardNamesM4A: true,
  },
  );
});

// ## Partial transcription: the failed clip is flagged and visibly marked (F4)
//
// When only some clips transcribe, the capture is delivered anyway with
// `transcription-failed`, the summary comes from a clip that DID transcribe, and
// the untranscribed clip gets a visible marker in the timeline instead of being
// silently dropped.
//
// The card itself records the failure in frontmatter, so an agent annotating it
// later — possibly with no `<capture>` message in view — sees why an audio card
// has no transcript. The failed clip's own card says why, in `transcription-error:`;
// the clip that transcribed carries a transcript and no error.
void test("When only some clips transcribe, the capture is delivered anyway with transcr...", async (t) => {
  t.teardown(async () => {
    try {
      close();
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  // Script only the first segment's clip; the second clip fails to transcribe.
  await configureBox(box, { script: { "audio-001.webm": SCRIPT["audio-001.webm"] } });
  const id = await stageSealedSession(box.root);
  const warnings = consoleLines(t, "warn");
  const { eventBus, attach, docRel, close } = await prepareOn(box, { id });
  // The log names the clip that failed and why, so a boxholder can fix the script:
  t.check(warnings(), [
    noTargetWarning(box),
    `[capture] 1 clip(s) failed to transcribe for ${cardPaths(id).basename}: audio-002.audio.card: Fake transcription script at _config/fake-transcription.json has no entry for "audio-002.webm" or "*"`,
  ]);

  const doc = await box.read(docRel);
  const clipCards = (await readdir(box.path(attach))).filter((f) => f.endsWith(".audio.card")).toSorted();
  const clips = await Promise.all(clipCards.map(async (f) => parseYaml(splitCardContent(await box.read(`${attach}/${f}`)).frontmatterText)));
  t.check(
    ({
      bodyMarksFailedClip: splitCardContent(doc).body.includes("[audio clip 2 not transcribed]"),
      frontmatterFlag: doc.includes("transcription-failed: true"),
      clips: clips.map((c) => `${c.transcript === undefined ? "none" : "transcript"}/${c["transcription-error"] === undefined ? "ok" : "error"}`),
    }),
    {
    bodyMarksFailedClip: true,
    frontmatterFlag: true,
    clips: [
      "transcript/ok",
      "none/error",
    ],
  },
  );

  // The delivered wrapper carries `transcription-failed`, with the summary taken
  // from the clip that succeeded (not the failed clip 0-or-2):

  const captureMsg = userMessages(eventBus.readSince(0))[0]?.message ?? "";
  t.check(
    ({
      failedCount: captureMsg.includes("transcription-failed=\"1\""),
      summaryFromGoodClip: captureMsg.includes("Walked through the kitchen."),
    }),
    {
    failedCount: true,
    summaryFromGoodClip: true,
  },
  );
});

// ## Idempotent resume: a failed delivery retries without duplicating work
//
// A delivery failure leaves the committed document in place and the session in
// `failed:deliver`; re-running preparation skips straight to delivery and does not
// re-write, re-transcribe, or re-commit.
void test("A delivery failure leaves the committed document in place and the session in...", async (t) => {
  t.teardown(async () => {
    try {
      close();
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await configureBox(box);
  const id = await stageSealedSession(box.root);
  const { registry, eventBus, close } = chatFor(box);

  // The first send() fails, then succeeds — simulating a transient delivery
  // error followed by a retry (the resume path).
  let failNext = true;
  function failFirstSend(session: ChatSession) {
    session.send = async () => { if (failNext) { failNext = false; return false; } return true; };
  }

  const warnings = consoleLines(t, "warn");
  const errors = consoleLines(t, "error");
  await prepareCaptureSession({ boxRoot: box.root, id, eventBus, registry, wireSession: failFirstSend });
  t.check((await readStagingSession({ boxRoot: box.root, id }))?.state, "failed:deliver");
  // The log says the capture was saved but not delivered:
  t.check(errors(), [`[capture] Delivery failed for ${cardPaths(id).basename}: CaptureDeliveryError: Capture delivery send failed`]);

  // The document is committed exactly once, and the body is assembled. Re-running
  // preparation delivers (send succeeds now) with no duplicate cards or commits,
  // and the body is unchanged:

  const { docRel } = cardPaths(id);
  const bodyAfterFirst = splitCardContent(await box.read(docRel)).body.trim();
  const first = { bodyStarts: bodyAfterFirst.startsWith("Walked through the kitchen."), captureCommits: captureCommits(box.root) };

  await prepareCaptureSession({ boxRoot: box.root, id, eventBus, registry, wireSession: failFirstSend });
  t.check(
    ({
      first,
      staging: await readStagingSession({ boxRoot: box.root, id }),
      bodyUnchanged: splitCardContent(await box.read(docRel)).body.trim() === bodyAfterFirst,
      captureCommits: captureCommits(box.root),
    }),
    {
    first: {
      bodyStarts: true,
      captureCommits: 1,
    },
    staging: null,
    bodyUnchanged: true,
    captureCommits: 1,
  },
  );
  // Each of the two runs logs the missing target:
  t.check(warnings(), [noTargetWarning(box), noTargetWarning(box)]);
});

// ## Two concurrent preparations commit independently (pathspec-scoped)
//
// Two staged sessions prepared via `Promise.all` must each produce their own
// commit touching only their own files — the pathspec-scoped, serialized commit
// never sweeps the other worker's staged files under the wrong message.
void test("Two staged sessions prepared via Promise.all must each produce their own comm...", async (t) => {
  t.teardown(async () => {
    try {
      close();
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await configureBox(box);
  const idA = await stageSealedSession(box.root);
  const idB = await stageSealedSession(box.root);

  const { registry, eventBus, close } = chatFor(box);

  const warnings = consoleLines(t, "warn");
  await Promise.all([
    prepareCaptureSession({ boxRoot: box.root, id: idA, eventBus, registry }),
    prepareCaptureSession({ boxRoot: box.root, id: idB, eventBus, registry }),
  ]);
  await tick();
  t.check(warnings(), [noTargetWarning(box), noTargetWarning(box)]);

  const baseA = cardPaths(idA).basename;
  const baseB = cardPaths(idB).basename;

  // Each capture committed exactly once and each commit touches only its own files —
  // no cross-contamination (the F1 fix). The report helper does the arrow-heavy
  // inspection out of the example block and returns a single verdict. Both
  // delivered — their staging media was cleaned up:

  t.check(
    ({
      deliveredCommits: gitSubjects(box.root).filter((s) => s.startsWith("Capture delivered: ")).length,
      isolatedCommits: commitReport(box.root, { baseA, baseB }),
      staging: [await readStagingSession({ boxRoot: box.root, id: idA }), await readStagingSession({ boxRoot: box.root, id: idB })],
    }),
    {
    deliveredCommits: 2,
    isolatedCommits: true,
    staging: [
      null,
      null,
    ],
  },
  );
});

// ## Double-delivery resume: the at-most-once probe suppresses a re-send
//
// A crash after `send()` resolved (the message reached the transcript) but before
// the `delivered` marker was written leaves the session in `delivering`. On resume,
// the at-most-once probe finds the message already in the target chat's transcript
// (matched by the unique `doc="…"`) and finishes the bookkeeping without a second
// send — so exactly one `<capture>` message lands.
void test("A crash after send() resolved (the message reached the transcript) but before...", async (t) => {
  t.teardown(async () => {
    try {
      close();
      await rm(dirname(logPath), { recursive: true, force: true });
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await configureBox(box);
  const id = await stageSealedSession(box.root);

  // The capture targets a known chat; seed its history + an (initially empty)
  // transcript JSONL that the mock send writes into.
  await setStagingState({ boxRoot: box.root, id, state: "sealed" });
  await appendHistory(box.root, { sessionId: "s-known" });
  const logPath = await resolveSessionLogPath(box.root, "s-known");
  await mkdir(dirname(logPath), { recursive: true });
  await writeFile(logPath, "");

  // Rewire the staged session's target to the known chat.
  const staged = await readStagingSession({ boxRoot: box.root, id });
  assert.ok(staged);
  staged.targetSessionId = "s-known";
  await writeFile(`${box.root}/_tmp/capture-staging/${id}/session.json`, JSON.stringify(staged, null, 2));

  const { registry, eventBus, close } = chatFor(box);
  let sendCount = 0;
  let crashOnSend = true;
  // Replace the session's send with one that writes the transcript line itself.
  function scriptedSend(session: ChatSession) {
    session.send = async (input) => {
      sendCount += 1;
      const text = typeof input === "string" ? input : input.text;
      await appendFile(logPath, JSON.stringify({ type: "user", text }) + "\n");
      if (crashOnSend) throw new Error("simulated crash after send, before delivered marker");
      return true;
    };
  }

  // First run: send lands the message, then "crashes" before the delivered write.
  // The simulated crash makes this call reject; the test only needs the state it leaves behind.
  await prepareCaptureSession({ boxRoot: box.root, id, eventBus, registry, wireSession: scriptedSend }).catch(() => {});
  t.check(sendCount, 1);

  t.check((await readStagingSession({ boxRoot: box.root, id }))?.state, "delivering");

  // Resume: the probe short-circuits delivery — no second send, still one message:

  crashOnSend = false;
  await prepareCaptureSession({ boxRoot: box.root, id, eventBus, registry, wireSession: scriptedSend });
  t.check(
    ({
      sendCount,
      captureMessages: (await readFile(logPath, "utf-8")).split("\n").filter((l) => l.includes("<capture ")).length,
      staging: await readStagingSession({ boxRoot: box.root, id }),
      delivered: (await box.read(cardPaths(id).docRel)).includes("delivered: true"),
    }),
    {
    sendCount: 1,
    captureMessages: 1,
    staging: null,
    delivered: true,
  },
  );
});

// ## Validation failure deletes the written cards and dead-ends cleanly (F6)
//
// A card that fails validation must not leave orphaned uncommitted files that
// re-fire identically forever. Pre-seeding an invalid capture card (so the write
// step is skipped and validation runs on it) drives the `failed:assemble` path:
void test("A card that fails validation must not leave orphaned uncommitted files that r...", async (t) => {
  t.teardown(async () => {
    try {
      close();
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await configureBox(box);
  const id = await stageSealedSession(box.root);

  const { docRel: cardRel, attach: attachRel } = cardPaths(id);
  // Seed an invalid card (bogus `delivered`, no session-id) + an empty attach dir,
  // so prepare skips the write step and validates the pre-seeded card.
  await mkdir(`${box.root}/${attachRel}`, { recursive: true });
  await writeFile(`${box.root}/${cardRel}`, "---\ndelivered: not-a-boolean\n---\n");

  const { registry, eventBus, close } = chatFor(box);
  const warnings = consoleLines(t, "warn");
  const errors = consoleLines(t, "error");
  await prepareCaptureSession({ boxRoot: box.root, id, eventBus, registry });

  t.check((await readStagingSession({ boxRoot: box.root, id }))?.state, "failed:assemble");
  // The log names the card that failed validation and which fields were wrong. The
  // transcription outcome cannot be written onto that same invalid card, which the
  // warning also names:
  const card = `${box.root}/${cardRel}`;
  const problems = "invalid capture-session frontmatter:\n  - delivered: expected boolean, got string\n  - session-id: required (expected string)";
  t.check(errors(), [`[capture] Validation failed for box=${box.root} session=${id} (${cardPaths(id).basename}, 1 error(s)): ${card}: ${problems}`]);
  t.check(warnings(), [
    noTargetWarning(box),
    `[capture] Could not record the transcription outcome on ${card}: CardIOError: ${card}: ${problems}`,
  ]);

  // With nobody present in the app, the person gets one `quiet` notice. This
  // capture never resolved a target chat, so the notice opens a new one. The
  // invalid files this run wrote are deleted — no orphaned uncommitted files,
  // working tree clean, so a re-fire rebuilds from scratch:

  const [notice] = await readRecent(box.root, { days: 36500 });
  assert.ok(notice);
  t.check(
    ({
      notice: `${notice.intent.loudness} | ${notice.intent.target} | ${notice.intent.source} | ${notice.intent.body}`,
      cardExists: await pathExists(`${box.root}/${cardRel}`),
      attachExists: await pathExists(`${box.root}/${attachRel}`),
      dirtyFiles: execFileSync("git", ["status", "--short"], { cwd: box.root }).toString().trim().length,
    }),
    {
    notice: "quiet | chat:new | capture | The capture could not be saved: the cards it wrote did not validate.",
    cardExists: false,
    attachExists: false,
    dirtyFiles: 0,
  },
  );
});

// ## Fully-gitignored attach scope still commits the card and delivers
//
// Post-annex boxes gitignore the whole capture staging attach scope
// (`**/tmp-capture/**/*.attach/**` — staging media joins the annex only when an
// agent files it, see `plan:asset-annex`). `git add` then stages nothing
// from the attach directory, and a commit pathspec naming it would fail with
// "pathspec did not match any file(s) known to git" — the 2026-08-03 production
// incident: every capture wedged in `preparing` and the client retried forever.
// Preparation must commit only what actually staged (the session card) and still
// deliver.
void test("Post-annex boxes gitignore the whole capture staging attach scope (/tmp-captu...", async (t) => {
  t.teardown(async () => {
    try {
      close();
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await configureBox(box, { extraIgnore: "**/tmp-capture/**/*.attach/**\n" });
  const id = await stageSealedSession(box.root);
  const warnings = consoleLines(t, "warn");
  const { basename, attach, docRel, close } = await prepareOn(box, { id });
  t.check(warnings(), [noTargetWarning(box)]);

  // The capture delivered (staging cleaned up) and the card was committed —
  // flipped to `delivered` — while the attach files exist on disk untracked:

  t.check(
    ({
      staging: await readStagingSession({ boxRoot: box.root, id }),
      delivered: (await box.read(docRel)).includes("delivered: true"),
      attachOnDisk: await pathExists(`${box.root}/${attach}/audio-001.audio.card`),
      committed: gitSubjects(box.root).some((s) => s.includes(`Capture: ${basename}`)),
      trackedAttachFiles: execFileSync("git", ["ls-files", "--", attach], { cwd: box.root }).toString().trim(),
    }),
    {
    staging: null,
    delivered: true,
    attachOnDisk: true,
    committed: true,
    trackedAttachFiles: "",
  },
  );
});

// ## A gallery HEIC is stored as WebP
//
// A desktop browser uploads a gallery pick as its original bytes, and the page
// names every non-PNG `photo-x.jpg`. The writer names the photo by its bytes:
// a HEIC is converted, and the image card points at the WebP
// (issues/closed/bugs/2026-11-16-capture-gallery-stores-heic-as-jpg.md).
void test("A gallery HEIC named .jpg is stored as WebP and the image card points at it", async (t) => {
  t.teardown(async () => {
    try {
      close();
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await configureBox(box, { extraIgnore: "**/*.attach/**/*.webp\n" });
  const heic = await readFile(new URL("../../fixtures/heif/red-blue-exif.heic", import.meta.url));
  const id = await stageSealedSession(box.root, { photo: heic, photoSource: "gallery" });
  consoleLines(t, "warn");
  const { attach, close } = await prepareOn(box, { id });
  const files = await readdir(join(box.root, attach, "photo-001.attach"));
  const card = await box.read(`${attach}/photo-001.image.card`);
  const stored = await readFile(join(box.root, attach, "photo-001.attach", "photo-001.webp"));
  t.check(
    { files, ref: card.includes("ref: attach/photo-001.webp"), container: stored.toString("latin1", 8, 12) },
    { files: ["photo-001.webp"], ref: true, container: "WEBP" },
  );
});
