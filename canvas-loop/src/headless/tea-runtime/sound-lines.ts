// The transcript lines for a run's sound: each voice the score kept, and each
// one the voice budget dropped. The run's first drop is a warning (the sketch
// sounds faster than the voice budget in docs/sound-samples.md); later ones are log lines, and the
// run ends with their count.
import { MAX_SAME_SOUND, MAX_SOUNDING, dropWarning, voiceDetail } from "../../core/sound/voice.js";
import type { Dropped, Voice } from "../../core/sound/voice.js";
import type { SketchHost } from "../../core/types.js";

export class SoundLines {
  readonly #host: SketchHost;
  #dropped = 0;

  constructor(host: SketchHost) {
    this.#host = host;
  }

  /** Log frame `frame`'s new voices (`added`) and those the budget dropped. */
  record(a: { frame: number; added: readonly Voice[]; dropped: readonly Dropped[] }): void {
    for (const voice of a.added) {
      const when = voice.at === a.frame ? "" : ` at frame ${voice.at}`;
      this.#host.recordLog({ level: "log", message: `sound ${voice.kind} "${voice.id}"${voiceDetail(voice)}${when}` });
    }
    for (const drop of a.dropped) {
      this.#dropped++;
      if (this.#dropped === 1) this.#host.recordLog({ level: "warn", message: dropWarning(drop) });
      else this.#host.recordLog({ level: "log", message: `sound dropped "${drop.voice.id}"${voiceDetail(drop.voice)}: ${MAX_SAME_SOUND} of the same sound or ${MAX_SOUNDING} in all were already sounding` });
    }
  }

  /** After the last frame: how many voices the budget dropped, when more than one. */
  finish(): void {
    if (this.#dropped > 1) this.#host.recordLog({ level: "log", message: `${this.#dropped} voices dropped by the voice budget` });
  }
}
