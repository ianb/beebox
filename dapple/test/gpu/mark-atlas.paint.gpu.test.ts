// Paint bodies (plan:dapple-oil-paint-effects): one horizontal stroke on a transparent
// target, even pressure, fixed seed, checked by its pixels. Each check has a control that must
// fail it. The bristle goldens (mark-atlas.bristle.gpu.test.ts) hold the bristle-lines path.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { TestContext } from "node:test";
import type { BrushPreset, Drawing, DrawTools } from "../../src/core/tea.js";
import type { GpuHandle } from "../../src/device/open.js";
import type { Pixels } from "../../src/gpu/renderer.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { renderOnce } from "./render.js";

let gpu: GpuHandle | undefined;
before(async () => {
  gpu = await sharedGpu();
});

const SIZE = { width: 360, height: 100 };
/** The stroke: from x 30 to 330 along y 50, width 24. */
const Y = 50;
const HALF = 12;
const GRAY = "#808080";

async function stroke(t: TestContext, s: { brush: BrushPreset | "oil" | "acrylic" | "gouache" | "bristle"; color: string }): Promise<Pixels | undefined> {
  if (gpu === undefined) {
    t.skip("Dawn found no GPU adapter on this machine; paint bodies not checked");
    return undefined;
  }
  const { brush, color } = s;
  return renderOnce(gpu, { size: SIZE, draw: (d: DrawTools): Drawing => d.line(30, Y, 330, Y, { stroke: color, strokeWidth: 24, brush, gesture: { pressure: "even", seed: 11 } }) });
}

const at = (px: Pixels, [x, y]: readonly [number, number]): number[] => [...px.data.subarray((y * px.width + x) * 4, (y * px.width + x) * 4 + 4)];
const luma = (p: readonly number[]): number => 0.3 * (p[0] ?? 0) + 0.55 * (p[1] ?? 0) + 0.15 * (p[2] ?? 0);

/** Pixels in columns [x0, x1) and rows [y0, y1). */
function region(px: Pixels, r: { x0: number; x1: number; y0: number; y1: number }): number[][] {
  const out: number[][] = [];
  for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) out.push(at(px, [x, y]));
  return out;
}

/** The loaded body, away from both ends (20% to 50% of the length), across the inner 80% of the width. */
const BODY = { x0: 90, x1: 180, y0: Y - 9, y1: Y + 10 };

/** The share of body pixels at alpha 230 or more. Strips meet in faint seams (the prototype's too), down to about 234. */
function opaqueShare(px: Pixels): number {
  const ps = region(px, BODY);
  return ps.filter((p) => (p[3] ?? 0) >= 230).length / ps.length;
}

/** Mean luminance of the opaque pixels in rows [y0, y1) of the body's columns. */
function bandLuma(px: Pixels, rows: readonly [number, number]): number {
  const ps = region(px, { ...BODY, y0: rows[0], y1: rows[1] }).filter((p) => (p[3] ?? 0) >= 250);
  return ps.reduce((s, p) => s + luma(p), 0) / Math.max(1, ps.length);
}

/**
 * The rims' outer faces, the three outermost rows on each side: the top one faces the light, so it is
 * lighter than the middle; the bottom one faces away, so it is darker.
 */
function rimSteps(px: Pixels): { lit: number; shade: number } {
  const top = bandLuma(px, [Y - HALF - 1, Y - HALF + 2]);
  const mid = bandLuma(px, [Y - 4, Y + 5]);
  const bottom = bandLuma(px, [Y + HALF - 2, Y + HALF + 1]);
  return { lit: top - mid, shade: mid - bottom };
}

test("a paint body is opaque over its loaded length; bristle lines are not", async (t) => {
  const oil = await stroke(t, { brush: "oil", color: GRAY });
  const lines = await stroke(t, { brush: "bristle", color: GRAY });
  if (oil === undefined || lines === undefined) return;
  t.diagnostic(`opaque share: oil ${opaqueShare(oil).toFixed(4)}, bristle ${opaqueShare(lines).toFixed(4)}`);
  assert.ok(opaqueShare(oil) >= 0.99);
  assert.ok(opaqueShare(lines) < 0.99, "control: bristle lines let the ground through");
});

test("oil's rims catch the upper-left light: the top band is lighter than the middle, the bottom darker; gouache's are not", async (t) => {
  const oil = await stroke(t, { brush: "oil", color: GRAY });
  const gouache = await stroke(t, { brush: "gouache", color: GRAY });
  if (oil === undefined || gouache === undefined) return;
  const o = rimSteps(oil);
  const g = rimSteps(gouache);
  t.diagnostic(`oil lit ${o.lit.toFixed(1)} shade ${o.shade.toFixed(1)}; gouache lit ${g.lit.toFixed(1)} shade ${g.shade.toFixed(1)}`);
  assert.ok(o.lit >= 12 && o.shade >= 12);
  assert.ok(!(g.lit >= 12 && g.shade >= 12), "control: gouache has almost no relief");
});

test("the three presets differ: in most pixels, in their brightest highlight, and in how soon the paint runs out", async (t) => {
  const shots = await Promise.all((["oil", "acrylic", "gouache"] as const).map((brush) => stroke(t, { brush, color: "#a0a0a0" })));
  const [oil, acrylic, gouache] = shots;
  if (oil === undefined || acrylic === undefined || gouache === undefined) return;
  const all = { x0: 0, x1: SIZE.width, y0: 0, y1: SIZE.height };
  const differ = (a: Pixels, b: Pixels): number => {
    const pa = region(a, all);
    const pb = region(b, all);
    const covered = pa.filter((p, i) => (p[3] ?? 0) > 0 || (pb[i]?.[3] ?? 0) > 0);
    return pa.filter((p, i) => ((p[3] ?? 0) > 0 || (pb[i]?.[3] ?? 0) > 0) && p.some((c, k) => Math.abs(c - (pb[i]?.[k] ?? 0)) > 2)).length / covered.length;
  };
  const brightest = (px: Pixels): number => Math.max(...region(px, all).filter((p) => (p[3] ?? 0) >= 250).map(luma));
  // Coverage of the last third of the length.
  const tail = (px: Pixels): number => region(px, { x0: 230, x1: 330, y0: Y - HALF, y1: Y + HALF }).reduce((s, p) => s + (p[3] ?? 0), 0);
  t.diagnostic(`differ oil/acrylic ${differ(oil, acrylic).toFixed(3)}, oil/gouache ${differ(oil, gouache).toFixed(3)}, acrylic/gouache ${differ(acrylic, gouache).toFixed(3)}`);
  t.diagnostic(`brightest oil ${brightest(oil).toFixed(1)}, acrylic ${brightest(acrylic).toFixed(1)}, gouache ${brightest(gouache).toFixed(1)}; tail oil ${tail(oil)}, acrylic ${tail(acrylic)}`);
  for (const [a, b] of [[oil, acrylic], [oil, gouache], [acrylic, gouache]] as const) assert.ok(differ(a, b) > 0.2);
  assert.equal(differ(oil, oil), 0, "control: one preset against itself");
  assert.ok(brightest(oil) > brightest(acrylic) && brightest(acrylic) > brightest(gouache));
  assert.ok(tail(acrylic) < tail(oil));
});

/** A yellow `oil` stroke starting at (40, 50), over `under` (drawings drawn first), with pickup `pickup`. */
async function overPaint(t: TestContext, s: { under: (d: DrawTools) => Drawing; pickup: number; first?: boolean }): Promise<Pixels | undefined> {
  if (gpu === undefined) {
    t.skip("Dawn found no GPU adapter on this machine; pickup not checked");
    return undefined;
  }
  return renderOnce(gpu, {
    size: SIZE,
    draw: (d: DrawTools): Drawing => {
      const yellow = d.line(40, Y, 300, Y, { stroke: "#f0d040", strokeWidth: 24, brush: { preset: "oil", pickup: s.pickup }, gesture: { pressure: "even", seed: 11 } });
      return s.first === true ? [yellow, s.under(d)] : [s.under(d), yellow];
    },
  });
}

const slab = (color: string) => (d: DrawTools): Drawing => d.line(20, Y, 70, Y, { stroke: color, strokeWidth: 40, brush: "bristle", gesture: { pressure: "even", seed: 3 } });
/** Red under the start, then blue over it inside a clip that hides it all. */
const hiddenBlue = (d: DrawTools): Drawing => [slab("#d02020")(d), d.clip([[200, 0], [210, 0], [210, 5]], slab("#2040e0")(d))];

/** Mean green, blue and luminance over the yellow stroke's first width (x 44-64), inner rows. */
function startTint(px: Pixels): { green: number; blue: number; light: number } {
  const ps = region(px, { x0: 44, x1: 64, y0: Y - 8, y1: Y + 9 });
  const mean = (f: (p: number[]) => number): number => ps.reduce((s, p) => s + f(p), 0) / ps.length;
  return { green: mean((p) => p[1] ?? 0), blue: mean((p) => p[2] ?? 0), light: mean(luma) };
}

test("a paint body picks up the latest source under its start (a stroke hidden by a clip is not one), the same way every run", async (t) => {
  const picked = await overPaint(t, { under: hiddenBlue, pickup: 0.5 });
  const again = await overPaint(t, { under: hiddenBlue, pickup: 0.5 });
  const plain = await overPaint(t, { under: hiddenBlue, pickup: 0 });
  const black = await overPaint(t, { under: slab("#000000"), pickup: 0.5 });
  const blackPlain = await overPaint(t, { under: slab("#000000"), pickup: 0 });
  const alone = await overPaint(t, { under: () => null, pickup: 0.5 });
  const alonePlain = await overPaint(t, { under: () => null, pickup: 0 });
  if (picked === undefined || again === undefined || plain === undefined || black === undefined || blackPlain === undefined || alone === undefined || alonePlain === undefined) return;
  const [p, q, b, bq] = [startTint(picked), startTint(plain), startTint(black), startTint(blackPlain)];
  t.diagnostic(`green picked ${p.green.toFixed(1)}, plain ${q.green.toFixed(1)}; blue picked ${p.blue.toFixed(1)}, plain ${q.blue.toFixed(1)}; light black ${b.light.toFixed(1)}, plain ${bq.light.toFixed(1)}`);
  // Red (#d02020) pulls the yellow's green down and its blue no higher; the hidden blue (#2040e0) would raise blue.
  assert.ok(p.green < q.green - 10);
  assert.ok(p.blue <= q.blue + 1);
  assert.deepEqual(picked.data, again.data);
  assert.ok(b.light < bq.light - 10, "black is a color, not a miss");
  assert.deepEqual(alone.data, alonePlain.data, "control: nothing under the start, nothing picked up");
});
