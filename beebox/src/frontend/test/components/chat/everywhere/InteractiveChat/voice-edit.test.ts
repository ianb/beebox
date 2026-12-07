/**
 * A dictation stopped to edit (voice-edit.ts): the live text goes into the
 * composer, the recording is sealed with an HQ request, and the HQ text
 * replaces the live text only while the person has not changed it. With no
 * live text (live text paused, as with diarized HQ), the HQ text is the only
 * copy of the words and always lands, in the same conversation.
 */
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { runDictationEdit, type DictationEditDeps } from "../../../../../src/components/chat/everywhere/InteractiveChat/voice-edit.js";
import type { HqWaitOutcome } from "../../../../../src/lib/audio/hq-wait.js";
import type { InputStore } from "../../../../../src/components/chat/input-store.js";
import { createVoiceSendSequencer } from "../../../../../src/lib/audio/voice-send-sequencer.js";

function inputStore(initial: string): InputStore {
  let text = initial;
  return {
    get: () => text,
    set: (next) => { text = typeof next === "function" ? next(text) : next; },
    subscribe: () => () => {},
  };
}

const DIARIZED = "Speaker A: Book the room.\nSpeaker B: For Tuesday.";

function hq(text: string): HqWaitOutcome {
  return { kind: "hq", result: { text, diarized: true, service: "mai-transcribe", pieces: 1 } };
}

/**
 * Run one stop. `during` runs while the HQ wait is pending (the person
 * typing, or switching chats); the wait then settles with `outcome`.
 */
async function stop(opts: {
  input: string;
  text: string;
  outcome: HqWaitOutcome;
  during?: (store: InputStore) => void;
  stillHere?: boolean;
  recording?: boolean;
  /** The spoken stop phrase; omitted for a key or control. */
  matchedPhrase?: string;
}) {
  const store = inputStore(opts.input);
  const seals: unknown[] = [];
  const toasts: string[] = [];
  const notices: string[] = [];
  const statuses: (string | null)[] = [];
  let cleared = 0;
  const deps: DictationEditDeps = {
    awaitHq: (request) => {
      request.onProgress({ kind: "status", hq: { state: "transcribing", piece: 1, pieces: 1, attempt: 1, pieceSeconds: 600 } });
      opts.during?.(store);
      return Promise.resolve(opts.outcome);
    },
    newId: () => "edit-1",
    pendingChunks: () => 0,
    toastError: (message) => toasts.push(message),
    recordHqFailureNotice: ({ failure }) => notices.push(failure.code),
    sequencer: createVoiceSendSequencer(),
  };
  const recording = opts.recording === false ? null : {
    recordingId: "rec-1",
    seal: (sealOpts: unknown) => { seals.push(sealOpts); },
    discard: () => { seals.push("discard"); },
  };
  await runDictationEdit({
    text: opts.text, matchedPhrase: opts.matchedPhrase ?? "", recording, inputStore: store, clearDraft: () => { cleared += 1; },
    sessionId: "s-1", stillHere: () => opts.stillHere !== false,
    onStatus: (line) => statuses.push(line),
  }, deps);
  return { input: store.get(), seals, toasts, notices, statuses, cleared };
}

void test("a stop with live text paused fills the composer with the HQ text and seals once with HQ", async (t) => {
  const result = await stop({ input: "", text: "", outcome: hq(DIARIZED) });
  t.check(result, {
    input: DIARIZED,
    seals: [{ emissionId: "edit-1", hq: { emissionId: "edit-1", sessionId: "s-1" } }],
    toasts: [], notices: [],
    statuses: ["Uploading audio…", "Transcribing…", null],
    cleared: 1,
  });
});

void test("the HQ text replaces the live text after earlier composer text, while unedited", async (t) => {
  const result = await stop({ input: "Earlier.", text: "book the rum", outcome: hq("Book the room.") });
  t.check(result.input, "Earlier. Book the room.");
});

void test("an edit made during the wait stays; with no live text the HQ words are appended to it", async (t) => {
  const edited = await stop({ input: "", text: "book the rum", outcome: hq("Book the room."), during: (s) => s.set("book the room, please") });
  const typed = await stop({ input: "", text: "", outcome: hq("Book the room."), during: (s) => s.set("Note:") });
  t.check({ edited: edited.input, typed: typed.input }, { edited: "book the room, please", typed: "Note: Book the room." });
});

// The composer store outlives a conversation switch: the HQ words must not
// land in another chat's draft.
void test("after the chat that stopped is gone, the HQ text is not written, and HQ-only words say so", async (t) => {
  const hqOnly = await stop({ input: "", text: "", outcome: hq(DIARIZED), stillHere: false });
  const withLive = await stop({ input: "", text: "book the rum", outcome: hq("Book the room."), stillHere: false });
  t.check({ hqOnly: [hqOnly.input, hqOnly.toasts], withLive: [withLive.input, withLive.toasts] }, {
    hqOnly: ["", ["A stopped recording's transcript arrived after you left that chat"]],
    withLive: ["book the rum", []],
  });
});

// The spoken stop is in the recording, so the HQ text holds it too.
void test("a spoken 'microphone off' at the end of the HQ text is dropped, and alone leaves nothing", async (t) => {
  const ended = await stop({ input: "", text: "book the room", matchedPhrase: "microphone off", outcome: hq("Book the room. Microphone off.") });
  const alone = await stop({ input: "", text: "", matchedPhrase: "microphone off", outcome: hq("Microphone off.") });
  t.check({ ended: ended.input, alone: [alone.input, alone.toasts] }, { ended: "Book the room.", alone: ["", []] });
});

// Only the phrase at the very end is the command that ended the segment.
void test("a spoken stop removes only the trailing phrase, and keeps HQ text that does not end with it", async (t) => {
  const earlier = await stop({ input: "", text: "", matchedPhrase: "Microphone off.", outcome: hq("Say microphone off to stop. Microphone, off.") });
  const reworded = await stop({ input: "", text: "", matchedPhrase: "Microphone off.", outcome: hq("Book the room. Stop the mic.") });
  const notAStop = await stop({ input: "", text: "", matchedPhrase: "Microphone off.", outcome: hq("Book the room. Thanks.") });
  const diarized = await stop({ input: "", text: "", matchedPhrase: "Microphone off.", outcome: hq(`${DIARIZED}\nSpeaker A: Microphone off.`) });
  t.check({ earlier: earlier.input, reworded: reworded.input, notAStop: notAStop.input, diarized: diarized.input }, {
    earlier: "Say microphone off to stop.",
    reworded: "Book the room.",
    notAStop: "Book the room. Thanks.",
    diarized: `${DIARIZED}\nSpeaker A:`,
  });
});

// After Esc or the stop button the same words are dictation, not a command.
void test("after a key or control stop, words like 'turn off the microphone' stay", async (t) => {
  const result = await stop({ input: "", text: "", outcome: hq("Please turn off the microphone before rebooting.") });
  t.check(result.input, "Please turn off the microphone before rebooting.");
});

void test("with no HQ text: live text stays; no live text toasts, and a permanent failure records its notice", async (t) => {
  const failure = { kind: "permanent" as const, code: "no-key", message: "No HQ key" };
  const live = await stop({ input: "", text: "book the rum", outcome: { kind: "fallback", reason: "budget", service: null } });
  const blankHq = await stop({ input: "", text: "", outcome: hq("  ") });
  const failed = await stop({ input: "", text: "", outcome: { kind: "fallback", reason: failure, service: "mai-transcribe" } });
  const toast = "The stopped recording could not be transcribed";
  t.check({
    live: [live.input, live.toasts, live.notices],
    blankHq: [blankHq.input, blankHq.toasts, blankHq.notices],
    failed: [failed.input, failed.toasts, failed.notices],
  }, {
    live: ["book the rum", [], []],
    blankHq: ["", [toast], []],
    failed: ["", [toast], ["no-key"]],
  });
});

void test("a stop before the mic went live puts the text in without an HQ wait", async (t) => {
  const result = await stop({ input: "Earlier.", text: "", outcome: hq(DIARIZED), recording: false });
  t.check({ input: result.input, seals: result.seals, statuses: result.statuses }, { input: "Earlier.", seals: [], statuses: [] });
});

// Two stops with live text paused: the second's HQ pass finishing first must
// not put its words ahead of the first's.
void test("HQ-only words from two stops land in the order spoken", async (t) => {
  const store = inputStore("");
  const sequencer = createVoiceSendSequencer();
  const resolvers: Array<(outcome: HqWaitOutcome) => void> = [];
  let ids = 0;
  const deps: DictationEditDeps = {
    awaitHq: () => new Promise((resolve) => { resolvers.push(resolve); }),
    newId: () => `edit-${String(++ids)}`, pendingChunks: () => 0,
    toastError: () => {}, recordHqFailureNotice: () => {}, sequencer,
  };
  const run = (recordingId: string) => runDictationEdit({
    text: "", matchedPhrase: "", recording: { recordingId, seal: () => {}, discard: () => {} }, inputStore: store,
    clearDraft: () => {}, sessionId: "s-1", stillHere: () => true, onStatus: () => {},
  }, deps);
  const first = run("rec-1");
  const second = run("rec-2");
  const [resolveFirst, resolveSecond] = resolvers;
  if (resolveFirst === undefined || resolveSecond === undefined) throw new Error("both waits should be running");
  resolveSecond(hq("Second."));
  // One event-loop turn: the second stop has its HQ text and would write now if unordered.
  await new Promise((resolve) => { setImmediate(resolve); });
  t.check(store.get(), "");
  resolveFirst(hq("First."));
  await Promise.all([first, second]);
  t.check(store.get(), "First. Second.");
});
