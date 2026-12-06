// When on-device live text gives up, the mic closes the way the idle close
// closes it: the recording stops and is kept, the words heard so far stay,
// the mic-off cue plays, a notice says why, and the chat ends the voice turn
// (issues/closed/bugs/2026-12-01-on-device-live-text-stall-guard-fails-badly.md).
// Before, the segment went on recording with no live text and no spoken
// commands.
//
// The transcriber here hosts a real BrowserSpeechLink and forwards it the way
// the real actor does (transcription-actor.ts, `onBrowserSpeechGaveUp`); the
// real actor needs a microphone.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { createActor, fromCallback } from "xstate";
import { consoleLines } from "../../../../../test/helpers/console-lines.js";
import { realtimeTranscriptionMachine, transcriptionStateOf } from "../../../src/machines/realtimeTranscriptionMachine.js";
import { BrowserSpeechLink, MAX_STALL_RESTARTS } from "../../../src/machines/realtime-transcription-live/transcription-browser-speech.js";
import { LIVE_TEXT_GAVE_UP_NOTICE, type TranscriptionActorCommand, type TranscriptionActorInput, type TranscriptionEvent } from "../../../src/machines/transcription-events.js";
import type { SpeechRecognitionLike } from "../../../src/lib/audio/live-engine.js";

function segment() {
  const log: string[] = [];
  const cues: string[] = [];
  const emitted: string[] = [];
  const recognizers: FakeRecognizer[] = [];
  class FakeRecognizer implements SpeechRecognitionLike {
    lang = "";
    continuous = false;
    interimResults = false;
    processLocally = false;
    onresult: SpeechRecognitionLike["onresult"] = null;
    onerror: SpeechRecognitionLike["onerror"] = null;
    onend: SpeechRecognitionLike["onend"] = null;
    constructor() {
      recognizers.push(this);
    }
    start() {}
    stop() {}
    abort() {}
    say(text: string) {
      this.onresult?.({ results: [Object.assign([{ transcript: text }], { isFinal: true })] });
    }
  }
  const mic = { level: 0.3 };
  const ticks: (() => void)[] = [];
  const recording = {
    recordingId: "rec-1",
    seal: () => log.push("seal"),
    discard: () => log.push("discard"),
  };
  const transcriber = fromCallback<TranscriptionActorCommand, TranscriptionActorInput, TranscriptionEvent>(({ sendBack, receive }) => {
    let link: BrowserSpeechLink | null = new BrowserSpeechLink({
      ctor: FakeRecognizer,
      lang: "en-US",
      listen: () => {},
      now: () => 0,
      level: () => mic.level,
      repeat: (tick) => {
        ticks.push(tick);
        return () => ticks.splice(0);
      },
      callbacks: { onTextUpdate: ({ finalText, interimText }) => sendBack({ type: "TEXT_UPDATE", finalText, interimText, finalWords: null }) },
      onGaveUp: () => {
        link = null;
        sendBack({ type: "LIVE_TEXT_GAVE_UP", message: LIVE_TEXT_GAVE_UP_NOTICE });
      },
    });
    sendBack({ type: "MIC_LIVE" });
    link.start();
    sendBack({ type: "WS_CONNECTED" });
    receive((event) => {
      log.push(event.type);
      if (event.type === "STOP") {
        link?.finish();
        log.push("mic closed");
        sendBack({ type: "TRANSCRIPTION_DONE", recording });
      }
    });
    return () => {
      link?.detach();
      log.push("actor stopped");
    };
  });
  const actor = createActor(
    realtimeTranscriptionMachine.provide({
      actors: { transcriptionActor: transcriber },
      actions: { playMicOffSound: () => cues.push("MicOffSound") },
    }),
  );
  actor.on("micAutoClosed", (event) => emitted.push(event.type));
  actor.start();
  actor.send({ type: "START", targetSessionId: "chat-1" });
  /** Speech for `ms`: words at 0.9, a quiet tick between them. */
  const talk = (ms: number) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 200) {
      mic.level = elapsed % 1000 === 800 ? 0.3 : 0.9;
      // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: a tick may give up, and the cleanup's splice would cut the pass short
      for (const tick of [...ticks]) tick();
    }
  };
  return { actor, log, cues, emitted, recognizers, recording, talk };
}

void test("a recognizer that never answers speech closes the mic, keeping the words and the recording", (t) => {
  const s = segment();
  t.teardown(() => s.actor.stop());
  const warnings = consoleLines(t, "warn");
  s.talk(200);
  s.recognizers[0]?.say("pick up the dry cleaning");
  t.check(transcriptionStateOf(s.actor.getSnapshot()), "recording");

  s.talk(60_000);

  t.check(transcriptionStateOf(s.actor.getSnapshot()), "idle");
  t.check(s.log, ["STOP", "mic closed", "actor stopped"]);
  t.check(s.cues, ["MicOffSound"]);
  t.check(s.emitted, ["micAutoClosed"]);
  const { finalTranscript, error, errorLevel, recording } = s.actor.getSnapshot().context;
  t.check({ finalTranscript, error, errorLevel, recording }, {
    finalTranscript: "pick up the dry cleaning",
    error: "Mic closed — on-device live text stopped working",
    errorLevel: "warning",
    recording: s.recording,
  });
  t.check(warnings(), Array.from({ length: MAX_STALL_RESTARTS }, (_, i) =>
    `[realtime-transcription] browser speech returned nothing for 4000 ms of speech; restarting (${String(i + 1)}/${String(MAX_STALL_RESTARTS)})`));
  t.end();
});

void test("a fatal recognizer error closes the mic the same way", (t) => {
  const s = segment();
  t.teardown(() => s.actor.stop());
  s.recognizers[0]?.onerror?.({ error: "audio-capture", message: "" });
  t.check(transcriptionStateOf(s.actor.getSnapshot()), "idle");
  t.check(s.log, ["STOP", "mic closed", "actor stopped"]);
  t.check(s.emitted, ["micAutoClosed"]);
  t.end();
});
