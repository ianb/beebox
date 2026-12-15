// Symbols on the GPU, run by renderer.gpu.test.ts: placement replays the recording
// under the placement transform (R7), placement options, and `pixels` images.
import assert from "node:assert/strict";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import type { GpuHandle } from "../../src/device/open.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import { alphaAt, renderOnce, rgbaAt } from "./render.js";
import { matrixOf, mul } from "../../src/scene/mat.js";

function body(d: DrawTools): Drawing {
  return [
    d.rect(0, 0, 60, 40, { fill: "#cfe0ea", stroke: "#1d3557", strokeWidth: 2 }),
    d.circle(30, 20, 12, { fill: "rgba(230,57,70,0.8)" }),
    // Ink has no grain: a grainy brush would differ, its paper being the symbol's coordinates (R9).
    d.curve([[5, 35], [30, 8], [55, 35]], false, { stroke: "#2b2b2b", strokeWidth: 4, brush: "ink" }),
    d.group({ effects: { blur: 2 } }, d.rect(40, 5, 10, 10, { fill: "#000" })),
  ];
}

/**
 * Draft 2.6: a placement's device translation snaps to whole device pixels
 * (rotation and scale unchanged); a group does not snap. So a placement draws
 * what the body draws in a group moved by the snap, within one level (the same
 * numbers summed in raster space), and at a sub-pixel position it is not the
 * unsnapped group.
 */
export async function placementReplays(handle: GpuHandle): Promise<void> {
  const size = { width: 200, height: 120 };
  // An exact placement (no turn, a scale on the ladder) replays exactly; a turned or uneven one is resampled from its
  // canonical layer (gpu/turns.ts), so only its edges move, by under a device pixel.
  const cases = [
    { at: { translate: [30, 20] as const, scale: 2 }, within: 0 },
    { at: { translate: [30, 20] as const, scale: [2, 1] as const }, within: 255 },
    { at: { translate: [80, 10] as const, rotate: 0.4 * (180 / Math.PI) }, within: 255 },
    { at: { translate: [80.3, 10.7] as const }, within: 1 },
  ];
  for (const { at, within } of cases) {
    const m = mul(matrixOf(at), matrixOf({ translate: [5, 7] }));
    const snap: [number, number] = [Math.round(m[4]) - m[4], Math.round(m[5]) - m[5]];
    const placed = await renderOnce(handle, { size, draw: (d) => d.group(at, d.use(d.symbol({ key: "p", width: 60, height: 40 }, () => body(d)), 5, 7)) });
    const group = (shift: readonly [number, number]) => (d: DrawTools): Drawing => d.group({ translate: shift }, d.group(at, d.group({ translate: [5, 7] }, d.group({ isolate: true }, body(d)))));
    const snapped = await renderOnce(handle, { size, draw: group(snap) });
    const most = maxDiff(placed.data, snapped.data);
    assert.ok(most <= within, `placing under ${JSON.stringify(at)} draws what the body draws in a group at the snapped position, within ${within} (largest difference ${most})`);
    const far = farPixels(placed.data, snapped.data);
    assert.ok(far <= 0.02, `placing under ${JSON.stringify(at)}: ${(far * 100).toFixed(2)}% of pixels differ by more than 64`);
    if (snap[0] !== 0 || snap[1] !== 0) {
      const unsnapped = await renderOnce(handle, { size, draw: group([0, 0]) });
      assert.ok(maxDiff(placed.data, unsnapped.data) > 8, `under ${JSON.stringify(at)} the placement snaps and the group does not`);
    }
  }
}

/** The share of pixels with a channel more than 64 apart. */
function farPixels(a: Uint8Array, b: Uint8Array): number {
  let far = 0;
  for (let i = 0; i < a.length; i += 4) if ([0, 1, 2, 3].some((k) => Math.abs((a[i + k] ?? 0) - (b[i + k] ?? 0)) > 64)) far++;
  return far / (a.length / 4);
}

function maxDiff(a: Uint8Array, b: Uint8Array): number {
  let most = 0;
  for (const [i, x] of a.entries()) most = Math.max(most, Math.abs(x - (b[i] ?? 0)));
  return most;
}

export async function placeOptions(handle: GpuHandle): Promise<void> {
  const size = { width: 100, height: 40 };
  const square = (d: DrawTools): ReturnType<DrawTools["symbol"]> => d.symbol({ key: "sq", width: 20, height: 20 }, () => d.rect(0, 0, 20, 20, { fill: "#ff0000" }));
  const faded = await renderOnce(handle, { size, draw: (d) => d.use(square(d), 10, 10, { opacity: 0.5 }) });
  assert.ok(Math.abs(alphaAt(faded, [20, 20]) - 128) <= 1, "opacity applies to the placed layer");
  const erased = await renderOnce(handle, { size, draw: (d) => {
    return [
      d.rect(0, 0, 100, 40, { fill: "#0000ff" }),
      d.use(square(d), 40, 10, { erase: true }),
    ];
  } });
  assert.equal(alphaAt(erased, [50, 20]), 0, "erase removes the target under the symbol");
  const multiplied = await renderOnce(handle, { size, draw: (d) => {
    return [
      d.rect(0, 0, 100, 40, { fill: "#ffff00" }),
      d.use(square(d), 40, 10, { blend: "multiply" }),
    ];
  } });
  assert.deepEqual(rgbaAt(multiplied, [50, 20]), [255, 0, 0, 255], "yellow × red is red");
  // A tint moves the colors toward its color by its alpha and keeps the symbol's alpha: through kept tiles and through an image's layer.
  const tinted = await renderOnce(handle, { size, draw: (d) => [
    d.use(square(d), 10, 10, { tint: "rgba(0, 0, 255, 0.25)" }),
    d.use(square(d), 40, 10, { tint: "#0000ff", opacity: 0.5 }),
    d.group({ scale: 10 }, d.use(d.pixels({ key: "red", width: 2, height: 2 }, (im) => im.data.set([255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255])), 7, 1, { tint: "rgba(0, 0, 255, 0.5)" })),
  ] });
  // rgbaAt reads premultiplied bytes.
  for (const [x, want] of [[20, [191, 0, 64, 255]], [50, [0, 0, 128, 128]], [80, [128, 0, 128, 255]]] as const) {
    const got = rgbaAt(tinted, [x, 20]);
    assert.ok(got.every((c, i) => Math.abs(c - (want[i] ?? 0)) <= 1), `tint at x=${x}: ${got.join(",")}, want ${want.join(",")}`);
  }
}

/** `background` inside a symbol fills the symbol's box under the placement, not the canvas. */
export async function symbolBackground(handle: GpuHandle): Promise<void> {
  const px = await renderOnce(handle, { size: { width: 100, height: 100 }, draw: (d) => d.group({ rotate: 0 }, d.use(d.symbol({ key: "bg", width: 20, height: 20 }, () => d.background("#ff0000")), 40, 0)) });
  assert.deepEqual(rgbaAt(px, [50, 10]), [255, 0, 0, 255]);
  assert.equal(alphaAt(px, [10, 50]), 0, "outside the symbol's box nothing is painted");
  assert.equal(alphaAt(px, [61, 10]), 0);
  // A gradient background follows the placement: local x 0..20 runs black to white across canvas x 40..60.
  const ramp = await renderOnce(handle, { size: { width: 100, height: 100 }, draw: (d) => d.use(d.symbol({ key: "bg-ramp", width: 20, height: 20 }, () => d.background(d.linearGradient(0, 0, 20, 0, [[0, "#000000"], [1, "#ffffff"]]))), 40, 0) });
  const [left] = rgbaAt(ramp, [42, 10]), [right] = rgbaAt(ramp, [57, 10]);
  assert.ok((left ?? 255) < 60 && (right ?? 0) > 190, `gradient runs across the placed box: ${String(left)} at x=42, ${String(right)} at x=57`);
}

export async function pixelImages(handle: GpuHandle): Promise<void> {
  const size = { width: 60, height: 20 };
  const px = await renderOnce(handle, { size, draw: (d) => {
    const image = d.pixels({ key: "ramp", width: 2, height: 1 }, (im) => {
      im.data.set([0, 0, 0, 255, 255, 255, 255, 255]);
    });
    return d.group({ scale: 20 }, d.use(image, 0, 0));
  } });
  const r = (x: number): number => rgbaAt(px, [x, 10])[0] ?? 0;
  assert.equal(r(2), 0, "the first pixel's own color near its left edge");
  assert.equal(r(38), 255);
  assert.ok(Math.abs(r(20) - 128) <= 8, `sampled smoothly between pixels (got ${r(20)})`);
  assert.ok(r(15) < r(20) && r(20) < r(25), "bilinear: a ramp between the two pixel centers");
  assert.equal(alphaAt(px, [45, 10]), 0, "nothing outside the image");
}

/** Ink that reaches well past its outline: a wide stroke, brush marks that scatter and spread, a glow, a shadow, a blurred group, and a part at negative coordinates. */
function spill(d: DrawTools): Drawing {
  return [
    d.rect(70, 40, 30, 20, { stroke: "#1d3557", strokeWidth: 14, strokeLinejoin: "round" }),
    d.line(20, 20, 60, 90, { stroke: "#2a9d8f", strokeWidth: 10, brush: { preset: "pencil", grain: 0 }, gesture: { wobble: 3, seed: 2 } }),
    d.curve([[120, 20], [150, 60], [130, 100]], false, { stroke: "#e76f51", strokeWidth: 12, brush: { preset: "bristle", spread: 1 }, gesture: { seed: 4 } }),
    d.line(40, 110, 140, 110, { stroke: "#6d597a", strokeWidth: 8, brush: { kind: "stamp", opacity: 1, grain: 0, tip: "hard", spacing: 0.3, flow: 1, sizeByPressure: 0, opacityByPressure: 0, scatter: 8, sizeJitter: 0.5 } }),
    d.circle(170, 50, 8, { fill: "#f4a261", effects: { glow: { blur: 12, color: "#e9c46a", strength: 2 } } }),
    d.circle(90, 80, 6, { fill: "#264653", effects: { shadow: { x: 10, y: 14, blur: 4, color: "rgba(0,0,0,0.6)" } } }),
    d.group({ effects: { blur: 5 } }, d.rect(-10, -10, 25, 25, { fill: "#457b9d" })),
    // Squashed across: the brush's round tip keeps its width in the transformed space.
    d.group({ translate: [-40, 60], scale: [0.15, 6] }, d.line(0, 0, 0, 4, { stroke: "#9d0208", strokeWidth: 12, brush: "ink" })),
  ];
}

/**
 * A symbol's size never clips. Disable canvas-fixed graphite grain so
 * the placements sample the same tone. A self-sizing symbol and one declared 1×1 both draw what the drawing
 * draws in a group, and the self-sizing one's box holds every painted pixel.
 */
export async function symbolSpill(handle: GpuHandle): Promise<void> {
  const size = { width: 260, height: 150 };
  // A multiple of 4: a large glow or blur is drawn on a grid anchored in the symbol's raster (fx.ts `blurFx`), which
  // lines up with the canvas's only when the placement moves it by whole grid cells.
  const at = { translate: [56, 16] as const };
  const direct = await renderOnce(handle, { size, draw: (d) => d.group(at, d.group({ isolate: true }, spill(d))) });
  let box = { x: 0, y: 0, width: 0, height: 0 };
  const auto = await renderOnce(handle, { size, draw: (d) => {
    const pic = d.symbol({ key: "spill" }, () => spill(d));
    box = { x: pic.x, y: pic.y, width: pic.width, height: pic.height };
    return d.group(at, d.use(pic, 0, 0));
  } });
  const tiny = await renderOnce(handle, { size, draw: (d) => d.group(at, d.use(d.symbol({ key: "spill-1", width: 1, height: 1 }, () => spill(d)), 0, 0)) });
  assert.ok(maxDiff(direct.data, auto.data) <= 1, `a self-sizing symbol draws what its drawing draws (largest difference ${maxDiff(direct.data, auto.data)})`);
  assert.ok(maxDiff(direct.data, tiny.data) <= 1, `a 1×1 symbol draws all of its drawing (largest difference ${maxDiff(direct.data, tiny.data)})`);
  const x0 = at.translate[0] + box.x, y0 = at.translate[1] + box.y;
  const outside: string[] = [];
  for (let y = 0; y < size.height; y++) for (let x = 0; x < size.width; x++) {
    const inside = x >= x0 && x < x0 + box.width && y >= y0 && y < y0 + box.height;
    if (!inside && alphaAt(auto, [x, y]) > 0) outside.push(`(${x}, ${y})`);
  }
  assert.deepEqual(outside.slice(0, 5), [], `the self-sizing box ${JSON.stringify(box)} holds every painted pixel`);
  assert.ok(box.x < -40 && box.y < -10, "the box reaches the squashed line and the blurred square at negative coordinates");
}

/** `multiply` scales each color channel of the placed symbol by its color, by the color's alpha, and keeps one instanced draw. */
export async function placeMultiply(handle: GpuHandle): Promise<void> {
  const size = { width: 120, height: 40 };
  const white = (d: DrawTools, fill: string): ReturnType<DrawTools["symbol"]> => d.symbol({ key: `w-${fill}`, width: 20, height: 20 }, () => d.rect(0, 0, 20, 20, { fill }));
  const ramp = (d: DrawTools): Drawing => d.rect(90, 0, 30, 40, { fill: d.linearGradient(90, 0, 120, 0, [[0, "#000000"], [1, "#ffffff"]]) });
  const px = await renderOnce(handle, { size, draw: (d) => [
    d.use(white(d, "#ffffff"), 0, 0, { multiply: "#ff8000" }),
    d.use(white(d, "#ffffff"), 0, 20, { multiply: "rgba(255,128,0,0.5)" }),
    d.use(white(d, "rgba(255,255,255,0.5)"), 30, 0, { multiply: "#ff8000" }),
    d.group({ translate: [40, 20], rotate: 0.3 * (180 / Math.PI) }, d.use(white(d, "#ffffff"), 0, 0, { multiply: "#ff8000" })),
    d.group({ scale: 10 }, d.use(d.pixels({ key: "white", width: 2, height: 2 }, (im) => im.data.fill(255)), 6, 0, { multiply: "#ff8000" })),
    ramp(d),
  ] });
  // rgbaAt reads premultiplied bytes.
  const cases = [[[10, 10], [255, 128, 0, 255], "full"], [[10, 30], [255, 191, 128, 255], "half alpha: half way"], [[40, 10], [128, 64, 0, 128], "alpha kept"], [[47, 30], [255, 128, 0, 255], "warped"], [[70, 10], [255, 128, 0, 255], "pixels"]] as const;
  for (const [at, want, what] of cases) {
    const got = rgbaAt(px, at);
    assert.ok(got.every((c, i) => Math.abs(c - (want[i] ?? 0)) <= 1), `multiply, ${what}: ${got.join(",")}, want ${want.join(",")}`);
  }
  const plain = await renderOnce(handle, { size, draw: (d) => ramp(d) });
  for (const x of [92, 105, 118]) assert.deepEqual(rgbaAt(px, [x, 20]), rgbaAt(plain, [x, 20]), `a gradient in the same job keeps its gradient at x=${x}`);
  // One run of 100 placements of one symbol, alternating colors and none, stays one instanced draw.
  const COLORS = ["#ff0000", "#00ff00", "#0000ff", undefined] as const;
  const grid = { width: 200, height: 100 };
  const run = async (multiply: boolean): Promise<{ draws: number; pixels: Awaited<ReturnType<typeof renderOnce>> }> => {
    // The tile path's batching of placements (the mesh path draws each placement in its own range, plan Track 4).
    const renderer = new GpuRenderer(handle, { meshes: false });
    try {
      const scene = new SceneRecorder(grid).record((d) => Array.from({ length: 100 }, (_, i) => {
        const color = COLORS[i % 4];
        return d.use(white(d, "#ffffff"), (i % 10) * 20, Math.floor(i / 10) * 10, multiply && color !== undefined ? { multiply: color } : {});
      })).scene;
      const pixels = await renderer.render(scene, 1);
      return { draws: renderer.stats.draws, pixels };
    } finally {
      renderer.destroy();
    }
  };
  const [mixed, control] = [await run(true), await run(false)];
  assert.ok(control.draws <= 2, `100 plain placements are one instanced draw: ${control.draws}`);
  assert.equal(mixed.draws, control.draws, "multiply colors do not break the batch");
  // The last row, placements 90 to 93, cycles blue, none, red, green.
  for (const [i, want] of [[0, [0, 0, 255]], [1, [255, 255, 255]], [2, [255, 0, 0]], [3, [0, 255, 0]]] as const) {
    assert.deepEqual(rgbaAt(mixed.pixels, [i * 20 + 15, 95]).slice(0, 3), want, `placement ${90 + i}`);
  }
}
