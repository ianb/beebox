// Sounds as data. A figure's `sound(model, p)` returns the voices that exist;
// each voice is one sound with a fixed start tick. The same id is the same
// sound for the whole run, so the audio up to any tick depends only on the
// voices declared up to that tick.
import { SketchUsageError } from "../errors.js";
import { INSTRUMENTS } from "./instruments.js";
import type { Instrument } from "./instruments.js";
import { SAMPLE_NAMES, isSampleName } from "./library/catalog.js";
import type { SampleName } from "./library/catalog.js";
import { midiOf } from "./notes.js";

interface VoiceBase {
  /** Names the sound. Return the same id while the sound exists; a new id is a new sound. */
  readonly id: string;
  /** Start when first declared, or at this absolute tick in a timed figure. */
  readonly at: number | "now";
  /** Loudness, 0..1 (default 0.5). */
  readonly gain?: number;
}

/** A plucked string (Karplus–Strong). */
export interface PluckVoice extends VoiceBase {
  readonly kind: "pluck";
  /** Pitch in Hz. */
  readonly freq: number;
  /** Seconds until it has died away (default 2). */
  readonly decay?: number;
  /** 0 dull .. 1 bright (default 0.5). */
  readonly brightness?: number;
}

/** A steady tone with a short fade in and out. */
export interface ToneVoice extends VoiceBase {
  readonly kind: "tone";
  readonly freq: number;
  /** Seconds. */
  readonly duration: number;
  readonly wave?: "sine" | "triangle" | "square";
}

/** A burst of noise that fades over `duration` (a click, a tap, a swish); with `attack`, a swell (wind, a gust through leaves). */
export interface NoiseVoice extends VoiceBase {
  readonly kind: "noise";
  readonly duration: number;
  /** `white` (default) hisses; `pink` rustles, like leaves; `brown` rumbles, like wind or surf. */
  readonly color?: "white" | "pink" | "brown";
  /** Seconds to swell in. Without it the burst starts at full loudness and dies away; with it, it rises over `attack` and falls away over the rest of `duration`. */
  readonly attack?: number;
}

/** One note on a synthesized instrument (see `INSTRUMENTS`). */
export interface NoteVoice extends VoiceBase {
  readonly kind: "note";
  readonly instrument: Instrument;
  /** A note name: a letter, an optional # or b, and an octave ("C4", "F#5", "Bb3"). */
  readonly note: string;
  /** Seconds. A struck instrument rings this long at most; the pad holds this long, then fades. */
  readonly duration?: number;
}

/** A recorded sound from the sample library, by name (see `SAMPLES`). */
export interface SampleVoice extends VoiceBase {
  readonly kind: "sample";
  readonly name: SampleName;
  /** Which take of the sound (default 0; wraps around the takes there are). Vary it for repeated sounds. */
  readonly variant?: number;
  /** Playback speed, 0.5..2 (default 1). Faster is higher and shorter. */
  readonly rate?: number;
}

export type ScheduledVoice = Voice & { readonly at: number };

export type Voice = PluckVoice | ToneVoice | NoiseVoice | NoteVoice | SampleVoice;

const WAVES: ReadonlySet<string> = new Set(["sine", "triangle", "square"]);
const NOISE_COLORS: ReadonlySet<string> = new Set(["white", "pink", "brown"]);

/** Longest sound a voice can make, in seconds. */
export const MAX_SECONDS = 10;

const KEYS: Record<Voice["kind"], ReadonlySet<string>> = {
  pluck: new Set(["id", "at", "gain", "kind", "freq", "decay", "brightness"]),
  tone: new Set(["id", "at", "gain", "kind", "freq", "duration", "wave"]),
  noise: new Set(["id", "at", "gain", "kind", "duration", "color", "attack"]),
  note: new Set(["id", "at", "gain", "kind", "instrument", "note", "duration"]),
  sample: new Set(["id", "at", "gain", "kind", "name", "variant", "rate"]),
};

const INSTRUMENT_SET: ReadonlySet<string> = new Set(INSTRUMENTS);

function check(ok: boolean, problem: { where: string; detail: string }): void {
  if (!ok)
    throw new SketchUsageError({
      detail: `sound: ${problem.where} ${problem.detail}`,
    });
}

function inRange(
  value: number | undefined,
  range: { min: number; max: number; exclusiveMin?: boolean; required?: boolean },
): boolean {
  if (value === undefined) return range.required !== true;
  if (!Number.isFinite(value) || value > range.max) return false;
  return range.exclusiveMin === true ? value > range.min : value >= range.min;
}

function assertNote(voice: NoteVoice, where: string): void {
  check(INSTRUMENT_SET.has(voice.instrument), {
    where,
    detail: `"instrument" must be one of ${INSTRUMENTS.join(", ")} (got ${JSON.stringify(voice.instrument)})`,
  });
  const midi = typeof voice.note === "string" ? midiOf(voice.note) : undefined;
  check(midi !== undefined && midi >= 12 && midi <= 120, {
    where,
    detail: `"note" must be a note name from C0 to C9, like "C4", "F#5" or "Bb3" (got ${JSON.stringify(voice.note)})`,
  });
  check(inRange(voice.duration, { min: 0, max: MAX_SECONDS, exclusiveMin: true }), {
    where,
    detail: `"duration" must be over 0 and at most ${MAX_SECONDS} seconds`,
  });
}

function assertSample(voice: SampleVoice, where: string): void {
  check(typeof voice.name === "string" && isSampleName(voice.name), {
    where,
    detail: `"name" must be a library sound (got ${JSON.stringify(voice.name)}); the sounds are: ${SAMPLE_NAMES.join(", ")}`,
  });
  check(voice.variant === undefined || (Number.isInteger(voice.variant) && voice.variant >= 0), {
    where,
    detail: `"variant" must be an integer ≥ 0 (got ${String(voice.variant)})`,
  });
  check(inRange(voice.rate, { min: 0.5, max: 2 }), {
    where,
    detail: `"rate" must be 0.5..2 (got ${String(voice.rate)})`,
  });
}

/** Check one voice; errors name the voice and the key. */
export function assertVoice(voice: Voice): void {
  const id =
    typeof voice.id === "string" && voice.id !== "" ? voice.id : undefined;
  check(id !== undefined, {
    where: "voice",
    detail: `needs an "id" string (got ${JSON.stringify(voice.id)})`,
  });
  const where = `voice "${String(id)}"`;
  check(Object.hasOwn(KEYS, voice.kind), {
    where,
    detail: `has unknown kind ${JSON.stringify(voice.kind)} (${Object.keys(KEYS).join(", ")})`,
  });
  for (const key of Object.keys(voice))
    check(KEYS[voice.kind].has(key), {
      where,
      detail: `has unknown key "${key}" for a ${voice.kind}`,
    });
  check(voice.at === "now" || (Number.isSafeInteger(voice.at) && voice.at >= 0), {
    where,
    detail: `"at" must be a tick number ≥ 0 (got ${String(voice.at)})`,
  });
  check(inRange(voice.gain, { min: 0, max: 1 }), {
    where,
    detail: `"gain" must be 0..1 (got ${String(voice.gain)})`,
  });
  if (voice.kind === "note") {
    assertNote(voice, where);
    return;
  }
  if (voice.kind === "sample") {
    assertSample(voice, where);
    return;
  }
  if (voice.kind === "noise") {
    check(
      inRange(voice.duration, {
        min: 0,
        max: MAX_SECONDS,
        exclusiveMin: true,
        required: true,
      }),
      {
        where,
        detail: `"duration" must be over 0 and at most ${MAX_SECONDS} seconds`,
      },
    );
    check(voice.color === undefined || NOISE_COLORS.has(voice.color), { where, detail: `"color" must be white, pink or brown (got ${JSON.stringify(voice.color)})` });
    // An attack as long as the sound would end it at full loudness, a click: it must leave time to fall away.
    check(voice.attack === undefined || (inRange(voice.attack, { min: 0, max: voice.duration }) && voice.attack < voice.duration), { where, detail: `"attack" must be at least 0 and less than "duration" (got ${String(voice.attack)})` });
    return;
  }
  check(inRange(voice.freq, { min: 20, max: 20_000, required: true }), {
    where,
    detail: `"freq" must be 20..20000 Hz (got ${String(voice.freq)})`,
  });
  if (voice.kind === "tone") {
    check(voice.wave === undefined || WAVES.has(voice.wave), {
      where,
      detail: `"wave" must be sine, triangle or square (got ${JSON.stringify(voice.wave)})`,
    });
    check(
      inRange(voice.duration, {
        min: 0,
        max: MAX_SECONDS,
        exclusiveMin: true,
        required: true,
      }),
      {
        where,
        detail: `"duration" must be over 0 and at most ${MAX_SECONDS} seconds`,
      },
    );
    return;
  }
  check(
    inRange(voice.decay, { min: 0, max: MAX_SECONDS, exclusiveMin: true }),
    {
      where,
      detail: `"decay" must be over 0 and at most ${MAX_SECONDS} seconds`,
    },
  );
  check(inRange(voice.brightness, { min: 0, max: 1 }), {
    where,
    detail: '"brightness" must be 0..1',
  });
}

/** What a transcript line says about a voice after its kind and id: its pitch, instrument or sample. */
export function voiceDetail(voice: Voice): string {
  switch (voice.kind) {
    case "noise":
      return "";
    case "note":
      return ` ${voice.instrument} ${voice.note}`;
    case "sample":
      return ` ${voice.name}${voice.variant === undefined ? "" : ` #${voice.variant}`}`;
    case "pluck":
    case "tone":
      return ` ${voice.freq} Hz`;
  }
}

/** Most new voices one tick may declare. */
export const MAX_NEW_PER_TICK = 32;

/** How long a voice counts as sounding for the voice budget: a quarter second at 60 ticks a second. */
export const SOUNDING_TICKS = 15;
/** Most voices of one sound that may sound at once; a new one past this is dropped. */
export const MAX_SAME_SOUND = 4;
/** Most voices that may sound at once; a new one past this is dropped. */
export const MAX_SOUNDING = 16;

/** What counts as the same sound for the budget: a sample by name (any take or rate), a note on one instrument, a pitch. */
export function soundOf(voice: Voice): string {
  switch (voice.kind) {
    case "sample":
      return voice.name;
    case "note":
      return `${voice.instrument} ${voice.note}`;
    case "pluck":
    case "tone":
      return `${voice.kind} ${voice.freq} Hz`;
    case "noise":
      return "noise";
  }
}

/** A voice the budget dropped, and which cap it met: `MAX_SAME_SOUND` of its sound, or `MAX_SOUNDING` in all. */
export interface Dropped {
  readonly voice: Voice;
  readonly cap: "same" | "all";
}

/** The warning for a run's first dropped voice: its start tick (a voice declared ahead counts on both sides) and the cap. */
export function dropWarning(drop: Dropped): string {
  const { voice, cap } = drop;
  const head = `sound "${voice.id}"${voiceDetail(voice)} (starts tick ${voice.at}) dropped: `;
  return cap === "same"
    ? `${head}${MAX_SAME_SOUND} voices of the same sound already start within ${SOUNDING_TICKS} ticks of it. Return fewer voices of one sound close together (docs/sound-samples.md#the-rules-of-voices).`
    : `${head}${MAX_SOUNDING} voices already start within ${SOUNDING_TICKS} ticks of it. Return fewer voices close together (docs/sound-samples.md#the-rules-of-voices).`;
}

/**
 * The run's voices by id. A voice is one occurrence: re-declaring an id with
 * the same data is harmless, with different data is an error, and a new
 * voice may not start before the tick that declares it. A new voice is
 * dropped when `MAX_SAME_SOUND` kept voices of the same sound, or
 * `MAX_SOUNDING` in all, start within `SOUNDING_TICKS` of its start, before
 * or after: each voice counts for that long whatever its length. The budget
 * is counted in ticks, not sample lengths (the browser loads samples
 * later), so both runtimes drop the same voices.
 */
export class Score {
  #voices = new Map<string, { voice: ScheduledVoice; key: string; kept: boolean }>();
  /** Kept voices that may still count toward the budget. */
  #sounding: { at: number; sound: string }[] = [];

  /** Add the voices `sound` returned after this tick: the newly seen ones to play, and those the budget dropped. */
  add(...[voices, tick, timed = true]: [readonly Voice[], number, boolean?]): { added: ScheduledVoice[]; dropped: Dropped[] } {
    const added: ScheduledVoice[] = [];
    const dropped: Dropped[] = [];
    let fresh = 0;
    this.#sounding = this.#sounding.filter((s) => s.at > tick - SOUNDING_TICKS);
    for (const raw of voices) {
      assertVoice(raw);
      if (!timed && raw.at !== "now") throw new SketchUsageError({ detail: 'sound without time needs at: "now"' });
      const key = JSON.stringify(raw, Object.keys(raw).toSorted());
      const voice = { ...raw, at: raw.at === "now" ? tick : raw.at };
      const seen = this.#voices.get(voice.id);
      if (seen !== undefined) {
        if (seen.key !== key) {
          throw new SketchUsageError({
            detail: `sound: voice "${voice.id}" changed after it was first declared; a voice is one sound, so give a new sound a new id`,
          });
        }
        continue;
      }
      if (voice.at < tick) {
        throw new SketchUsageError({
          detail: `sound: voice "${voice.id}" starts at tick ${voice.at}, before tick ${tick} where it was first declared`,
        });
      }
      fresh += 1;
      const sound = soundOf(voice);
      // Earlier and later starts both count: a voice declared ahead (a delay) reserves its quarter second.
      const now = this.#sounding.filter((s) => Math.abs(voice.at - s.at) < SOUNDING_TICKS);
      const cap = now.length >= MAX_SOUNDING ? "all" : now.filter((s) => s.sound === sound).length >= MAX_SAME_SOUND ? "same" : undefined;
      this.#voices.set(voice.id, { voice: { ...voice }, key, kept: cap === undefined });
      if (cap === undefined) {
        this.#sounding.push({ at: voice.at, sound });
        added.push(voice);
      } else {
        dropped.push({ voice, cap });
      }
    }
    if (fresh > MAX_NEW_PER_TICK) {
      throw new SketchUsageError({
        detail: `sound: ${fresh} new voices on tick ${tick} (at most ${MAX_NEW_PER_TICK})`,
      });
    }
    return { added, dropped };
  }

  /** Every voice kept, in first-seen order. */
  voices(): ScheduledVoice[] {
    return [...this.#voices.values()].filter((entry) => entry.kept).map((entry) => entry.voice);
  }

  clear(): void {
    this.#voices.clear();
    this.#sounding = [];
  }
}
