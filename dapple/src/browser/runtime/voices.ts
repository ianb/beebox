// A browser session's voices: the score the figure's `sound` fills after each
// fold, the voices declared ahead and waiting for their tick, and, on a
// development page, a warning for the session's first voice the budget drops.
import { Score, dropWarning } from "../../core/sound/voice.js";
import type { ScheduledVoice } from "../../core/sound/voice.js";
import type { Voice } from "../../core/tea.js";

export class SessionVoices {
  #score = new Score();
  #waiting: ScheduledVoice[] = [];
  #sounded = false;
  #warnedDrop = false;
  readonly #o: { play: (voice: Voice) => void; warn: ((message: string) => void) | undefined };

  /** `play` starts a voice whose tick has come; `warn`, on a development page, takes the first drop's warning. */
  constructor(o: { play: (voice: Voice) => void; warn: ((message: string) => void) | undefined }) {
    this.#o = o;
  }

  /** After tick `tick`'s fold, as headless does: new voices join the score; any whose tick has come start now, the rest wait for it. */
  add(...[voices, tick, timed = true]: [readonly Voice[], number, boolean?]): void {
    const { added, dropped } = this.#score.add(voices, tick, timed);
    if (added.length > 0) this.#sounded = true;
    const drop = dropped[0];
    if (this.#o.warn !== undefined && !this.#warnedDrop && drop !== undefined) {
      this.#warnedDrop = true;
      this.#o.warn(dropWarning(drop));
    }
    this.#waiting.push(...added);
    this.playDue(tick);
  }

  /** As `add`, during a seek: the voices join the score and none plays; one declared ahead still waits for its tick. */
  addSilent(...[voices, tick, timed = true]: [readonly Voice[], number, boolean?]): void {
    this.#waiting.push(...this.#score.add(voices, tick, timed).added);
    this.#waiting = this.#waiting.filter((voice) => voice.at > tick);
  }

  get next(): number {
    return this.#waiting.reduce((n, v) => Math.min(n, v.at), Infinity);
  }

  playDue(tick: number): void {
    const due = this.#waiting.filter((voice) => voice.at <= tick);
    if (due.length === 0) return;
    this.#waiting = this.#waiting.filter((voice) => voice.at > tick);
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
