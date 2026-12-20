// A `size` that is a function of the starting params, in a headless run on
// the GPU: the captures take the size the run's starting params give, a
// param input during the run does not resize them, and the transcript says so.
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { loadImage } from "@napi-rs/canvas";
import type { DrawTools, ParamsDecl, ParamValues } from "../../src/core/tea.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { readDirBytes, readTranscript, teaRunOptions, tmpDir } from "../helpers.js";

const module = toTeaModule({
  accepts: { params: { rows: { type: "number", min: 1, max: 6, step: 1, default: 2 }, layout: { type: "select", options: ["wide", "tall"], default: "wide" } } },
  size: (p: ParamValues<ParamsDecl>) => (p["layout"] === "wide" ? { width: 60, height: 10 * Number(p["rows"]) } : { width: 24, height: 20 * Number(p["rows"]) }),
  draw: (...[d, , p]: [DrawTools, unknown, ParamValues<ParamsDecl>]) => [d.background("#fff4da"), d.rect(2, 2, d.width - 4, d.height - 4, { fill: p["rows"] === 2 ? "#246" : "#a42" })],
});

async function sizes(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const name of readDirBytes(dir).keys()) {
    if (!name.endsWith(".png")) continue;
    const image = await loadImage(join(dir, name));
    out.push(`${image.width}x${image.height}`);
  }
  return out;
}

test("a run's captures take the size its starting params give; two starts, two sizes", async () => {
  const wide = tmpDir();
  await teaRun(teaRunOptions(module, { outDir: wide }));
  assert.deepEqual(await sizes(wide), ["60x20"]);
  assert.match(readTranscript(wide), /^- logical size: 60x20 \(from the figure's size\(params\) at the starting params; a later param change does not resize\)$/mu);
  const tall = tmpDir();
  await teaRun(teaRunOptions(module, { outDir: tall, initialParams: { rows: 4, layout: "tall" } }));
  assert.deepEqual(await sizes(tall), ["24x80"]);
  assert.match(readTranscript(tall), /^- logical size: 24x80 \(from /mu);
});

test("a param input during the run changes the drawing and not the size", async () => {
  const dir = tmpDir();
  const result = await teaRun(teaRunOptions(module, { outDir: dir, inputs: [{ type: "param", name: "rows", value: 5 }, { type: "param", name: "layout", value: "tall" }] }));
  assert.deepEqual(result.errors, []);
  const all = await sizes(dir);
  assert.ok(all.length >= 2, `the param change drew a new image (${all.join(", ")})`);
  assert.deepEqual([...new Set(all)], ["60x20"]);
});
