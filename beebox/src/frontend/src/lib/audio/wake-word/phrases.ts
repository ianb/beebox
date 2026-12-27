/**
 * The wake phrases a person can pick. Each has its own model file and its own
 * threshold: the models' scores have different ranges ("ok computer" never
 * scored above 0.9 in the tests, "hey potato" often scores 0.99), so one shared
 * number would silence one phrase or make another fire at anything.
 *
 * Thresholds were measured on synthetic voices and nine hours of recorded
 * speech without the phrases; `plan:wake-word` has the numbers.
 */

export const WAKE_PHRASES = {
  hey_friday: { label: "hey friday", threshold: 0.5 },
  ok_computer: { label: "ok computer", threshold: 0.7 },
  hey_potato: { label: "hey potato", threshold: 0.95 },
} as const;

export type WakePhrase = keyof typeof WAKE_PHRASES;
