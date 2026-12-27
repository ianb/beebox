/**
 * The last steps of microphone audio, and which of them dictation still needs
 * when a phrase was heard.
 */

/** Ten seconds: a wake whose dictation has not started by then is dropped. */
const CAPACITY_STEPS = 125;
/**
 * Steps before the detecting one that belong to the pre-roll. The models
 * report a phrase between 0.26 s before and 0.30 s after its end, so this
 * reaches back 0.4 s and may hold the end of the phrase itself.
 */
const STEPS_BEFORE_DETECTION = 4;
/**
 * Newest steps left out. Dictation's first frame already holds the last 300 ms,
 * and the newest step here ends about 40 ms before now; three steps leave an
 * overlap of about 20 ms and not a gap.
 */
const STEPS_IN_FIRST_FRAME = 3;

export class StepHistory {
  private steps: { step: number; samples: ArrayBuffer }[] = [];

  push(step: number, samples: ArrayBuffer): void {
    this.steps.push({ step, samples });
    if (this.steps.length > CAPACITY_STEPS) this.steps.shift();
  }

  clear(): void {
    this.steps = [];
  }

  /** The audio dictation is missing, for a phrase detected at `detectedStep`. */
  prerollFrom(detectedStep: number): ArrayBuffer[] {
    return this.steps
      .slice(0, -STEPS_IN_FIRST_FRAME)
      .filter(({ step }) => step > detectedStep - STEPS_BEFORE_DETECTION - 1)
      .map(({ samples }) => samples);
  }
}
