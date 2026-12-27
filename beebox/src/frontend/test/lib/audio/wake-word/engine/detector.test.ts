// # Wake phrase detector windows
//
// The detector feeds three models from sliding windows. With models that echo
// their input, the windows themselves can be read: each step sends 480 earlier
// samples and 1280 new ones, and no score counts until 16 embeddings of real
// audio have arrived.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { WakeDetector, type WakeModels } from "../../../../../src/lib/audio/wake-word/engine/detector.js";

/** Audio step number n holds the sample value n throughout. */
const audioStep = (n: number) => new Int16Array(1280).fill(n);

function echoModels() {
  const seen: { audio: Float32Array[]; mel: Float32Array[]; embeddings: Float32Array[] } = { audio: [], mel: [], embeddings: [] };
  const models: WakeModels = {
    mel: async (samples) => {
      seen.audio.push(samples);
      return new Float32Array(8 * 32).fill((samples.at(-1) ?? 0) * 10);
    },
    embed: async (window) => {
      seen.mel.push(window);
      return new Float32Array(96).fill(window.at(-1) ?? 0);
    },
    score: async (embeddings) => {
      seen.embeddings.push(embeddings);
      return 0.99;
    },
  };
  return { models, seen };
}

void test("each step sends the end of the previous audio with the new audio", async (t) => {
  const { models, seen } = echoModels();
  const detector = new WakeDetector(models);
  await detector.step(audioStep(1));
  await detector.step(audioStep(2));

  const second = seen.audio[1];
  t.check(
    { length: second?.length, lastOld: second?.[479], firstNew: second?.[480] },
    { length: 1760, lastOld: 1, firstNew: 2 },
  );
  // Mel values are scaled by 1/10 + 2, newest frames last; the window starts as ones.
  const mel = seen.mel[1];
  t.check(
    { length: mel?.length, start: mel?.[0], previous: mel?.[67 * 32], newest: mel?.[68 * 32] },
    { length: 76 * 32, start: 1, previous: 3, newest: 4 },
  );
});

void test("no score counts until 16 real embeddings have arrived, again after a reset", async (t) => {
  const { models, seen } = echoModels();
  const detector = new WakeDetector(models);
  const firstScoredStep = async () => {
    for (let n = 1; n <= 40; n++) if ((await detector.step(audioStep(n))) > 0) return n;
    return null;
  };

  t.check(await firstScoredStep(), 17);
  const embeddings = seen.embeddings[0];
  // Embeddings of steps 2 to 17, oldest first.
  t.check({ oldest: embeddings?.[0], newest: embeddings?.[15 * 96] }, { oldest: 4, newest: 19 });
  detector.reset();
  t.check(await firstScoredStep(), 17);
});
