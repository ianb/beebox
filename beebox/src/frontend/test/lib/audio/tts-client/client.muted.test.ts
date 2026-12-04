// # TTS client: no request while muted
//
// The client asks `mayRequest` immediately before each `/chat/tts` request, after
// the wait for the box's voice config, so a mute that lands during that wait
// still stops the request.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { TTSClient } from "../../../../src/lib/audio/tts-client/client.js";

void test("a request waiting for voice config is refused when mute lands first, and fetch is never called", async (t) => {
  const requested: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input) => { requested.push(String(input)); return new Response(new ArrayBuffer(8)); };
  t.teardown(() => { globalThis.fetch = realFetch; });

  let muted = false;
  const client = new TTSClient({ mayRequest: () => !muted });
  const { buffer } = client.prefetch("Hello there");
  muted = true;
  client.markConfigLoaded();
  const outcome = await buffer.then(() => "fetched", (error: unknown) => (error instanceof Error ? error.message : "non-error"));
  t.check({ outcome, requested }, { outcome: "speech is muted", requested: [] });
});
