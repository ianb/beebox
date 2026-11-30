// The map-cards example's events file, run headless and read back from the
// transcript (plan:canvas-loop-html-layer, track H): `examples:check` only
// compares two runs to each other, so this names what the run must show. The
// library's card opens on a press; its `#msg:park` link moves to the park and
// opens the park's card instead; "+" zooms; "Labels" turns the toggle off; a
// close leaves no popup.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { parseTeaScript, runToday } from "../../src/headless/events-file.js";
import * as mapCards from "../../src/examples/map-cards-tea.js";
import { readTranscript, teaRunOptions, tmpDir } from "../helpers.js";

/** The transcript's preformatted block under frame `n`'s image, or "" when it has none. */
function blockAt(transcript: string, n: number): string {
  const at = transcript.indexOf(`### frame ${n}`);
  if (at === -1) return "";
  const next = transcript.indexOf("### frame", at + 1);
  const section = transcript.slice(at, next === -1 ? undefined : next);
  return /```\n([\s\S]*?)\n```/u.exec(section)?.[1] ?? "";
}

test("the cards open, follow a #msg: link, and close; the buttons zoom and toggle", async () => {
  const module = toTeaModule(mapCards);
  const raw: unknown = JSON.parse(readFileSync(fileURLToPath(new URL("../../src/examples/map-cards-tea-events.json", import.meta.url)), "utf8"));
  const { events, today: recorded } = parseTeaScript(raw, module.params);
  const today = runToday({ date: undefined, recorded });
  const dir = tmpDir();
  const result = await teaRun(teaRunOptions(module, { outDir: dir, frames: 92, events, today }));
  assert.deepEqual(result.errors, []);
  const t = readTranscript(dir);
  assert.match(blockAt(t, 10), /^html popup card-library at /mu, "a press on the library opens its card");
  assert.match(blockAt(t, 10), /link "the park next door" → #msg:park/u);
  const followed = blockAt(t, 30);
  assert.match(followed, /^html popup card-park /mu, "the link opens the park's card");
  assert.doesNotMatch(followed, /card-library/u, "and closes the library's");
  const zoomOf = (block: string): string | undefined => /^html popup card-park at \((\d+),(\d+)\)/mu.exec(block)?.slice(1).join(",");
  assert.notEqual(zoomOf(blockAt(t, 50)), zoomOf(followed), "+ moves the card's anchor: the camera zoomed");
  assert.match(blockAt(t, 50), /labels "Labels" pressed/u);
  assert.match(blockAt(t, 60), /labels "Labels" not pressed/u, "the toggle turns off");
  assert.doesNotMatch(blockAt(t, 80), /html popup/u, "a close leaves no popup");
  assert.match(t, /html close card-park → close-card/u);
});
