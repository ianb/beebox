// # Speech playback progress
//
// The speech playback machine exposes what each visible speech segment is doing.
// Queued audio starts in `waiting`, changes to `playing` only when the media
// element actually begins playback, and disappears from the progress map after a
// successful finish. A failed segment stays `failed` while the queue advances so
// the UI does not make a rapid series of playback failures look successful.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { createActor } from "xstate";
import { speechPlaybackMachine, type SpeechClient } from "../../src/machines/speechPlaybackMachine.js";
import type { SpeechSegment } from "../../src/lib/audio/speech-parsing/parse.js";

Object.defineProperty(globalThis, "navigator", {
  value: { userAgent: "iPhone" },
  configurable: true,
});

function segment(text: string): SpeechSegment {
  return { text, displayText: text, hasTextBefore: false };
}

async function waitUntilIdle(actor: { getSnapshot(): { matches(state: "idle"): boolean } }) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (actor.getSnapshot().matches("idle")) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("speech playback did not return to idle");
}

// ## A media failure remains visible
//
// The middle segment rejects from the real machine's `ttsClient.speak` boundary.
// Playback continues through the third segment, but index 1 remains failed after
// the queue finishes, with the error's message kept as the reason the chunk
// shows.
void test("The middle segment rejects from the real machine's ttsClient.speak boundary.", async (t) => {
  const ttsClient: SpeechClient = {
    async speak(text, options) {
      options?.onPlaybackStarted?.();
      if (text === "broken") throw new Error("media playback rejected");
    },
    prefetch() {
      throw new Error("prefetch is disabled for the iPhone test user agent");
    },
    stop() {},
  };
  const playbackErrors: unknown[][] = [];
  const originalConsoleError = console.error;
  console.error = (...args) => playbackErrors.push(args);
  const actor = createActor(speechPlaybackMachine, { input: {} });
  actor.start();
  actor.send({
    type: "PLAY",
    messageId: "message-1",
    segments: [segment("first"), segment("broken"), segment("third")],
    baseIndex: 0,
    ttsClient,
    requested: false,
  });
  await waitUntilIdle(actor);
  console.error = originalConsoleError;
  t.check(actor.getSnapshot().context.segmentStates, {
    "1": "failed",
  });

  t.check(actor.getSnapshot().context.segmentFailures, {
    "1": "media playback rejected",
  });

  t.check(playbackErrors, [["[speech] segment failed, skipping:", new Error("media playback rejected")]]);
});

// ## Waiting is distinct from actual playback
//
// Generation can take time. The border must stay in `waiting` until the media
// element's playback callback fires, then change to `playing`.
void test("Generation can take time.", async (t) => {
  let playbackStarted: (() => void) | undefined;
  let finishPlayback = () => {};
  const ttsClient: SpeechClient = {
    speak(_text, options) {
      playbackStarted = options?.onPlaybackStarted;
      return new Promise<void>((resolve) => {
        finishPlayback = resolve;
      });
    },
    prefetch() {
      throw new Error("prefetch is disabled for the iPhone test user agent");
    },
    stop() {},
  };
  const actor = createActor(speechPlaybackMachine, { input: {} });
  actor.start();
  actor.send({
    type: "PLAY",
    messageId: "message-2",
    segments: [segment("slow generation")],
    baseIndex: 0,
    ttsClient,
    requested: false,
  });
  await Promise.resolve();
  t.check(actor.getSnapshot().context.segmentStates, { "0": "waiting" });

  playbackStarted?.();
  t.check(actor.getSnapshot().context.segmentStates, { "0": "playing" });

  finishPlayback();
  await waitUntilIdle(actor);
  t.check(actor.getSnapshot().context.segmentStates, {});
});

// ## Replay is marked as asked for
//
// A muted page refuses speech nobody asked for; the TTS client tells the two
// apart by the `requested` option, which a Replay sets and automatic speech
// leaves false.
void test("PLAY passes whether the person asked for the speech to each speak call", async (t) => {
  const seen: Array<{ text: string; requested: boolean | undefined }> = [];
  const ttsClient: SpeechClient = {
    async speak(text, options) { seen.push({ text, requested: options?.requested }); },
    prefetch() {
      throw new Error("prefetch is disabled for the iPhone test user agent");
    },
    stop() {},
  };
  const actor = createActor(speechPlaybackMachine, { input: {} });
  actor.start();
  actor.send({ type: "PLAY", messageId: "auto", segments: [segment("automatic")], baseIndex: 0, ttsClient, requested: false });
  await waitUntilIdle(actor);
  actor.send({ type: "PLAY", messageId: "replay", segments: [segment("replayed")], baseIndex: 0, ttsClient, requested: true });
  await waitUntilIdle(actor);
  t.check(seen, [{ text: "automatic", requested: false }, { text: "replayed", requested: true }]);
});
