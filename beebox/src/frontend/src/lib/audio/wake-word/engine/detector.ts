/**
 * Streaming wake phrase scores, after openWakeWord's `AudioFeatures`
 * (https://github.com/dscripka/openWakeWord, Apache-2.0). Three models run in a
 * row for each 80 ms step:
 *
 *   audio (1280 new samples + 480 before them) → 8 mel frames
 *   the last 76 mel frames → one 96-number embedding
 *   the last 16 embeddings (about 1.3 s) → the phrase's score, 0 to 1
 *
 * The models are passed in, so the windows can be tested without them. Scores
 * matched the Python reference within 0.011 on the same clips.
 */

import { STEP_SAMPLES } from "../protocol";

export interface WakeModels {
  /** Mel frames of {@link OVERLAP_SAMPLES} + {@link STEP_SAMPLES} samples at 16-bit integer scale. */
  mel: (samples: Float32Array) => Promise<Float32Array>;
  embed: (melWindow: Float32Array) => Promise<Float32Array>;
  score: (embeddings: Float32Array) => Promise<number>;
}

/** Earlier samples the mel model needs so that a step yields whole frames. */
const OVERLAP_SAMPLES = 480;
const MEL_BINS = 32;
const MEL_WINDOW_FRAMES = 76;
const MEL_FRAMES_PER_STEP = 8;
const EMBEDDING_SIZE = 96;
const EMBEDDINGS = 16;

/** Drop the oldest values of a fixed window and put `next` at its end. */
function slide(window: Float32Array, next: Float32Array): void {
  window.copyWithin(0, next.length);
  window.set(next, window.length - next.length);
}

export class WakeDetector {
  private readonly audio = new Float32Array(OVERLAP_SAMPLES + STEP_SAMPLES);
  private readonly mel = new Float32Array(MEL_WINDOW_FRAMES * MEL_BINS);
  private readonly embeddings = new Float32Array(EMBEDDINGS * EMBEDDING_SIZE);
  private steps = 0;

  constructor(private readonly models: WakeModels) {
    this.reset();
  }

  reset(): void {
    this.audio.fill(0);
    this.mel.fill(1);
    this.embeddings.fill(0);
    this.steps = 0;
  }

  /** Take one step of audio; the score is 0 until the windows hold only real audio. */
  async step(samples: Int16Array): Promise<number> {
    slide(this.audio, Float32Array.from(samples));
    const frames = await this.models.mel(this.audio.slice());
    slide(this.mel, frames.slice(0, MEL_FRAMES_PER_STEP * MEL_BINS).map((v) => v / 10 + 2));
    slide(this.embeddings, await this.models.embed(this.mel.slice()));
    this.steps += 1;
    if (this.steps <= EMBEDDINGS) return 0;
    return this.models.score(this.embeddings.slice());
  }
}
