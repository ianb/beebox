/** One accepted wake: a phrase was heard, and dictation starts because of it. */
export interface Wake {
  /** The phrase as a person says it, for example "hey potato". */
  phrase: string;
  /**
   * The audio from just before the end of the phrase until now, as 16 kHz s16le
   * frames. Dictation asks once, at its own first frame, so the words said
   * while the microphone changed hands are kept.
   */
  takePreroll: () => ArrayBuffer[];
}

/** How long a wake-started dictation waits for words before it ends by itself. */
export const NO_WORDS_AFTER_WAKE_MS = 10_000;

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

/**
 * Whether live text holds words other than the phrase. The pre-roll can start
 * inside the phrase, so its last word may arrive whole or cut ("tato").
 */
export function saidMoreThanPhrase(text: string, phrase: string): boolean {
  const phraseWords = wordsOf(phrase);
  return wordsOf(text).some((word) => word.length < 2 || !phraseWords.some((p) => p.endsWith(word)));
}
