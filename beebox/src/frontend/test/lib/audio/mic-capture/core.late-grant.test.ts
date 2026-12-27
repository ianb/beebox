// # A microphone granted after the capture was stopped
//
// The permission dialog can outlast the dictation that asked for it. The late
// stream belongs to nobody, so the capture stops it at once; otherwise the
// microphone stays open with nothing on the page saying so.

import { test } from "tap";
import "@ianbicking/tap-check/tap";

let grant: (stream: unknown) => void = () => {};
const asked = new Promise((resolve) => { grant = resolve; });
const define = (name: string, value: unknown) => {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
};
define("navigator", { mediaDevices: { getUserMedia: () => asked } });
define("window", { location: { search: "" }, localStorage: { getItem: () => null } });

const { MicCapture } = await import("../../../../src/lib/audio/mic-capture/core.js");

void test("the late stream's track is stopped", async (t) => {
  let stops = 0;
  const track = { stop: () => { stops += 1; } };
  const mic = new MicCapture({ onPcm: () => {}, onMicLost: () => {}, onMicRestored: () => {} });
  const starting = mic.start();
  mic.stopCapture();
  grant({ getTracks: () => [track], getAudioTracks: () => [track] });
  await starting;

  t.check(stops, 1);
});
