// The on-device live text adapter: words become final once they hold still, a
// recognizer that ends on its own restarts without losing text, and fatal
// errors give up instead of restarting; a recognizer that goes quiet while
// the mic hears speech is replaced, while room noise and silence never count
// as speech; and the start decides which engine a segment uses.

import { test } from "tap";
import { consoleLines } from "../../../../../test/helpers/console-lines.js";
import {
  BrowserSpeechLink,
  MAX_STALL_RESTARTS,
  STABLE_WORD_MS,
  STALL_MS,
  startBrowserSpeech,
  type BrowserSpeechEnv,
} from "../../../src/machines/realtime-transcription-live/transcription-browser-speech";
import { MIN_SPEECH_LEVEL } from "../../../src/machines/realtime-transcription-live/transcription-noise-floor";
import type { BrowserSpeechAvailability, SpeechRecognitionLike, StoredLiveEngine } from "../../../src/lib/audio/live-engine";

const callbacks = { onTextUpdate: () => {} };

/** A quiet room's level, and near speech, through `MicCapture.readLevel`'s curve. */
const ROOM = 0.3;
const SPEECH = 0.9;

function fakeRecognizerClass(instances: SpeechRecognitionLike[]) {
  return class implements SpeechRecognitionLike {
    lang = "";
    continuous = false;
    interimResults = false;
    processLocally = false;
    onresult: SpeechRecognitionLike["onresult"] = null;
    onerror: SpeechRecognitionLike["onerror"] = null;
    onend: SpeechRecognitionLike["onend"] = null;
    constructor() {
      instances.push(this);
    }
    start() {}
    stop() {}
    abort() {}
  };
}

function rig(opts?: { openLevel?: number | null }) {
  const instances: FakeRecognizer[] = [];
  class FakeRecognizer implements SpeechRecognitionLike {
    lang = "";
    continuous = false;
    interimResults = false;
    processLocally = false;
    onresult: SpeechRecognitionLike["onresult"] = null;
    onerror: SpeechRecognitionLike["onerror"] = null;
    onend: SpeechRecognitionLike["onend"] = null;
    constructor() {
      instances.push(this);
    }
    start() {}
    stop() {}
    abort() {}
    say(parts: { text: string; isFinal: boolean }[]) {
      this.onresult?.({ results: parts.map((p) => Object.assign([{ transcript: p.text }], { isFinal: p.isFinal })) });
    }
  }
  const clock = { now: 0 };
  const mic: { level: number | null } = { level: opts?.openLevel === undefined ? ROOM : opts.openLevel };
  const ticks: (() => void)[] = [];
  const updates: { finalText: string; interimText: string }[] = [];
  const errors: string[] = [];
  const link = new BrowserSpeechLink({
    ctor: FakeRecognizer,
    lang: "en-US",
    listen: () => {},
    now: () => clock.now,
    level: () => mic.level,
    repeat: (tick) => {
      ticks.push(tick);
      return () => ticks.splice(0);
    },
    callbacks: { onTextUpdate: ({ finalText, interimText }) => updates.push({ finalText, interimText }) },
    onGaveUp: (reason) => errors.push(reason),
  });
  link.start();
  /** Advance `ms` in ticks of 200 ms. */
  const pass = (ms: number) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 200) {
      clock.now += 200;
      for (const tick of ticks) tick();
    }
  };
  /** Speech for `ms`: words at {@link SPEECH}, a quiet tick between them. */
  const talk = (ms: number) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 200) {
      mic.level = elapsed % 1000 === 800 ? ROOM : SPEECH;
      pass(200);
    }
    mic.level = SPEECH;
  };
  // The first reading is the floor's first sample.
  pass(200);
  return { instances, clock, mic, pass, talk, updates, errors, link };
}

void test("words that hold still become final, so a keyword after a sentence can fire", (t) => {
  const { instances, clock, updates, link } = rig();
  t.teardown(() => link.detach());
  instances[0]?.say([{ text: "add milk", isFinal: false }]);
  clock.now += STABLE_WORD_MS;
  instances[0]?.say([{ text: "add milk send message", isFinal: false }]);
  t.check(updates.at(-1), { finalText: "add milk", interimText: "send message" });
  clock.now += STABLE_WORD_MS;
  instances[0]?.say([{ text: "add milk send message", isFinal: false }]);
  t.check(updates.at(-1), { finalText: "add milk send message", interimText: "" });
  t.end();
});

void test("a changed word restarts its clock; a re-cased word does not", (t) => {
  const { instances, clock, updates, link } = rig();
  t.teardown(() => link.detach());
  instances[0]?.say([{ text: "think through", isFinal: false }]);
  clock.now += STABLE_WORD_MS - 1;
  instances[0]?.say([{ text: "Think threw", isFinal: false }]);
  clock.now += 1;
  instances[0]?.say([{ text: "Think threw", isFinal: false }]);
  t.check(updates.at(-1), { finalText: "Think", interimText: "threw" });
  t.end();
});

void test("a recognizer that ends by itself restarts and keeps its text, final and interim", (t) => {
  const { instances, updates, link } = rig();
  t.teardown(() => link.detach());
  instances[0]?.say([{ text: "first part", isFinal: true }, { text: "second", isFinal: false }]);
  instances[0]?.onend?.();
  t.check(instances.map((r) => r.lang), ["en-US", "en-US"]);
  instances[1]?.say([{ text: "third", isFinal: true }]);
  t.check(updates.at(-1), { finalText: "first part second third", interimText: "" });
  t.end();
});

void test("a fatal error gives up once; other errors just restart", (t) => {
  const { instances, clock, errors, link } = rig();
  t.teardown(() => link.detach());
  const warnings = consoleLines(t, "warn");
  instances[0]?.onerror?.({ error: "no-speech", message: "" });
  // A non-fatal error is logged and the engine restarts:
  t.check(warnings(), ["[realtime-transcription] browser speech error, restarting: no-speech"]);
  clock.now += 5000;
  instances[0]?.onend?.();
  t.check(instances.map((r) => r.lang), ["en-US", "en-US"]);
  t.check(errors, []);
  instances[1]?.onerror?.({ error: "not-allowed", message: "" });
  instances[1]?.onend?.();
  t.check(instances.map((r) => r.lang), ["en-US", "en-US"]);
  t.check(errors, ["Browser speech failed: not-allowed"]);
  t.end();
});

void test("a fatal error settles the tail once, so a later finish adds nothing", (t) => {
  const { instances, updates, link } = rig();
  instances[0]?.say([{ text: "hello world", isFinal: false }]);
  instances[0]?.onerror?.({ error: "audio-capture", message: "" });
  t.check(updates.at(-1), { finalText: "hello world", interimText: "" });
  const before = updates.length;
  link.finish();
  t.check(updates.slice(before), []);
  t.end();
});

void test("a recognizer that ends at once over and over gives up", (t) => {
  const { instances, errors, link } = rig();
  t.teardown(() => link.detach());
  for (let i = 0; i < 6; i++) instances.at(-1)?.onend?.();
  t.check(instances.map((r) => r.lang), ["en-US", "en-US", "en-US", "en-US", "en-US", "en-US"]);
  t.check(errors, ["The browser's speech recognizer keeps stopping"]);
  t.end();
});

void test("finish makes the tail final and stops restarting", (t) => {
  const { instances, updates, link } = rig();
  instances[0]?.say([{ text: "almost done", isFinal: false }]);
  link.finish();
  t.check(updates.at(-1), { finalText: "almost done", interimText: "" });
  t.check(instances.map((r) => r.lang), ["en-US"]);
  t.end();
});

void test("a recognizer that returns nothing while the mic hears speech is replaced, keeping its text", (t) => {
  const { instances, mic, pass, updates, errors, link } = rig();
  t.teardown(() => link.detach());
  const warnings = consoleLines(t, "warn");
  instances[0]?.say([{ text: "pick up", isFinal: false }]);
  mic.level = SPEECH;
  pass(STALL_MS - 200);
  t.check(instances.map((r) => r.lang), Array.from({ length: 1 }, () => "en-US"));
  pass(200);
  t.check(instances.map((r) => r.lang), Array.from({ length: 2 }, () => "en-US"));
  t.check(warnings(), [`[realtime-transcription] browser speech returned nothing for ${String(STALL_MS)} ms of speech; restarting (1/3)`]);
  instances[1]?.say([{ text: "the dry cleaning", isFinal: false }]);
  link.finish();
  t.check(updates.at(-1), { finalText: "pick up the dry cleaning", interimText: "" });
  t.check(errors, []);
  t.end();
});

void test("silence, or a result, does not count toward a stall", (t) => {
  const { instances, mic, pass, link } = rig();
  t.teardown(() => link.detach());
  pass(STALL_MS * 3);
  mic.level = SPEECH;
  pass(STALL_MS - 200);
  instances[0]?.say([{ text: "still here", isFinal: false }]);
  pass(STALL_MS - 200);
  t.check(instances.map((r) => r.lang), Array.from({ length: 1 }, () => "en-US"));
  t.end();
});

void test("stalls past the cap give up with a notice instead of restarting forever", (t) => {
  const { instances, talk, errors, link } = rig();
  t.teardown(() => link.detach());
  consoleLines(t, "warn");
  // A quiet tick in five drains half a tick: 4 s of stall takes 5.8 s of talk.
  talk(5800 * MAX_STALL_RESTARTS);
  t.check(instances.map((r) => r.lang), Array.from({ length: MAX_STALL_RESTARTS + 1 }, () => "en-US"));
  t.check(errors, []);
  talk(5800);
  t.check(instances.map((r) => r.lang), Array.from({ length: MAX_STALL_RESTARTS + 1 }, () => "en-US"));
  t.check(errors, ["On-device live text stopped responding"]);
  t.end();
});

function env(opts: { stored: StoredLiveEngine; availability: BrowserSpeechAvailability; startThrows?: boolean }) {
  const instances: SpeechRecognitionLike[] = [];
  const Base = fakeRecognizerClass(instances);
  const throws = opts.startThrows === true;
  const ctor = class extends Base {
    override start() {
      if (throws) throw new StartFailedError();
    }
  };
  const seen = { failed: 0, offers: 0 };
  const value: BrowserSpeechEnv = {
    stored: opts.stored,
    ctor,
    lang: "en-US",
    availability: () => Promise.resolve(opts.availability),
    onDeviceFailed: false,
    markFailed: () => seen.failed++,
    noteOffer: () => seen.offers++,
  };
  return { value, seen, instances };
}

class StartFailedError extends Error {
  constructor() {
    super("start failed");
    this.name = "StartFailedError";
  }
}

async function start(e: BrowserSpeechEnv): Promise<string> {
  const result = await startBrowserSpeech({
    // eslint-disable-next-line no-restricted-syntax -- a stand-in track: the fake recognizer never reads it
    track: () => ({}) as MediaStreamTrack,
    held: () => false,
    callbacks,
    onGaveUp: () => {},
    stillWanted: () => true,
    env: e,
  });
  if (typeof result === "string") return result;
  if ("unavailable" in result) return `unavailable: ${result.notice}`;
  result.detach();
  return "on-device";
}

void test("which engine a segment uses, by stored choice and pack state", async (t) => {
  const rows: { stored: StoredLiveEngine; availability: BrowserSpeechAvailability; expect: string; offers: number }[] = [
    { stored: null, availability: "available", expect: "on-device", offers: 0 },
    { stored: null, availability: "downloadable", expect: "use-service", offers: 1 },
    { stored: null, availability: "downloading", expect: "use-service", offers: 0 },
    { stored: null, availability: "unavailable", expect: "use-service", offers: 0 },
    { stored: "service", availability: "available", expect: "use-service", offers: 0 },
    { stored: "browser", availability: "available", expect: "on-device", offers: 0 },
    { stored: "browser", availability: "downloadable", expect: "unavailable: No live text: on-device speech isn't downloaded. Get it in Voice settings. Still recording.", offers: 0 },
    { stored: "browser", availability: "unavailable", expect: "unavailable: No live text: on-device speech isn't available here. Still recording.", offers: 0 },
  ];
  const warnings = consoleLines(t, "warn");
  for (const row of rows) {
    const { value, seen } = env(row);
    t.check({ ...row, expect: await start(value), offers: seen.offers }, row);
  }
  t.check(warnings(), [
    "[realtime-transcription] browser speech not ready (downloadable, en-US); recording without live text",
    "[realtime-transcription] browser speech not ready (unavailable, en-US); recording without live text",
  ]);
  t.end();
});

void test("a default on-device start that fails uses the service and marks the page; a chosen one does not", async (t) => {
  const errors = consoleLines(t, "error");
  const byDefault = env({ stored: null, availability: "available", startThrows: true });
  t.check(await start(byDefault.value), "use-service");
  t.check(byDefault.seen.failed, 1);
  const chosen = env({ stored: "browser", availability: "available", startThrows: true });
  t.check(await start(chosen.value), "unavailable: No live text: on-device speech failed to start. Still recording.");
  t.check(chosen.seen.failed, 0);
  t.check(errors(), Array.from({ length: 2 }, () => "[realtime-transcription] browser speech failed to start: StartFailedError: start failed"));
  t.end();
});

void test("a page whose default start failed keeps using the service", async (t) => {
  const { value } = env({ stored: null, availability: "available" });
  t.check(await start({ ...value, onDeviceFailed: true }), "use-service");
  t.end();
});

// The guard went off in a quiet room (issues/closed/bugs/2026-12-01-on-device-live-text-stall-guard-fails-badly.md):
// a room's steady noise can read above the lowest speech level. Speech is
// only a level well above the quietest moment of the last 10 s.
void test("steady room noise above the lowest speech level is not speech", (t) => {
  const { instances, pass, errors, link } = rig({ openLevel: MIN_SPEECH_LEVEL + 0.1 });
  t.teardown(() => link.detach());
  pass(60_000);
  t.check(instances.map((r) => r.lang), ["en-US"]);
  t.check(errors, []);
  t.end();
});

void test("scattered noise, a tick in four, never adds up to a stall", (t) => {
  const { instances, mic, pass, errors, link } = rig();
  t.teardown(() => link.detach());
  for (let i = 0; i < 300; i++) {
    mic.level = i % 4 === 0 ? SPEECH : ROOM;
    pass(200);
  }
  t.check(instances.map((r) => r.lang), ["en-US"]);
  t.check(errors, []);
  t.end();
});

// A fan that turns on reads as speech until the 10 s window forgets the
// quiet before it: a restart or two, then it is the floor.
void test("a new steady noise becomes the floor without giving up", (t) => {
  const { instances, mic, pass, errors, link } = rig();
  t.teardown(() => link.detach());
  consoleLines(t, "warn");
  mic.level = SPEECH;
  pass(60_000);
  t.check(instances.map((r) => r.lang), ["en-US", "en-US", "en-US"]);
  t.check(errors, []);
  t.end();
});

// A hold reads as no level at all: the zeroes of held silence would drag the
// floor down, and steady room noise after release would read as speech.
void test("holds do not lower the floor, so room noise after release is not speech", (t) => {
  const { instances, mic, pass, errors, link } = rig({ openLevel: MIN_SPEECH_LEVEL + 0.1 });
  t.teardown(() => link.detach());
  for (let round = 0; round < 3; round++) {
    mic.level = null;
    pass(15_000);
    mic.level = MIN_SPEECH_LEVEL + 0.1;
    pass(10_000);
  }
  t.check(instances.map((r) => r.lang), ["en-US"]);
  t.check(errors, []);
  t.end();
});

// Noise that comes and goes (a fan, a dishwasher) costs a restart or two each
// time; a whole quiet window clears those, so it never adds up to a give-up.
void test("noise bursts a quiet window apart never give up", (t) => {
  const { instances, mic, pass, errors, link } = rig();
  t.teardown(() => link.detach());
  consoleLines(t, "warn");
  for (let burst = 0; burst < 4; burst++) {
    mic.level = MIN_SPEECH_LEVEL + 0.1;
    pass(15_000);
    mic.level = ROOM;
    pass(15_000);
  }
  t.check(errors, []);
  t.check(instances.map((r) => r.lang), Array.from({ length: 9 }, () => "en-US"));
  t.end();
});

// A noise that rises during a hold: held ticks age out the quiet before it.
void test("a noise that rises during a hold is the floor by the release", (t) => {
  const { instances, mic, pass, errors, link } = rig();
  t.teardown(() => link.detach());
  mic.level = null;
  pass(15_000);
  mic.level = MIN_SPEECH_LEVEL + 0.1;
  pass(30_000);
  t.check(instances.map((r) => r.lang), ["en-US"]);
  t.check(errors, []);
  t.end();
});

void test("a result resets the stall cap: only stalls in a row give up", (t) => {
  const { instances, mic, pass, talk, errors, link } = rig();
  t.teardown(() => link.detach());
  consoleLines(t, "warn");
  for (let round = 0; round < 3; round++) {
    talk(5800 * MAX_STALL_RESTARTS);
    instances.at(-1)?.say([{ text: `round ${String(round)}`, isFinal: true }]);
    mic.level = ROOM;
    pass(10_000);
  }
  t.check(instances.map((r) => r.lang), Array.from({ length: 1 + 3 * MAX_STALL_RESTARTS }, () => "en-US"));
  t.check(errors, []);
  t.end();
});
