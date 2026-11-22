// The transcript lines for a run's sound: each voice the score kept, and each
// one the voice budget dropped.
import { MAX_SAME_SOUND, MAX_SOUNDING, voiceDetail } from "../../core/sound/voice.js";
import type { Voice } from "../../core/sound/voice.js";
import type { SketchHost } from "../../core/types.js";

/** Log frame `frame`'s new voices (`added`) and those the budget dropped. */
export function recordVoices(host: SketchHost, a: { frame: number; added: readonly Voice[]; dropped: readonly Voice[] }): void {
  for (const voice of a.added) {
    const when = voice.at === a.frame ? "" : ` at frame ${voice.at}`;
    host.recordLog({ level: "log", message: `sound ${voice.kind} "${voice.id}"${voiceDetail(voice)}${when}` });
  }
  for (const voice of a.dropped) {
    host.recordLog({ level: "log", message: `sound dropped "${voice.id}"${voiceDetail(voice)}: ${MAX_SAME_SOUND} of the same sound or ${MAX_SOUNDING} in all were already sounding` });
  }
}
