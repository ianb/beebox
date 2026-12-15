// The town-map example's inputs file, run headless and read back from the
// transcript (plan:dapple-html-layer, track H): `examples:check` only
// compares two runs to each other, so this names what the run must show. A
// click on the market opens its card; its `#msg:boathouse` link opens the
// boathouse's card instead, and that card's link the mill's; a close leaves
// no popup; "−" zooms out.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { parseTeaScript, runToday } from "../../src/headless/inputs-file.js";
import * as townMap from "../../src/examples/town-map/figure.js";
import { readTranscript, teaRunOptions, tmpDir } from "../helpers.js";

/** The transcript's preformatted block under input `n`'s image, or "" when it has none. */
function blockAt(transcript: string, n: number): string {
  const at = transcript.indexOf(`### input ${n}`);
  if (at === -1) return "";
  const next = transcript.indexOf("### input", at + 1);
  const section = transcript.slice(at, next === -1 ? undefined : next);
  return /```\n([\s\S]*?)\n```/u.exec(section)?.[1] ?? "";
}

test("a click opens a card, a #msg: link moves to the next, a close leaves none", async () => {
  const module = toTeaModule(townMap);
  const raw: unknown = JSON.parse(readFileSync(fileURLToPath(new URL("../../src/examples/town-map/inputs.json", import.meta.url)), "utf8"));
  const { inputs, today: recorded } = parseTeaScript(raw, module.params);
  const today = runToday({ date: undefined, recorded });
  const dir = tmpDir();
  const result = await teaRun(teaRunOptions(module, { outDir: dir, inputs, today, timing: true }));
  assert.deepEqual(result.errors, []);
  const t = readTranscript(dir);
  assert.deepEqual(result.warnings, []);
  assert.doesNotMatch(t, /slow tick|\btick 13\b/u);
  assert.match(t, /symbol tile pixels redrawn/u);
  assert.match(t, /pointer up .* → open-market/u, "a click on the market opens its card");
  assert.match(blockAt(t, 15), /^html popup card-market at /mu);
  assert.match(blockAt(t, 15), /link "boathouse" → #msg:boathouse/u);
  const followed = blockAt(t, 16);
  assert.match(followed, /^html popup card-boathouse /mu, "the link opens the boathouse's card");
  assert.doesNotMatch(followed, /card-market/u, "and closes the market's");
  assert.match(blockAt(t, 17), /^html popup card-mill /mu, "the boathouse's link opens the mill's card");
  assert.doesNotMatch(blockAt(t, 18), /html popup/u, "a close leaves no popup");
  assert.match(t, /html close card-mill → close-card/u);
  assert.match(t, /html press zoom-out → zoom-out/u);
});
