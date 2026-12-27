// # TTS client: who says it is playing
//
// A wake word listener is deaf while the client reports `playing`. A replay
// stops one item and starts another at once, and the stopped item settles only
// afterwards: that must not report silence while the new one plays.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { TTSClient } from "../../../../src/lib/audio/tts-client/client.js";

void test("a stopped item that settles late leaves the next one playing", async (t) => {
  // Both downloads hang, so each item stays current until it is stopped.
  const client = new TTSClient({ mayRequest: () => true });
  const reports: boolean[] = [];
  client.onPlayingChange((playing) => { reports.push(playing); });
  const realError = console.error;
  console.error = () => {};
  t.teardown(() => { console.error = realError; });

  const prefetched = () => {
    let fail: (error: Error) => void = () => {};
    const buffer = new Promise<ArrayBuffer>((_resolve, reject) => { fail = reject; });
    return { buffer, abort: () => fail(new Error("aborted")) };
  };
  const first = client.speak("First", { prefetch: prefetched() }).catch(() => "stopped");
  client.stop();
  const second = client.speak("Second", { prefetch: prefetched() }).catch(() => "stopped");
  t.check(await first, "stopped");
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  t.check(reports, [false, true, false, true]);

  client.stop();
  t.check(await second, "stopped");
  t.check(reports.at(-1), false);
});
