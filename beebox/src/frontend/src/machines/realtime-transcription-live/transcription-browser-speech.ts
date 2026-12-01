/**
 * Live text from the browser's on-device recognizer, in place of a socket to
 * a streaming service (research/browser-live-stt/). The recognizer takes the
 * mic graph's own track, so the PCM worklet (the recording that feeds HQ) and
 * this engine share one capture.
 *
 * Two behaviors of Chrome's recognizer shape this module:
 *
 *   - It can run for minutes as one growing interim result, with no final, so
 *     a word that has held still for {@link STABLE_WORD_MS} counts as final
 *     here. Keyword spotting matches finals anywhere and interims only at the
 *     start; without this, "send message" after a sentence would not fire.
 *   - It ends by itself (a long silence, or a session limit). {@link
 *     BrowserSpeechLink} restarts on the same track and keeps the text it has.
 */

import {
  browserSpeechAvailability,
  browserSpeechLang,
  markOnDeviceFailed,
  onDeviceFailedOnThisPage,
  resolveLiveEngine,
  speechRecognitionCtor,
  storedLiveEngine,
  type BrowserSpeechAvailability,
  type SpeechRecognitionCtor,
  type SpeechRecognitionLike,
  type StoredLiveEngine,
} from "../../lib/audio/live-engine";
import { getMicLevel } from "../../lib/audio/mic-level";
import { noteOnDeviceOfferEligible } from "../../lib/audio/on-device-offer";
import type { ServiceCallbacks } from "./transcription-connections";

/** How long a word must stay unchanged before it counts as final. */
export const STABLE_WORD_MS = 700;
const STABILITY_TICK_MS = 200;
/** Restarts closer together than this count toward {@link MAX_RAPID_RESTARTS}. */
const RAPID_RESTART_MS = 1000;
const MAX_RAPID_RESTARTS = 5;
/**
 * Stall guard (plan:live-text-default, Track 3): the recognizer can stop
 * returning results with no error and no `end`. Time the mic hears speech
 * with no result adds up, and time it hears none drains it at half that rate,
 * so scattered noise never adds up. At this much, the recognizer is replaced.
 */
export const STALL_MS = 4000;
/**
 * Stall restarts in a row before giving up; noise that never yields words must
 * not restart forever. A result resets the count: that restart worked.
 */
export const MAX_STALL_RESTARTS = 3;
/**
 * Speech is a mic level at least this far above the noise floor: the quietest
 * level of the last {@link FLOOR_WINDOW_MS}. Levels go through
 * `MicCapture.readLevel`'s curve, where a quiet room reads about 0.5 and
 * near speech 0.7 or more. Not calibrated against a real microphone.
 */
export const SPEECH_ABOVE_FLOOR = 0.15;
/** No level below this counts as speech, however quiet the floor. */
export const MIN_SPEECH_LEVEL = 0.5;
/** Long enough that speech has a pause in it, short enough to follow a fan that turns on. */
const FLOOR_WINDOW_MS = 10_000;
/** Errors a restart would only repeat. */
const FATAL_ERRORS: ReadonlySet<string> = new Set(["not-allowed", "service-not-allowed", "language-not-supported", "audio-capture"]);

/**
 * Splits a changing word list into a stable prefix and a live tail. A word's
 * clock resets when it changes, ignoring case (the engine re-cases words as
 * context arrives). The prefix never shrinks; a later revision to a counted
 * word shows through because the text is rebuilt from the latest words.
 */
class StablePrefix {
  private words: string[] = [];
  private changedAt: number[] = [];
  private count = 0;

  update(words: string[], now: number): void {
    this.changedAt = words.map((word, i) => (this.words[i]?.toLowerCase() === word.toLowerCase() ? (this.changedAt[i] ?? now) : now));
    this.words = words;
    this.count = Math.min(this.count, words.length);
  }

  /** How many leading words count as final at `now`. */
  stableCount(now: number): number {
    while (this.count < this.words.length && now - (this.changedAt[this.count] ?? now) >= STABLE_WORD_MS) this.count++;
    return this.count;
  }
}

function repeatEvery(tick: () => void, ms: number): () => void {
  const id = setInterval(tick, ms);
  return () => clearInterval(id);
}

/** The quietest level over a trailing window of ticks. */
class NoiseFloor {
  private readonly levels: number[] = [];

  /** Add a reading; returns whether it is speech. Held time (`null`) is not a reading. */
  hears(level: number | null): boolean {
    if (level === null) return false;
    if (this.levels.push(level) > FLOOR_WINDOW_MS / STABILITY_TICK_MS) this.levels.shift();
    return level >= MIN_SPEECH_LEVEL && level >= Math.min(...this.levels) + SPEECH_ABOVE_FLOOR;
  }
}

function splitWords(text: string): string[] {
  return text.split(/\s+/).filter((word) => word !== "");
}

export class BrowserSpeechLink {
  private readonly ctor: SpeechRecognitionCtor;
  private readonly lang: string;
  private readonly listen: (recognizer: SpeechRecognitionLike) => void;
  private readonly callbacks: Pick<ServiceCallbacks, "onTextUpdate">;
  private readonly onGaveUp: (reason: string) => void;
  private readonly now: () => number;
  private readonly level: () => number | null;
  private readonly floor = new NoiseFloor();
  private recognizer: SpeechRecognitionLike | null = null;
  private readonly repeat: (tick: () => void, ms: number) => () => void;
  private stopTicking: (() => void) | null = null;
  private wanted = true;
  private fatal = false;
  /** Text from recognizer instances that have ended. */
  private earlier: string[] = [];
  private instanceFinal: string[] = [];
  private instanceInterim: string[] = [];
  private stable = new StablePrefix();
  private lastStartAt = Number.NEGATIVE_INFINITY;
  private rapidRestarts = 0;
  private lastEmitted = "";
  /** Speech the mic heard since the last result or new recognizer. */
  private unansweredMs = 0;
  private stallRestarts = 0;

  constructor(opts: {
    ctor: SpeechRecognitionCtor;
    lang: string;
    listen: (recognizer: SpeechRecognitionLike) => void;
    callbacks: Pick<ServiceCallbacks, "onTextUpdate">;
    /**
     * Live text cannot go on for this segment (a fatal error, or a recognizer
     * that keeps stalling or stopping). The text so far is already emitted.
     */
    onGaveUp: (reason: string) => void;
    /** Mic level in [0, 1]; `null` while the mic is held (its silence is ours, not the room's). */
    level: () => number | null;
    now?: () => number;
    /** Repeats `tick` every `ms`; returns a stop. Defaults to `setInterval`. */
    repeat?: (tick: () => void, ms: number) => () => void;
  }) {
    this.ctor = opts.ctor;
    this.lang = opts.lang;
    this.listen = opts.listen;
    this.callbacks = opts.callbacks;
    this.onGaveUp = opts.onGaveUp;
    this.now = opts.now ?? (() => performance.now());
    this.level = opts.level;
    this.repeat = opts.repeat ?? repeatEvery;
  }

  start(): void {
    this.spawn();
    this.stopTicking = this.repeat(() => this.onTick(), STABILITY_TICK_MS);
  }

  private spawn(): void {
    const now = this.now();
    this.rapidRestarts = now - this.lastStartAt < RAPID_RESTART_MS ? this.rapidRestarts + 1 : 0;
    this.lastStartAt = now;
    if (this.rapidRestarts > MAX_RAPID_RESTARTS) {
      this.giveUp("The browser's speech recognizer keeps stopping");
      return;
    }
    this.unansweredMs = 0;
    const recognizer = new this.ctor();
    recognizer.lang = this.lang;
    recognizer.continuous = true;
    recognizer.interimResults = true;
    recognizer.processLocally = true;
    recognizer.onresult = (event) => this.onResult(event);
    recognizer.onerror = (event) => {
      if (!FATAL_ERRORS.has(event.error)) {
        console.warn(`[realtime-transcription] browser speech error, restarting: ${event.error}`);
        return;
      }
      this.fatal = true;
      this.giveUp(`Browser speech failed: ${event.error}`);
    };
    recognizer.onend = () => this.onEnd();
    this.recognizer = recognizer;
    this.listen(recognizer);
  }

  private onResult(event: Parameters<NonNullable<SpeechRecognitionLike["onresult"]>>[0]): void {
    const final: string[] = [];
    const interim: string[] = [];
    for (const result of Array.from(event.results)) {
      const words = splitWords(result[0]?.transcript ?? "");
      (result.isFinal ? final : interim).push(...words);
    }
    this.unansweredMs = 0;
    if (final.length > 0 || interim.length > 0) this.stallRestarts = 0;
    this.instanceFinal = final;
    this.instanceInterim = interim;
    this.stable.update(interim, this.now());
    this.emit();
  }

  /** Keep the text the ended instance held, then carry on with a fresh one. */
  private onEnd(): void {
    this.foldInstance();
    this.emit();
    if (!this.wanted || this.fatal) return;
    try {
      this.spawn();
    } catch (e) {
      console.error("[realtime-transcription] browser speech restart failed:", e);
      this.giveUp("The browser's speech recognizer could not restart");
    }
  }

  private onTick(): void {
    const speech = this.floor.hears(this.level());
    if (this.recognizer !== null) {
      this.unansweredMs = speech ? this.unansweredMs + STABILITY_TICK_MS : Math.max(0, this.unansweredMs - STABILITY_TICK_MS / 2);
      if (this.unansweredMs >= STALL_MS) this.onStall();
    }
    this.emit();
  }

  /** The recognizer went quiet while the mic heard speech: replace it, keeping its text. */
  private onStall(): void {
    this.stallRestarts++;
    if (this.stallRestarts > MAX_STALL_RESTARTS) {
      this.giveUp("On-device live text stopped responding");
      return;
    }
    console.warn(`[realtime-transcription] browser speech returned nothing for ${String(STALL_MS)} ms of speech; restarting (${String(this.stallRestarts)}/${String(MAX_STALL_RESTARTS)})`);
    this.dropRecognizer();
    this.foldInstance();
    try {
      this.spawn();
    } catch (e) {
      console.error("[realtime-transcription] browser speech restart after a stall failed:", e);
      this.giveUp("The browser's speech recognizer could not restart");
    }
  }

  private foldInstance(): void {
    this.earlier.push(...this.instanceFinal, ...this.instanceInterim);
    this.instanceFinal = [];
    this.instanceInterim = [];
    this.stable = new StablePrefix();
  }

  private emit(): void {
    const stableCount = this.stable.stableCount(this.now());
    const finalText = [...this.earlier, ...this.instanceFinal, ...this.instanceInterim.slice(0, stableCount)].join(" ");
    const interimText = this.instanceInterim.slice(stableCount).join(" ");
    const key = `${finalText}\n${interimText}`;
    if (key === this.lastEmitted) return;
    this.lastEmitted = key;
    this.callbacks.onTextUpdate({ finalText, interimText });
  }

  private giveUp(message: string): void {
    this.foldInstance();
    this.emit();
    this.detach();
    this.onGaveUp(message);
  }

  /** End of segment: everything heard so far becomes final, now. */
  finish(): void {
    if (!this.wanted) return;
    this.foldInstance();
    this.emit();
    this.detach();
  }

  /** Stop without touching text (the segment is being discarded). */
  detach(): void {
    this.wanted = false;
    if (this.stopTicking !== null) {
      this.stopTicking();
      this.stopTicking = null;
    }
    this.dropRecognizer();
  }

  private dropRecognizer(): void {
    const recognizer = this.recognizer;
    this.recognizer = null;
    if (recognizer === null) return;
    recognizer.onresult = null;
    recognizer.onerror = null;
    recognizer.onend = null;
    recognizer.abort();
  }
}

/** What {@link startBrowserSpeech} reads from the page; a test passes its own. */
export interface BrowserSpeechEnv {
  stored: StoredLiveEngine;
  ctor: SpeechRecognitionCtor | null;
  lang: string;
  availability: () => Promise<BrowserSpeechAvailability>;
  onDeviceFailed: boolean;
  /** A default on-device start failed. */
  markFailed: () => void;
  /** The segment used the service only because the pack is missing. */
  noteOffer: () => void;
}

function pageEnv(): BrowserSpeechEnv {
  const lang = browserSpeechLang();
  return {
    stored: storedLiveEngine(),
    ctor: speechRecognitionCtor(),
    lang,
    availability: () => browserSpeechAvailability(lang),
    onDeviceFailed: onDeviceFailedOnThisPage(),
    markFailed: markOnDeviceFailed,
    noteOffer: noteOnDeviceOfferEligible,
  };
}

export type BrowserSpeechStart = BrowserSpeechLink | "use-service" | { unavailable: true; notice: string };

/**
 * The live engine for a segment (plan:live-text-default). `"use-service"`
 * means the box's streaming service: the device chose it, or has no choice
 * and no usable on-device pack, or the default on-device engine failed to
 * start. `unavailable` means the device chose on-device but it cannot run:
 * the segment records with no live text rather than sending live audio to a
 * provider the person chose not to use, and `notice` tells them.
 */
export async function startBrowserSpeech(opts: {
  track: () => MediaStreamTrack | null;
  held: () => boolean;
  callbacks: Pick<ServiceCallbacks, "onTextUpdate">;
  onGaveUp: (reason: string) => void;
  stillWanted: () => boolean;
  env?: BrowserSpeechEnv;
}): Promise<BrowserSpeechStart> {
  const env = opts.env ?? pageEnv();
  // No choice and no on-device recognizer (Safari, Firefox): nothing to ask.
  if (env.stored === "service" || (env.stored === null && env.ctor === null)) return "use-service";
  const availability = await env.availability().catch((e: unknown) => {
    console.warn("[realtime-transcription] browser speech availability check failed:", e);
    return "unavailable" as const;
  });
  const decision = resolveLiveEngine({ stored: env.stored, availability, onDeviceFailed: env.onDeviceFailed });
  if (decision.engine === "service") {
    if (decision.offer) env.noteOffer();
    return "use-service";
  }
  const notice = availability === "downloadable" || availability === "downloading"
    ? "No live text: on-device speech isn't downloaded. Get it in Voice settings. Still recording."
    : "No live text: on-device speech isn't available here. Still recording.";
  const failed = (message: string): BrowserSpeechStart => {
    if (decision.chosen) return { unavailable: true, notice: message };
    env.markFailed();
    return "use-service";
  };
  // Stopped while the check ran: the actor opens nothing either way.
  if (!opts.stillWanted()) return decision.chosen ? { unavailable: true, notice } : "use-service";
  if (env.ctor === null || availability !== "available") {
    console.warn(`[realtime-transcription] browser speech not ready (${availability}, ${env.lang}); recording without live text`);
    return failed(notice);
  }
  const ctor = env.ctor;
  let link: BrowserSpeechLink | null = null;
  try {
    const track = opts.track();
    if (track === null) {
      console.warn(`[realtime-transcription] browser speech has no mic track (${env.lang})`);
      return failed(notice);
    }
    link = new BrowserSpeechLink({
      ctor,
      lang: env.lang,
      listen: (recognizer) => recognizer.start(track),
      callbacks: opts.callbacks,
      onGaveUp: opts.onGaveUp,
      level: () => (opts.held() ? null : getMicLevel()),
    });
    link.start();
  } catch (e) {
    console.error("[realtime-transcription] browser speech failed to start:", e);
    link?.detach();
    return failed("No live text: on-device speech failed to start. Still recording.");
  }
  return link;
}
