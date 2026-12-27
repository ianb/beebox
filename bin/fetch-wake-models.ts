/**
 * Fetch the wake word model files for local use:
 *
 *   node --import tsx bin/fetch-wake-models.ts
 *
 * They go to a gitignored directory; a build made with them there includes them. They are not in
 * the repository because none has clear terms: the two shared files are
 * published as CC BY-NC-SA 4.0 and the phrase files state no license. See
 * "Model licenses" in `plan:wake-word`.
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const OPEN_WAKE_WORD = "https://github.com/dscripka/openWakeWord/releases/download/v0.5.1";
const COLLECTION = "https://raw.githubusercontent.com/fwartner/home-assistant-wakewords-collection/main/en";

/** The pinned contents: a file that changed upstream is refused, not used. */
const MODELS = [
  { name: "melspectrogram.onnx", url: `${OPEN_WAKE_WORD}/melspectrogram.onnx`, sha256: "ba2b0e0f8b7b875369a2c89cb13360ff53bac436f2895cced9f479fa65eb176f" },
  { name: "embedding_model.onnx", url: `${OPEN_WAKE_WORD}/embedding_model.onnx`, sha256: "70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f" },
  { name: "ok_computer.onnx", url: `${COLLECTION}/ok_computer/ok_computer.onnx`, sha256: "720098d1c0d818e558a6782513965c6275f902f83e2c74d32417a4f15778afac" },
  { name: "hey_friday.onnx", url: `${COLLECTION}/hey_friday/hey_Friday%21.onnx`, sha256: "a5a51b398426db79bd4a6d058b5928bb2c0cfe946db24a974845652f00dcae57" },
  { name: "hey_potato.onnx", url: `${COLLECTION}/hey_potato/hey_potato.onnx`, sha256: "8205f0c6aca7f32ddc3214c701164a40a58eb1c5cb1dbb9ec0eada0b5c48f653" },
];

class ModelFetchError extends Error {
  constructor(readonly url: string, readonly problem: string) {
    super("Could not fetch a wake word model file");
    this.name = "ModelFetchError";
  }
}

const directory = fileURLToPath(new URL("../beebox/src/frontend/src/lib/audio/wake-word/engine/models/", import.meta.url));
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function present(model: { name: string; sha256: string }): Promise<boolean> {
  try {
    return sha256(await readFile(directory + model.name)) === model.sha256;
  } catch (_e) {
    return false; // not fetched yet
  }
}

async function fetchModel(model: (typeof MODELS)[number]): Promise<string> {
  if (await present(model)) return `${model.name}: already here`;
  const response = await fetch(model.url);
  if (!response.ok) throw new ModelFetchError(model.url, `answered ${String(response.status)}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const got = sha256(bytes);
  if (got !== model.sha256) throw new ModelFetchError(model.url, `changed upstream: sha256 ${got}, not the pinned one`);
  await writeFile(directory + model.name, bytes);
  return `${model.name}: fetched ${String(bytes.length)} bytes`;
}

await mkdir(directory, { recursive: true });
for (const line of await Promise.all(MODELS.map(fetchModel))) console.log(line);
