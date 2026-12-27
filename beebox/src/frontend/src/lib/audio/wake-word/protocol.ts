/** Messages between the page's listener and `engine/worker.ts`. */

export type WakeWorkerRequest =
  /** First message. */
  | { type: "load"; phrase: string }
  /**
   * One step of 16 kHz s16le mono audio ({@link STEP_SAMPLES}); its score comes
   * back with the same `step`. A new `epoch` makes the worker forget all audio
   * before it, steps still waiting included.
   */
  | { type: "audio"; epoch: number; step: number; samples: ArrayBuffer };

export type WakeWorkerReply =
  | { type: "ready" }
  | { type: "score"; epoch: number; step: number; score: number }
  | { type: "failed"; error: string };

/** 80 ms at 16 kHz: the step the models were trained with. */
export const STEP_SAMPLES = 1280;
