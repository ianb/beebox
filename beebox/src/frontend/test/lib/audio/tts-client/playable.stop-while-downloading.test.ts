// # Stop while a reply that cannot stream is still downloading
//
// MediaSource plays no WAV, so a WAV reply downloads whole and then plays. Stop
// during the download did nothing: the reply played once it arrived, and it then
// cleared the client's handle on a newer playback
// (issue 2026-12-26-stop-ignored-while-spoken-reply-downloads).

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { TTSClient } from "../../../../src/lib/audio/tts-client/client.js";
import { playAudioResponse } from "../../../../src/lib/audio/tts-client/playable.js";

Object.defineProperty(globalThis, "MediaSource", { value: { isTypeSupported: (type: string) => type === "audio/mpeg" }, configurable: true });

Object.defineProperty(globalThis, "window", { value: { location: { pathname: "/test1/chat" } }, configurable: true });

/** Every audio element made: whether it is playing now. */
const elements: { playing: boolean }[] = [];
class FakeAudio {
  playing = false;
  constructor() { elements.push(this); }
  async play() { this.playing = true; }
  pause() { this.playing = false; }
}
Object.defineProperty(globalThis, "Audio", { value: FakeAudio, configurable: true });

function download() {
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  let canceled = false;
  const body = new ReadableStream<Uint8Array>({ start(c) { controller = c; }, cancel() { canceled = true; } });
  return {
    body,
    canceled: () => canceled,
    finish: () => { controller?.enqueue(new Uint8Array([1, 2])); controller?.close(); },
  };
}

const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });
const playing = () => elements.map((element) => element.playing);

void test("a stopped download ends, plays nothing, and reports no complete audio", async (t) => {
  elements.length = 0;
  const reply = download();
  const { stop, finished, buffer } = playAudioResponse(reply.body, { contentType: "audio/wav", label: "a" });
  stop();
  await finished;
  t.check({ buffer: await buffer, canceled: reply.canceled(), playing: playing() }, { buffer: null, canceled: true, playing: [] });
});

void test("a download that is not stopped plays, and stop then ends it", async (t) => {
  elements.length = 0;
  const reply = download();
  const { stop, finished, buffer } = playAudioResponse(reply.body, { contentType: "audio/wav", label: "a" });
  reply.finish();
  t.check([...new Uint8Array(await buffer ?? new ArrayBuffer(0))], [1, 2]);
  await settle();
  t.check(playing(), [true]);
  stop();
  await finished;
  t.check(playing(), [false]);
});

function clientWithDownloads(t: Test) {
  const downloads: ReturnType<typeof download>[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    const next = download();
    downloads.push(next);
    return new Response(next.body, { headers: { "content-type": "audio/wav" } });
  };
  t.teardown(() => { globalThis.fetch = realFetch; });
  const client = new TTSClient({ mayRequest: () => true });
  client.markConfigLoaded();
  return { client, downloads };
}

void test("a Replay during the download leaves only the new reply playing, and Stop reaches it", async (t) => {
  elements.length = 0;
  const { client, downloads } = clientWithDownloads(t);
  const first = client.speak("First");
  await settle();
  client.stop();
  const second = client.speak("Second");
  await settle();
  downloads[1]?.finish();
  await first;
  await settle();
  t.check(playing(), [true]);
  client.stop();
  await second;
  t.check(playing(), [false]);
});
