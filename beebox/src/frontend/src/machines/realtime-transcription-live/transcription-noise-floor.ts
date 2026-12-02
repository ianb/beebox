/**
 * Whether the mic hears speech, for the on-device stall guard
 * (transcription-browser-speech.ts): a level well above the room's own noise,
 * which is the quietest level of the last {@link FLOOR_WINDOW_MS}.
 */

/**
 * Speech is a mic level at least this far above the noise floor. Levels go
 * through `MicCapture.readLevel`'s curve, where a quiet room reads about 0.5
 * and near speech 0.7 or more. Not calibrated against a real microphone.
 */
export const SPEECH_ABOVE_FLOOR = 0.15;
/** No level below this counts as speech, however quiet the floor. */
export const MIN_SPEECH_LEVEL = 0.5;
/** Long enough that speech has a pause in it, short enough to follow a fan that turns on. */
export const FLOOR_WINDOW_MS = 10_000;

export class NoiseFloor {
  /** One reading per tick; `null` for held time, which ages the window but is not a level. */
  private readonly levels: (number | null)[] = [];
  private quietTicks = 0;

  constructor(private readonly tickMs: number) {}

  /** Add one tick's reading (`null` while held); returns whether it is speech. */
  hears(level: number | null): boolean {
    if (this.levels.push(level) > FLOOR_WINDOW_MS / this.tickMs) this.levels.shift();
    const floor = Math.min(...this.levels.filter((l) => l !== null));
    const speech = level !== null && level >= MIN_SPEECH_LEVEL && level >= floor + SPEECH_ABOVE_FLOOR;
    this.quietTicks = speech ? 0 : this.quietTicks + 1;
    return speech;
  }

  /** No speech for a whole window: the room has been quiet, not just a pause. */
  longQuiet(): boolean {
    return this.quietTicks * this.tickMs >= FLOOR_WINDOW_MS;
  }
}
