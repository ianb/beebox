/**
 * Web Worker that scores microphone audio for a wake phrase. Nothing here
 * leaves the device: audio comes from the page, scores go back to it.
 *
 * It loads only when a person has turned the wake word on for this device: the
 * runtime (onnxruntime-web, a 15 MB `.wasm`, about 3 MB compressed) and the
 * models come with this worker and are in no other chunk.
 *
 * WebAssembly compiles here without `'wasm-unsafe-eval'` in the page policy, for
 * the reason given in `lib/heif/decoder/worker.ts`. One thread, because more
 * would need cross-origin isolation headers on every page.
 */

import * as ort from "onnxruntime-web/wasm";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import type { WakeWorkerReply, WakeWorkerRequest } from "../protocol";
import { WakeDetector } from "./detector";

/** A model file or its output is not what the pipeline expects. */
class WakeModelError extends Error {
  constructor(opts: { url: string; problem: string }) {
    super(`${opts.url}: ${opts.problem}`);
    this.name = "WakeModelError";
  }
}

/**
 * The model files this build holds, by path. A glob and not imports, because
 * the files are not in the repository and a build without them must still work.
 * As bundled assets they are served and cached like the scripts.
 */
const MODEL_URLS: Partial<Record<string, string>> = import.meta.glob<string>("./models/*.onnx", { query: "?url", import: "default", eager: true });

let detector: WakeDetector | null = null;
/** The epoch of the newest audio received, and of the audio in the detector's windows. */
let latestEpoch = 0;
let detectorEpoch = 0;
/** Messages run one at a time, in order: a step depends on the one before it. */
let queue: Promise<void> = Promise.resolve();

self.addEventListener("message", (event: MessageEvent<WakeWorkerRequest>) => {
  // Read on arrival, so steps still waiting in the queue are known to be stale.
  if (event.data.type === "audio") latestEpoch = event.data.epoch;
  queue = queue.then(() => handle(event.data)).catch((e: unknown) => {
    detector = null;
    reply({ type: "failed", error: e instanceof Error ? e.message : String(e) });
  });
});

function reply(message: WakeWorkerReply): void {
  // The DOM lib types `self` as a Window; the options form fits both.
  self.postMessage(message, {});
}

async function handle(request: WakeWorkerRequest): Promise<void> {
  if (request.type === "load") {
    detector = await load(request.phrase);
    reply({ type: "ready" });
    return;
  }
  if (detector === null || request.epoch !== latestEpoch) return;
  if (detectorEpoch !== request.epoch) {
    detector.reset();
    detectorEpoch = request.epoch;
  }
  const score = await detector.step(new Int16Array(request.samples));
  reply({ type: "score", epoch: request.epoch, step: request.step, score });
}

async function load(phrase: string): Promise<WakeDetector> {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = { wasm: wasmUrl };
  const [mel, embed, score] = await Promise.all([
    model("melspectrogram"),
    model("embedding_model"),
    model(phrase),
  ]);
  return new WakeDetector({
    mel: (samples) => mel(samples, [1, samples.length]),
    embed: (window) => embed(window, [1, 76, 32, 1]),
    score: async (embeddings) => {
      const [value] = await score(embeddings, [1, 16, 96]);
      if (value === undefined) throw new WakeModelError({ url: phrase, problem: "no score" });
      return value;
    },
  });
}

type RunModel = (input: Float32Array, dims: number[]) => Promise<Float32Array>;

/** Load a model with one input and one output. */
async function model(name: string): Promise<RunModel> {
  const url = MODEL_URLS[`./models/${name}.onnx`];
  if (url === undefined) throw new WakeModelError({ url: name, problem: "not in this build (bin/fetch-wake-models.ts)" });
  const response = await fetch(url);
  if (!response.ok) throw new WakeModelError({ url, problem: String(response.status) });
  const session = await ort.InferenceSession.create(new Uint8Array(await response.arrayBuffer()));
  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];
  if (inputName === undefined || outputName === undefined) throw new WakeModelError({ url, problem: "no input or output" });
  return async (input, dims) => {
    const results = await session.run({ [inputName]: new ort.Tensor("float32", input, dims) });
    const data = results[outputName]?.data;
    if (!(data instanceof Float32Array)) throw new WakeModelError({ url, problem: "unexpected output" });
    return data;
  };
}
