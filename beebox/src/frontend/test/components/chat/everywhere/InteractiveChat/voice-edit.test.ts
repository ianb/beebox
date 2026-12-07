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
  };
  const recording = opts.recording === false ? null : {
    recordingId: "rec-1",
    seal: (sealOpts: unknown) => { seals.push(sealOpts); },
    discard: () => { seals.push("discard"); },
  };
  await runDictationEdit({
    text: opts.text, recording, inputStore: store, clearDraft: () => { cleared += 1; },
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
void test("after the chat that stopped is gone, the HQ text is not written", async (t) => {
  const result = await stop({ input: "", text: "", outcome: hq(DIARIZED), stillHere: false });
  t.check({ input: result.input, toasts: result.toasts }, { input: "", toasts: [] });
});

// The spoken stop is in the recording, so the HQ text holds it too.
void test("a spoken 'microphone off' at the end of the HQ text is dropped, and alone leaves nothing", async (t) => {
  const ended = await stop({ input: "", text: "book the room", outcome: hq("Book the room. Microphone off.") });
  const alone = await stop({ input: "", text: "", outcome: hq("Microphone off.") });
  t.check({ ended: ended.input, alone: [alone.input, alone.toasts] }, { ended: "Book the room.", alone: ["", []] });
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
