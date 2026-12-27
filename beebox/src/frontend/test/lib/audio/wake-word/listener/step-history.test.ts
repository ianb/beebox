// # The audio dictation is missing after a wake
//
// The listener keeps recording while dictation opens its own microphone. When
// that delivers its first 300 ms frame, dictation takes what came before it:
// from just before the detection, up to what the frame already holds.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { StepHistory } from "../../../../../src/lib/audio/wake-word/listener/step-history.js";

/** Step n is a buffer of n bytes, so a buffer names its step. */
function heard(count: number): StepHistory {
  const history = new StepHistory();
  for (let n = 1; n <= count; n++) history.push(n, new ArrayBuffer(n));
  return history;
}
const stepsIn = (frames: ArrayBuffer[]) => frames.map((f) => f.byteLength);

void test("from four steps before the detection to three before now, in order", async (t) => {
  t.check(stepsIn(heard(30).prerollFrom(20)), [16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27]);
});

void test("dictation that opens at once is missing nothing after the detection", async (t) => {
  t.check(stepsIn(heard(21).prerollFrom(20)), [16, 17, 18]);
});

void test("only the last ten seconds are kept", async (t) => {
  t.check(stepsIn(heard(500).prerollFrom(20)).at(0), 376);
});
