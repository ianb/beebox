import assert from "node:assert/strict";
import { test } from "node:test";
import Sharp from "sharp";
import { BLEND_MODES } from "../../src/core/compose.js";
import { BRUSH_PRESETS } from "../../src/core/brush/presets.js";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import { node2d, openTextMeasurer } from "../../src/device/open.js";
import { encodePng } from "../../src/headless/recorder/capture.js";
import { colorsFrom } from "../../src/scene/colors.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import { blendCss, brushFeature, coverage, unsupportedKinds } from "../../src/svg/coverage.js";
import { lowerScene } from "../../src/svg/lower.js";
import { serializeSvg } from "../../src/svg/serialize.js";
import { loadFacts } from "../docs/facts-base.js";
import { indexLine, table, topic } from "../docs/svg-topic.js";
import { memberNames, read } from "../docs/tea-members.js";

test("the published table covers the drawing types and the manifest verdicts", () => {
  const rows = new Set(coverage.map(r => r.feature));
  assert.equal(rows.size, coverage.length);
  const check = (key: string) => assert.ok(rows.has(key), key);
  // Check the declarations at test time too. 'satisfies' in coverage.ts
  // catches additions at compile time even if the declarations move.
  for (const path of ["src/scene/nodes.ts", "src/core/paint.ts", "src/core/brush/types.ts"]) {
    for (const m of read(path).matchAll(/readonly kind: "([^"]+)"/gu)) {
      const key = m[1] ?? "";
      if (path.endsWith("/types.ts")) {
        if (key === "smear") { check("brush.wet"); check("brush.smudge"); }
        else check("brush." + key);
      } else check(key);
    }
  }
  const members = (file: string, name: string) => {
    const body = read(file).split("export interface " + name + " ")[1]?.split("\n}")[0];
    assert.ok(body, name);
    return memberNames(body);
  };
  for (const key of members("src/core/compose.ts", "Effects")) check("effects." + key);
  for (const name of ["Style", "AtOptions", "ClipOptions", "GroupOptions", "FontFaceOptions", "TextOptions", "UseOptions"]) {
    for (const key of members("src/core/paint.ts", name)) {
      if (!["blend", "effects", "brush", "hitPad", "overlay"].includes(key)) check(key);
    }
  }
  for (const b of Object.values(BRUSH_PRESETS)) check("brush." + brushFeature(b));
  for (const mode of BLEND_MODES) {
    check("blend." + mode);
    if (mode !== "normal") assert.ok(blendCss(mode), mode);
  }
  assert.deepEqual(unsupportedKinds.toSorted(), ["bristle", "lighting", "shader", "smudge", "wet"]);
  assert.equal(loadFacts().find(f => f.id === "svg-coverage")?.text.trim(), table);
  assert.equal(read("docs/svg.md"), topic());
  assert.ok(read("docs/start.md").includes(indexLine));
});

async function render(draw: (d: DrawTools) => Drawing) {
  const colors = colorsFrom(await node2d());
  const rec = new SceneRecorder({ width: 120, height: 60 }, { colors, text: await openTextMeasurer() });
  const { scene } = rec.record(draw);
  const svg = lowerScene(scene, { colors, png: v => "data:image/png;base64," + encodePng({ ...v, data: new Uint8ClampedArray(v.data) }).toString("base64") });
  const xml = serializeSvg(svg.root);
  const pixels = await Sharp(Buffer.from(xml)).ensureAlpha().raw().toBuffer();
  const pixel = (x: number, y: number) => [...pixels.subarray((y * 120 + x) * 4, (y * 120 + x + 1) * 4)];
  return { xml, pixel, omitted: svg.unsupportedKinds };
}

test("erase cuts through plain transforms and clips, stops at isolation and leaves later paint alone", async () => {
  const { pixel, omitted } = await render(d => [
    d.background("blue"),
    d.group({ translate: [10, 0] }, [
      d.rect(0, 0, 30, 60, { fill: "red" }),
      d.clip("M10 0H50V60H10Z", d.rect(0, 0, 100, 60, { fill: "white", erase: true })),
      d.rect(20, 0, 10, 60, { fill: "lime" }),
    ]),
    d.group({ isolate: true }, [
      d.rect(70, 0, 30, 60, { fill: "red" }),
      d.rect(80, 0, 20, 60, { fill: "white", erase: true }),
    ]),
    d.rect(100, 0, 20, 60, { fill: "rgba(255,0,0,.5)", erase: true }),
  ]);
  assert.deepEqual(omitted, []);
  assert.deepEqual(pixel(15, 30), [255, 0, 0, 255]);
  assert.equal(pixel(25, 30)[3], 0);
  assert.deepEqual(pixel(35, 30), [0, 255, 0, 255]);
  assert.equal(pixel(55, 30)[3], 0);
  assert.deepEqual(pixel(90, 30), [0, 0, 255, 255]);
  assert.ok(Math.abs((pixel(110, 30)[3] ?? 0) - 128) <= 1);
});

test("symbol, placement and text erasers use alpha in the correct target", async () => {
  const { xml, pixel } = await render(d => {
    const symbol = d.symbol({ key: "cut" }, () => [
      d.rect(0, 0, 30, 40, { fill: "red" }), d.rect(0, 0, 10, 40, { fill: "blue", erase: true }),
    ]);
    return [d.background("lime"), d.use(symbol, 10, 0), d.use(symbol, 50, 0, { erase: true }),
      d.text("X", { x: 90, y: 0 }, { erase: true, fontSize: 30 })];
  });
  assert.deepEqual(pixel(15, 20), [0, 255, 0, 255]);
  assert.deepEqual(pixel(25, 20), [255, 0, 0, 255]);
  assert.equal(pixel(55, 20)[3], 255);
  assert.equal(pixel(65, 20)[3], 0);
  assert.match(xml, /<mask[^>]*>[\s\S]*?<text[\s\S]*?<\/mask>/u);
});

test("every blend has a CSS spelling and a filtered group composites once", async () => {
  const { xml, omitted } = await render(d => BLEND_MODES.map(blend =>
    d.group({ blend, opacity: 0.6, effects: {
      invert: 0.2, sepia: 0.6, grayscale: 0.1, contrast: 2, brightness: 1.1, saturation: 0.5, hue: 20,
      blur: 2, glow: { blur: 1, color: "red", strength: 1.5 }, shadow: { x: -7, y: 2, color: "blue" },
    } }, d.rect(0, 0, 10, 10, { fill: "red" }))));
  assert.deepEqual(omitted, []);
  for (const mode of BLEND_MODES) {
    const css = blendCss(mode);
    if (css) assert.ok(xml.includes("mix-blend-mode:" + css));
  }
  assert.equal(blendCss("add"), "plus-lighter");
  assert.equal(xml.match(/<filter /gu)?.length, 1);
  assert.match(xml, /hueRotate.*\s+<feColorMatrix type="saturate"/u);
  assert.match(xml, /exponent="1.5"/u);
  assert.match(xml, /feMergeNode in="glow".*\s+<feMergeNode in="shadow".*\s+<feMergeNode in="blur"/u);
  assert.match(xml, /opacity="0.6" filter="[^"]+" style="isolation:isolate;mix-blend-mode:screen"/u);
});

test("wash, hatching and paper keep coverage at the origin and leave transparent space", async () => {
  const { xml, pixel, omitted } = await render(d => d.group({ effects: {
    wash: { bleed: 1 }, hatching: { amount: 1, color: "red" }, paper: 0.5,
  } }, d.rect(0, 0, 80, 60, { fill: "#123" })));
  assert.deepEqual(omitted, []);
  assert.match(xml, /feDisplacementMap/u);
  assert.equal(xml.match(/<feTile /gu)?.length, 2);
  assert.equal(pixel(100, 10)[3], 0);
  const row = Array.from({ length: 50 }, (_, i) => pixel(10 + i, 30));
  assert.ok(row.every(c => c[3] === 255));
  assert.ok(row.some(c => (c[0] ?? 0) > 180));
  assert.ok(row.some(c => (c[0] ?? 255) < 120));
});

test("pressure changes the ink silhouette and flow and grain affect a stamp", async () => {
  const { xml, pixel, omitted } = await render(d => [
    d.line(10, 12, 110, 12, { brush: { preset: "ink", opacity: 0.5 }, stroke: "red", strokeWidth: 16 }),
    d.line(10, 40, 110, 40, { brush: { preset: "pencil", flow: 0.4 }, stroke: "black", strokeWidth: 10 }),
  ]);
  assert.deepEqual(omitted, []);
  assert.match(xml, /<path d="M/u);
  assert.match(xml, /<pattern /u);
  assert.match(xml, /<circle .*opacity="0.4"/u);
  assert.equal(pixel(10, 17)[3], 0);
  assert.ok(Math.abs((pixel(60, 17)[3] ?? 0) - 128) <= 1);
  assert.ok(Array.from({ length: 50 }, (_, x) => pixel(x + 35, 40)[3] ?? 0).some(alpha => alpha > 0 && alpha < 240));
});

test("shader and lighting keep the rest of the layer and give distinct verdicts", async () => {
  const { xml, omitted } = await render(d => d.group({ lighting: {}, effects: {
    shader: { code: "fn shade(px: Pixel) -> vec3f { return px.color.rgb; }" }, blur: 1,
  } }, d.rect(0, 0, 20, 20, { fill: "red" })));
  assert.deepEqual(omitted.toSorted(), ["lighting", "shader"]);
  assert.match(xml, /feGaussianBlur/u);
});

test("SVG keeps marker translucent and wash soft even with a grain override", async () => {
  const { xml, pixel, omitted } = await render(d => [
    d.line(15, 12, 105, 12, { brush: { preset: "marker", grain: 1 }, stroke: "blue", strokeWidth: 12 }),
    d.line(15, 40, 105, 40, { brush: { preset: "wash", grain: 1 }, stroke: "blue", strokeWidth: 26, gesture: { pressure: "even" } }),
  ]);
  assert.deepEqual(omitted, []);
  assert.doesNotMatch(xml, /<pattern /u);
  const alpha = (y: number) => pixel(60, y)[3] ?? 0;
  assert.ok(Math.abs(alpha(12) - 158) <= 2);
  assert.ok(alpha(40) > 90 && alpha(40) <= 104);
  assert.ok(alpha(51) > 0 && alpha(51) < alpha(40));
  assert.equal(alpha(54), 0);
});
