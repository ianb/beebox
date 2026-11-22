// A browser session's voices: the score the sketch's `sound` fills after each
// fold, the voices declared ahead and waiting for their frame, and, on a
// development page, a warning for the session's first voice the budget drops.
import { Score, dropWarning } from "../../core/sound/voice.js";
import type { Voice } from "../../core/tea.js";

export class SessionVoices {
  #score = new Score();
  #waiting: Voice[] = [];
  #sounded = false;
  #warnedDrop = false;
  readonly #o: { play: (voice: Voice) => void; warn: ((message: string) => void) | undefined };

  /** `play` starts a voice whose frame has come; `warn`, on a development page, takes the first drop's warning. */
  constructor(o: { play: (voice: Voice) => void; warn: ((message: string) => void) | undefined }) {
    this.#o = o;
  }

  /** After frame `frame`'s fold, as headless does: new voices join the score; any whose frame has come start now, the rest wait for it. */
  add(voices: readonly Voice[], frame: number): void {
    const { added, dropped } = this.#score.add(voices, frame);
    if (added.length > 0) this.#sounded = true;
    const drop = dropped[0];
    if (this.#o.warn !== undefined && !this.#warnedDrop && drop !== undefined) {
      this.#warnedDrop = true;
      this.#o.warn(dropWarning(drop));
    }
    this.#waiting.push(...added);
    const due = this.#waiting.filter((voice) => voice.at <= frame);
    if (due.length === 0) return;
    this.#waiting = this.#waiting.filter((voice) => voice.at > frame);
    for (const voice of due) this.#o.play(voice);
  }

  /** Whether a voice joined since the last call: the redraw that follows is not an idle one (scene/same-drawing/watch.ts). */
  takeSounded(): boolean {
    const sounded = this.#sounded;
    this.#sounded = false;
    return sounded;
  }

  /** A restart: a new session. */
  clear(): void {
    this.#score.clear();
    this.#waiting = [];
    this.#sounded = false;
    this.#warnedDrop = false;
  }
}
