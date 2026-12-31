// # TTS service: streamed speech and the guard against silent failure
//
// `TtsService` (`src/services/tts.ts`) is one interface over several speech
// backends. `streamSpeech` resolves once the clip's head has arrived and hands
// over the rest as a stream (`plan:tts-streamed-playback`). These cover
// what the real implementations share: a clip too short to be audio is an error,
// not a result.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, eventually } from "@ianbicking/tap-check/check";
import { collectAudio, createTtsService } from "../../src/services/tts.js";
import assert from "node:assert/strict";

// ## Gemini: one key, one host, style beside the text
//
// Gemini speech goes to OpenRouter's speech endpoint with the box's `openrouter`
// key — its only route (`src/core/tts/resolve.ts`). These tests stand in for the
// network with a recording `fetch`, so what OpenRouter would receive is visible.
/** The request OpenRouter's speech endpoint should receive for `text`. */
const speechCall = (text: string, { style, voice }: { style: string; voice: string }) => ({
  url: "https://openrouter.ai/api/v1/audio/speech",
  headers: { authorization: "Bearer sk-or-v1-test", "content-type": "application/json" },
  body: {
    model: "google/gemini-3.8-flash-lite-tts",
    input: text,
    voice,
    response_format: "pcm",
    instructions: style,
    provider: { only: ["google-vertex"], allow_fallbacks: false, data_collection: "deny", zdr: true },
  },
});

/** The request for the default style and voice. */
const defaultCall = (text: string) => speechCall(text, { style: "Fast and concise, but with a friendly lilting tone.", voice: "Zephyr" });

/** An MP3-looking buffer of `bytes` bytes: a frame header, padded. */
const mp3Head = (bytes: number) => Buffer.concat([Buffer.from([0xff, 0xf3, 0x84, 0xc4]), Buffer.alloc(bytes - 4)]);

/** A `fetch` that records each request and answers with `respond()`. */
function recordingFetch(respond: () => Response) {
  const calls: Array<{ url: string; headers: Record<string, string>; body: unknown }> = [];
  const fetch = async (input: string | URL | Request) => {
    const req = input instanceof Request ? input : new Request(input);
    calls.push({ url: req.url, headers: Object.fromEntries(req.headers), body: await req.json() });
    return respond();
  };
  return { calls, fetch };
}

// Half a second of 24 kHz 16-bit silence: enough MP3 to pass the head check.
const pcm = new Uint8Array(24000);

/** A raw PCM answer, as OpenRouter sends it. */
const pcmResponse = (audio: Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array>) => new Response(audio, { headers: { "Content-Type": "audio/pcm;rate=24000;channels=1" } });

/**
 * A response body that sends `first`, then waits for the test to call
 * `release(last)` or `fail(reason)` before it ends. Records whether the
 * consumer cancelled it.
 */
function heldBody(first: Uint8Array) {
  const state = { cancelled: false };
  let controllerRef: ReadableStreamDefaultController<Uint8Array> | undefined;
  const body = new ReadableStream({
    start(controller) {
      controllerRef = controller;
      controller.enqueue(first);
    },
    cancel() { state.cancelled = true; },
  });
  return {
    body,
    state,
    release(last: Uint8Array) {
      assert.ok(controllerRef, "the stream has started");
      controllerRef.enqueue(last);
      controllerRef.close();
    },
    fail(reason: Error) {
      assert.ok(controllerRef, "the stream has started");
      controllerRef.error(reason);
    },
  };
}

// Style goes in `instructions` beside the verbatim text, never inside it: 3.8
// reads direction in the text aloud. The provider block pins Google and refuses
// training on the text or keeping it. The PCM comes back as MP3, encoded on the way, starting
// with an MPEG audio frame.
void test("Gemini speech is one OpenRouter request, answered as MP3", async (t) => {
  const direct = recordingFetch(() => pcmResponse(pcm));
  const tts = createTtsService({ backend: "gemini", apiKey: "sk-or-v1-test", fetch: direct.fetch });
  const audio = await tts.streamSpeech("The delivery is late.", { voice: "Kore", instructions: "Speak warmly." });
  const out = await collectAudio(audio);
  t.check({
    calls: direct.calls,
    stylable: tts.stylable,
    contentType: audio.contentType,
    frameSync: [out[0], (out[1] ?? 0) & 0xe0],
  }, {
    calls: [speechCall("The delivery is late.", { style: "Speak warmly.", voice: "Kore" })],
    stylable: true,
    contentType: "audio/mpeg",
    frameSync: [0xff, 0xe0],
  });
});

// Gemini has been observed answering HTTP 200 with a zero-length body. A clip
// that short reaches the browser as silence, which the boxholder blames on their
// speakers rather than on the backend — so `streamSpeech` rejects before anything
// is sent, instead of handing over an empty stream.
void test("Gemini has been observed answering HTTP 200 with a zero-length body.", async (t) => {
  const empty = recordingFetch(() => pcmResponse(new Uint8Array(0)));
  const tts = createTtsService({ backend: "gemini", apiKey: "sk-or-v1-test", fetch: empty.fetch });
  await t.checkThrows(async () => (await tts.streamSpeech("Hello there.")), "EmptyTtsResponseError: TTS backend \"gemini\" returned 0 bytes — too short to be speech");
});

// A 200 that is not PCM is refused too. The encoder would turn an error page into
// noise long enough to pass for a clip.
void test("A 200 that is not PCM is refused before the encoder", async (t) => {
  const page = recordingFetch(() => new Response("<html>".repeat(4000), { headers: { "Content-Type": "text/html" } }));
  const tts = createTtsService({ backend: "gemini", apiKey: "sk-or-v1-test", fetch: page.fetch });
  await t.checkThrows(async () => (await tts.streamSpeech("Hello there.")), "UnexpectedTtsFormatError: TTS backend \"gemini\" answered text/html, not 24 kHz mono PCM");
});

// ## A long rate-limit wait fails at once; a short one is retried
//
// ky honors `Retry-After` in full. A free-tier Gemini key over its daily quota
// answered 429 with a wait of about 26 minutes, and every clip then sat silent
// until the 90 s stream deadline. A clip is useless by then, so a 429 asking for
// more than two seconds fails at once, after one request, with the provider's
// status for the route to report.
void test("ky honors Retry-After in full.", async (t) => {
  const quota = recordingFetch(() =>
    Response.json({ error: { message: "Rate limit exceeded (limit: 10 requests per day on Free Tier)" } }, {
      status: 429,
      statusText: "Too Many Requests",
      headers: { "Retry-After": "1572" },
    }));
  const tts = createTtsService({ backend: "gemini", apiKey: "sk-or-v1-test", fetch: quota.fetch });
  const started = Date.now();
  const failure = await tts.streamSpeech("Hello there.").catch((e) => e);
  t.check({ error: failure.name, status: failure.response.status, requests: quota.calls, elapsedMs: Date.now() - started }, {
    error: "HTTPError",
    status: 429,
    requests: [defaultCall("Hello there.")],
    elapsedMs: any(Number).below(1000),
  });
});

// A short wait is still worth it: the retry speaks the clip.
void test("A short wait is still worth it:", async (t) => {
  let answered = 0;
  const brief = recordingFetch(() => {
    answered += 1;
    return answered === 1
      ? new Response("{}", { status: 429, headers: { "Retry-After": "0" } })
      : pcmResponse(pcm);
  });
  const tts = createTtsService({ backend: "gemini", apiKey: "sk-or-v1-test", fetch: brief.fetch });
  const out = await tts.streamSpeech("Hello there.");
  t.check({ requests: brief.calls, contentType: out.contentType }, {
    requests: [defaultCall("Hello there."), defaultCall("Hello there.")],
    contentType: "audio/mpeg",
  });
});

// ## The head arrives before the provider finishes
//
// The point of streaming: `streamSpeech` resolves on the first plausible audio,
// while the provider is still sending. For Gemini, the first half second of PCM
// is held back from the rest until the test releases it; the head is already in
// hand by then.
void test("The point of streaming:", async (t) => {
  const held = heldBody(pcm);
  const tts = createTtsService({ backend: "gemini", apiKey: "sk-or-v1-test", fetch: async () => pcmResponse(held.body) });
  const audio = await tts.streamSpeech("The delivery is late.");
  const headLength = audio.head.length;
  const providerOpen = { ...held.state };
  held.release(pcm);
  const total = (await collectAudio(audio)).length;
  t.check({ headLength, providerOpen, total }, { headLength: any(Number).between(512, Infinity), providerOpen: { cancelled: false }, total: 8448 });
});

// OpenAI already answers MP3, so its body passes through unchanged, and its head
// also arrives before the body ends.
void test("OpenAI already answers MP3, so its body passes through unchanged, and its hea...", async (t) => {
  const first = mp3Head(604);
  const held = heldBody(first);
  const tts = createTtsService({ backend: "openai", apiKey: "sk-test", fetch: async () => new Response(held.body) });
  const audio = await tts.streamSpeech("The delivery is late.");
  const head = audio.head.toString("base64");
  held.release(Buffer.alloc(300, 1));
  const body = (await collectAudio(audio)).toString("base64");
  t.check({ head, body }, { head: first.toString("base64"), body: Buffer.concat([first, Buffer.alloc(300, 1)]).toString("base64") });
});

// ## A failure after the head comes out of the rest
//
// Once the head is handed over, the route has started its response. A provider
// error after that cannot reject `streamSpeech`; it surfaces while reading
// `rest`, for the route to end the response with.
void test("Once the head is handed over, the route has started its response.", async (t) => {
  const held = heldBody(pcm);
  const tts = createTtsService({ backend: "gemini", apiKey: "sk-or-v1-test", fetch: async () => pcmResponse(held.body) });
  const audio = await tts.streamSpeech("The delivery is late.");
  held.fail(new TypeError("terminated"));
  await t.checkThrows(async () => (await collectAudio(audio)), "TypeError: terminated");
});

// ## Stopping early cancels the provider
//
// A consumer that stops reading (the route, when the browser leaves) stops the
// provider's response, so no audio is generated for nobody.
void test("A consumer that stops reading (the route, when the browser leaves) stops the...", async (t) => {
  const held = heldBody(mp3Head(700));
  const tts = createTtsService({ backend: "openai", apiKey: "sk-test", fetch: async () => new Response(held.body) });
  const audio = await tts.streamSpeech("The delivery is late.");
  audio.cancel();
  await eventually(() => held.state.cancelled === true, { label: "provider body cancelled" });
  t.check(held.state, { cancelled: true });
});
