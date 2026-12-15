// Testing mode's checks that decide on the CPU (chunk 3 of the scene core
// plan): the off-canvas fold under a moving camera, label overlap, missing
// glyphs and removed DrawTools members. The folding and message decisions are pure
// functions, tested directly; the recorder tests check they are wired.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import type { TextMeasurer } from "../../src/core/text/measure.js";
import { openTextMeasurer } from "../../src/device/open.js";
import { GlyphWatch } from "../../src/gpu/glyphs.js";
import { SketchUsageError } from "../../src/core/errors.js";
import { RemovedCallError } from "../../src/scene/errors.js";
import type { CallSite } from "../../src/scene/call-site.js";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import { offCanvasMessages } from "../../src/scene/recorder/off-canvas.js";
import type { OffLine } from "../../src/scene/recorder/off-canvas.js";
import { MAX_PAIRS, glyphMessage, newOverlaps, overlapMessage, placedRect, textRect } from "../../src/scene/recorder/text-checks.js";
import type { TextRect } from "../../src/scene/recorder/text-checks.js";
import { REPLACEMENTS } from "../../src/scene/errors.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

let text: TextMeasurer;
before(async () => {
  text = await openTextMeasurer();
});

const site = (line: string): CallSite => ({ line });
const box = (x0: number, y0: number): OffLine["box"] => ({ x0, y0, x1: x0 + 10, y1: y0 + 10 });
const off = (line: string, a: { what: string; moved: boolean; count?: number }): OffLine => ({ line, what: a.what, box: box(900, 10), count: a.count ?? 1, moved: a.moved });
const canvas = { width: 640, height: 400 };

test("off canvas: lines that stayed put warn one by one; lines that moved fold into one summary, grouped by file", () => {
  const out = offCanvasMessages([off("a.ts:1:2", { what: "rect", moved: false }), off("a.ts:5:3", { what: "circle", moved: true }), off("b.ts:7:1", { what: "path", moved: true, count: 3 })], { canvas, ticks: 90 });
  assert.equal(out.length, 2);
  assert.match(out[0] ?? "", /^rect lands entirely off the 640×400 canvas on every tick \(0–89\), the first at \(900,10\)–\(910,20\) .* \(at a\.ts:1:2\)$/);
  assert.equal(out[1], "2 lines draw only off the 640×400 canvas while moving, on every tick 0–89: lines 5:3 (circle) in a.ts; 7:1 (path) in b.ts; a camera that has not reached them, or a wrong sign (docs/draw-styles.md#style)");
});

test("off canvas: one moving line is told in the singular; a line with no known place says so; no lines, no warnings", () => {
  assert.deepEqual(offCanvasMessages([off("", { what: "rect", moved: true })], { canvas, ticks: 3 }), ["1 line draws only off the 640×400 canvas while moving, on every tick 0–2: line an unknown line (rect); a camera that has not reached it, or a wrong sign (docs/draw-styles.md#style)"]);
  assert.deepEqual(offCanvasMessages([], { canvas, ticks: 3 }), []);
});

test("off canvas, through the recorder: a drawing that moves joins the summary; one that never moves warns on its own", () => {
  const rec = new SceneRecorder({ width: 80, height: 60 }, { audit: true });
  for (let t = 0; t < 3; t++) {
    rec.record((d) => {
      return [
        d.rect(500, 10, 10, 10, { fill: "#000" }),
        d.group({ translate: [-5 * t, 0] }, d.rect(300, 10, 10, 10, { fill: "#000" })),
      ];
    });
  }
  const out = rec.offCanvasWarnings();
  assert.equal(out.length, 2);
  assert.match(out[0] ?? "", /^rect lands entirely off the 80×60 canvas on every tick \(0–2\), the first at \(500,10\)/);
  assert.match(out[1] ?? "", /^1 line draws only off the 80×60 canvas while moving, on every tick 0–2: line \d+:\d+ \(rect\) in test\/scene\/recorder\.checks\.test\.ts; a camera/);
});

test("off canvas, through the recorder: two lines drawing off the canvas at the same index on different ticks are told apart", () => {
  const rec = new SceneRecorder({ width: 80, height: 60 }, { audit: true });
  for (let t = 0; t < 2; t++) {
    // Tick 0 draws its first drawing from one line, tick 1 from another; neither line is off on every tick.
    rec.record((d) => (t === 0 ? d.rect(500, 10, 10, 10, { fill: "#000" }) : d.rect(600, 10, 10, 10, { fill: "#000" })));
  }
  assert.deepEqual(rec.offCanvasWarnings(), []);
});

const rect = (content: string, at: { x: number; y: number; w?: number; h?: number }): TextRect => {
  const [w, h] = [at.w ?? 30, at.h ?? 10];
  return { content, x: at.x, y: at.y, w, h, corners: [[at.x, at.y], [at.x + w, at.y], [at.x, at.y + h], [at.x + w, at.y + h]], site: site(`${content}.ts:1:1`) };
};

test("label overlap: a pair overlapping by more than 2 px is reported once, naming the later text first; touching, equal and blank texts are not", () => {
  const reported = new Set<string>();
  const texts = [rect("left", { x: 0, y: 0 }), rect("right", { x: 20, y: 4 }), rect("touch", { x: 49, y: 0 }), rect("left", { x: 5, y: 1 }), rect(" ", { x: 0, y: 0 })];
  const found = newOverlaps(texts, reported);
  assert.equal(found.length, 1);
  const [o] = found;
  assert.ok(o !== undefined && o !== "more");
  assert.equal(o.second.content, "right");
  assert.equal(overlapMessage(o), 'text "right" overlaps text "left" near (20, 4); move one, or place them with d.textBounds first; for text that floats over others on purpose (a tooltip, a hover hint), give it overlay: true');
  assert.deepEqual(newOverlaps(texts, reported), [], "each pair once per run");
});

test("label overlap: after 10 pairs in a run, one message says no more are reported, then nothing", () => {
  const reported = new Set<string>();
  const many = Array.from({ length: 12 }, (_, i) => [rect(`a${i}`, { x: i * 100, y: 0 }), rect(`b${i}`, { x: i * 100 + 5, y: 0 })]).flat();
  const found = newOverlaps(many, reported);
  assert.equal(found.length, MAX_PAIRS + 1);
  assert.equal(found.at(-1), "more");
  assert.equal(overlapMessage("more"), "text: more than 10 pairs of texts overlap; no more overlaps are reported this run");
  assert.deepEqual(newOverlaps(many, reported), []);
});

test("label overlap: a text's box is its bounds under the transform, trimmed above and below; a placement moves it", () => {
  const r = textRect("a", { bounds: { x: 0, y: 0, w: 20, h: 10, fontSize: 10 }, matrix: [2, 0, 0, 2, 5, 5], site: site("x") });
  assert.deepEqual([r.x, r.y, r.w, r.h].map((n) => Math.round(n * 100) / 100), [5, 7.4, 40, 15.2]);
  const p = placedRect(r, [0, 1, -1, 0, 100, 0]);
  assert.deepEqual([p.x, p.y, p.w, p.h].map((n) => Math.round(n * 100) / 100), [77.4, 5, 15.2, 40]);
});

function warningsOf(draw: (d: DrawTools) => Drawing, options?: { glyphMissing?: (char: string) => boolean }): readonly string[] {
  const rec = new SceneRecorder({ width: 200, height: 100 }, { audit: true, text, ...(options?.glyphMissing === undefined ? {} : { glyphMissing: options.glyphMissing }) });
  return rec.record(draw).warnings;
}

test("label overlap, through the recorder: top-level labels, labels inside a placed symbol where it lands, not mask artwork", () => {
  const plain = warningsOf((d) => {
    return [
      d.text("left", { x: 10, y: 20 }, { fontSize: 14 }),
      d.text("right", { x: 16, y: 22 }, { fontSize: 14 }),
    ];
  });
  assert.equal(plain.length, 1);
  assert.match(plain[0] ?? "", /^text "right" overlaps text "left" near \(\d+, \d+\); .* \(at test\/scene\/recorder\.checks\.test\.ts:\d+:\d+\)$/);
  const placed = warningsOf((d) => {
    const tag = d.symbol({ key: "tag", width: 60, height: 30 }, () => d.text("in a symbol", { x: 2, y: 2 }, { fontSize: 14 }));
    return [
      d.text("over it", { x: 105, y: 52 }, { fontSize: 14 }),
      d.use(tag, 100, 50),
      d.use(tag, 10, 10),
    ];
  });
  assert.equal(placed.length, 1, "the placement at (100, 50) overlaps; the one at (10, 10) does not");
  assert.match(placed[0] ?? "", /text "in a symbol" overlaps text "over it"/);
  assert.deepEqual(warningsOf((d) => d.mask(d.text("stencil", { x: 10, y: 20 }, { fontSize: 14 }), d.text("seen", { x: 12, y: 22 }, { fontSize: 14 }))), []);
});

test("label overlap: overlay text (a hover hint) is skipped, also with keepInside; the text under it still counts against other text", () => {
  const out = warningsOf((d) => {
    return [
      d.text("sign", { x: 10, y: 20 }, { fontSize: 14 }),
      d.text("hint", { x: 14, y: 22 }, { fontSize: 14, overlay: true }),
      d.text("tip", { x: 150, y: 22 }, { fontSize: 14, overlay: true, keepInside: true }),
      d.text("label", { x: 152, y: 24 }, { fontSize: 14 }),
      d.text("other", { x: 16, y: 24 }, { fontSize: 14 }),
    ];
  });
  assert.equal(out.length, 1);
  assert.match(out[0] ?? "", /^text "other" overlaps text "sign"/);
});

test("label overlap: a rotation inside a symbol undone by its placement leaves the label upright, not a box around a box (review probe)", () => {
  const r = textRect("a", { bounds: { x: 0, y: 0, w: 100, h: 10, fontSize: 10 }, matrix: [Math.SQRT1_2, Math.SQRT1_2, -Math.SQRT1_2, Math.SQRT1_2, 0, 0], site: site("x") });
  const back = placedRect(r, [Math.SQRT1_2, -Math.SQRT1_2, Math.SQRT1_2, Math.SQRT1_2, 0, 0]);
  assert.deepEqual([back.x, back.y, back.w, back.h].map((n) => Math.round(n * 100) / 100), [0, 1.2, 100, 7.6]);
  const out = warningsOf((d) => {
    const tag = d.symbol({ key: "tag", width: 200, height: 200 }, () => d.group({ rotate: 45 }, d.text("a long label in a turned symbol", { x: 0, y: 0 }, { fontSize: 14 })));
    return [
      d.group({ rotate: -45 }, d.use(tag, 0, 0)),
      d.text("below it", { x: 20, y: 30 }, { fontSize: 14 }),
    ];
  });
  assert.deepEqual(out, []);
});

test("missing glyph, through the recorder: once per font and character, naming the code point and the line", () => {
  const asked: string[] = [];
  const glyphMissing = (char: string): boolean => {
    asked.push(char);
    return char === "";
  };
  const rec = new SceneRecorder({ width: 200, height: 100 }, { audit: true, text, glyphMissing });
  const first = rec.record((d) => {
    return [
      d.text("a b", { x: 10, y: 20 }, { fontSize: 14 }),
      d.text("", { x: 10, y: 60 }, { fontSize: 14 }),
    ];
  }).warnings;
  assert.equal(first.length, 1);
  assert.match(first[0] ?? "", /^text: the font "normal .*" has no glyph for "" \(U\+E000\); it draws as an empty box or nothing. Choose a font with this glyph\. \(docs\/draw-text\.md#measuring-and-overlap\) \(at test\/scene\/recorder\.checks\.test\.ts:\d+:\d+\)$/);
  assert.ok(!asked.includes(" "), "spaces draw nothing by design and are not asked about");
  assert.equal(glyphMessage("\u{1F600}", { style: "italic", family: "serif" }), 'text: the font "italic serif" has no glyph for "\u{1F600}" (U+1F600); it draws as an empty box or nothing. Choose a font with this glyph.');
});

test("missing glyph: the glyph atlas's rasterizer tells a private-use character from a letter", () => {
  const watch = new GlyphWatch((size) => createCanvas(size.width, size.height).getContext("2d"));
  const font = { style: "normal", family: "sans-serif" };
  assert.equal(watch.missing("a", font), false);
  assert.equal(watch.missing("", font), true);
});

test("MIGRATION-HINT removed DrawTools calls fail with RemovedCallError naming the replacement", () => {
  const rec = new SceneRecorder({ width: 10, height: 10 });
  for (const call of Object.keys(REPLACEMENTS)) {
    const member = call.slice(2);
    assert.throws(
      () =>
        rec.record((d) => {
          const got: unknown = Reflect.get(d, member);
          if (typeof got === "function") Reflect.apply(got, d, []);
        }),
      (e: unknown) => e instanceof RemovedCallError && e instanceof SketchUsageError && e.call === call && e.replacement.length > 0 && e.message.includes(`${call} was removed: `) && /\(dapple docs, [a-z-]+(?:(?:, | and )[a-z-]+)*\)$/u.test(e.message),
      call,
    );
  }
});

test("effects.shader is checked at the call, on a group or a style, and copied", () => {
  const code = "fn shade(px: Pixel) -> vec3f { return px.color.rgb * inputs.k; }";
  const record = (draw: (d: DrawTools) => Drawing): ReturnType<SceneRecorder["record"]> => new SceneRecorder({ width: 40, height: 30 }).record(draw);
  const usage = (message: RegExp) => (e: unknown): boolean => e instanceof SketchUsageError && message.test(e.message);
  // @ts-expect-error -- a key ShaderEffect does not have
  assert.throws(() => record((d) => d.group({ effects: { shader: { code, uniforms: {} } } }, [])), usage(/effects.shader: no "uniforms" \(code, inputs\)/));
  assert.throws(() => record((d) => d.rect(0, 0, 4, 4, { fill: "#000", effects: { shader: { code: "@fragment fn shade(px: Pixel) -> vec3f { return vec3f(0.0); }" } } })), usage(/effects.shader.code line 1: `@fragment` is not allowed/));
  assert.throws(() => record((d) => d.group({ effects: { shader: { code, inputs: { k: Number.NaN } } } }, [])), usage(/effects.shader.inputs.k must be a finite number or 2–4/));
  assert.throws(() => record((d) => d.group({ effects: { shader: { code, inputs: { k: [1, 2, 3, 4, 5] } } } }, [])), usage(/inputs.k must be/));
  assert.throws(() => record((d) => d.group({ effects: { shader: { code, inputs: { k: 1e40 } } } }, [])), usage(/inputs.k must be/), "past f32's range");
  assert.throws(() => record((d) => d.group({ effects: { shader: { code, inputs: { k: Array.from<number>({ length: 3 }) } } } }, [])), usage(/inputs.k must be/), "holes");
  assert.throws(() => record((d) => d.group({ effects: { shader: { code, inputs: { loop: 1 } } } }, [])), usage(/"loop" is not a usable WGSL name/));
  assert.throws(() => record((d) => d.group({ effects: { shader: { code, inputs: Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`k${i}`, i])) } } }, [])), usage(/inputs has 17 values; the most is 16/));
  const inputs = { k: 0.5, tint: [1, 0.5, 0.25] };
  const rec = record((d) => d.group({ effects: { shader: { code, inputs } } }, d.rect(0, 0, 4, 4, { fill: "#000" })));
  inputs.k = 2;
  const group = rec.scene.children[0];
  assert.equal(group?.kind, "group");
  assert.deepEqual(group.kind === "group" ? group.effects?.shader : undefined, { code, inputs: { k: 0.5, tint: [1, 0.5, 0.25] } }, "copied at the call");
});
