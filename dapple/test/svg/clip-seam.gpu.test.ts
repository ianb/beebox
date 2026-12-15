// The seam a clipped layer prevents (src/svg/lower.ts, `#clip`), drawn by
// Chrome (`cli raster`: src/svg/raster.ts, in software): white drawn over
// black, both cut by one clip whose edge crosses pixels, must leave no black
// at the edge. Chrome cuts each child of a plain clipped <g> on its own, so
// without the layer a quarter of the black shows there. A GPU test file only
// so that it runs alone: it starts a Chrome. EXPERIMENTS.md, "SVG clipped
// layers and the compositor".
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import Sharp from "sharp";
import type { Ctx2D } from "../../src/core/ctx2d.js";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import { openTextMeasurer } from "../../src/device/open.js";
import { findChrome } from "../../src/headless/perf/chrome.js";
import { colorsFrom } from "../../src/scene/colors.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import { lowerScene } from "../../src/svg/lower.js";
import { rasterSvgs } from "../../src/svg/raster.js";
import { serializeSvg } from "../../src/svg/serialize.js";

// eslint-disable-next-line no-restricted-syntax -- structural-context boundary: SKRSContext2D is a superset of Ctx2D, as in src/device/open.ts
const colors = colorsFrom(createCanvas(1, 1).getContext("2d") as unknown as Ctx2D);

async function svgOf(draw: (d: DrawTools) => Drawing): Promise<string> {
  const rec = new SceneRecorder({ width: 100, height: 80 }, { colors, text: await openTextMeasurer() });
  return serializeSvg(lowerScene(rec.record(draw).scene, { colors, png: () => "data:image/png;base64," }).root);
}

/** The Chrome to draw with, or why there is none. */
function chrome(): { binary: string } | { missing: string } {
  try {
    return { binary: findChrome() };
  } catch (error) {
    return { missing: error instanceof Error ? error.message : String(error) };
  }
}
const found = chrome();

/** White over black inside `clip`, on white: all white, unless the black shows at the clip's edge. */
const covered = (clip: Parameters<DrawTools["clip"]>[0]) => (d: DrawTools): Drawing => [
  d.rect(0, 0, 100, 80, { fill: "#fff" }),
  d.clip(clip, [d.rect(0, 0, 100, 80, { fill: "#000" }), d.rect(0, 0, 100, 80, { fill: "#fff" })]),
];

const CLIPS: Record<string, Parameters<DrawTools["clip"]>[0]> = {
  // A diagonal, a box between pixels, and a curve.
  triangle: [[7.3, 5.1], [93.6, 17.4], [31.2, 74.8]],
  box: "M10.5 8.3H81.2V69.6H10.5Z",
  curve: "M50 6C80 6 94 24 94 40C94 60 76 74 50 74C22 74 6 58 6 40C6 22 20 6 50 6Z",
};

test("Chrome shows no seam at a clipped layer's edge, and shows one when the layer is taken away", { skip: "missing" in found ? found.missing : false }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "dapple-seam-"));
  try {
    const files: string[] = [];
    for (const [name, clip] of Object.entries(CLIPS)) {
      const text = await svgOf(covered(clip));
      assert.ok(text.includes(' opacity="0.9999"'), "the clip is a layer");
      const plain = text.replace(' opacity="0.9999"', "");
      for (const [kind, body] of [["layer", text], ["plain", plain]] as const) {
        const file = join(dir, `${name}-${kind}.svg`);
        writeFileSync(file, body);
        files.push(file);
      }
    }
    const drawn = await rasterSvgs(files, 1);
    /** The darkest channel value in the picture: 255 when nothing shows through. */
    const darkest = async (file: string): Promise<number> => {
      const data = await Sharp(file).removeAlpha().raw().toBuffer();
      return data.reduce((m, v) => Math.min(m, v), 255);
    };
    for (const name of Object.keys(CLIPS)) {
      const png = (kind: string): string => drawn.find((f) => f.file.endsWith(`${name}-${kind}.svg.png`))?.file ?? "";
      assert.ok(await darkest(png("layer")) >= 253, `${name}: the layer leaves no seam`);
      // The check itself: this Chrome does show the seam the layer is for (a quarter of black is 191).
      assert.ok(await darkest(png("plain")) <= 215, `${name}: without the layer the black shows at the edge`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
