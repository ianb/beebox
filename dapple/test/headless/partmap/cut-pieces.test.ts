// cli partmap: a part map read into pieces, outlines and a rig, from synthetic pictures.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { Canvas, loadImage, Path2D } from "@napi-rs/canvas";
import type { SKRSContext2D } from "@napi-rs/canvas";
import type { PathCommand } from "../../../src/core/paint.js";
import { partmap, summary } from "../../../src/headless/partmap/cut-pieces.js";
import { absorbSpecks } from "../../../src/headless/partmap/pixels.js";
import type { PartmapResult } from "../../../src/headless/partmap/cut-pieces.js";

type Draw = (ctx: SKRSContext2D) => void;
type Labels = Record<string, { color: string; parent?: string }>;

interface Made {
  readonly dir: string;
  readonly image: string;
  readonly map: string;
  readonly labels: string;
}

function png(...args: [size: [number, number], draw: Draw]): Buffer {
  const [[w, h], draw] = args;
  const canvas = new Canvas(w, h);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  draw(ctx);
  return canvas.encodeSync("png");
}

/** A temp directory with a picture, its map and a labels file. */
function fixture(...args: [size: [number, number], parts: { image: Draw; map: Draw; labels: Labels | string }]): Made {
  const [size, { image, map, labels }] = args;
  const dir = mkdtempSync(join(tmpdir(), "dapple-partmap-"));
  writeFileSync(join(dir, "image.png"), png(size, image));
  writeFileSync(join(dir, "map.png"), png(size, map));
  writeFileSync(join(dir, "labels.json"), typeof labels === "string" ? labels : JSON.stringify(labels));
  return { dir, image: join(dir, "image.png"), map: join(dir, "map.png"), labels: join(dir, "labels.json") };
}

const run = (m: Made, extra?: { tolerance?: number; minArea?: number }): Promise<PartmapResult> =>
  partmap({ image: m.image, map: m.map, labels: m.labels, out: join(m.dir, "out"), ...extra });

const rects = (rs: readonly [string, number, number, number, number][]): Draw => (ctx) => {
  for (const [color, x, y, w, h] of rs) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
};

const BODY_ARM: Labels = { body: { color: "#0000ff" }, arm: { color: "#ff0000" } };

interface Data {
  PARTS: Record<string, { path: PathCommand[]; color: string; box: { x: number; y: number; w: number; h: number }; area: number }>;
  RIG?: { id: string; parent: string | null; pivot: [number, number]; width: number }[];
}
const load = async (m: Made): Promise<Data> => {
  const data: Data = await import(pathToFileURL(join(m.dir, "out", "partmap-data.ts")).href);
  return data;
};

/** How many pixels a path fills with the nonzero rule. */
function filledPixels(...args: [path: readonly PathCommand[], size: [number, number]]): number {
  const [path, [w, h]] = args;
  const canvas = new Canvas(w, h);
  const ctx = canvas.getContext("2d");
  const p = new Path2D();
  for (const c of path) {
    if (c[0] === "move") p.moveTo(c[1], c[2]);
    else if (c[0] === "line") p.lineTo(c[1], c[2]);
    else if (c[0] === "bezier") p.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]);
    else if (c[0] === "close") p.closePath();
  }
  ctx.fillStyle = "#000";
  ctx.fill(p, "nonzero");
  const data = ctx.getImageData(0, 0, w, h).data;
  let n = 0;
  for (let i = 3; i < data.length; i += 4) if ((data[i] ?? 0) > 127) n++;
  return n;
}

const FIGURE = {
  image: rects([["#c08060", 60, 40, 80, 120], ["#d0a080", 140, 70, 40, 20]]),
  map: rects([["#0000ff", 60, 40, 80, 120], ["#ff0000", 140, 70, 40, 20]]),
};

test("a two-part figure: pieces, colors, and a pivot at the joint when the arm names its parent", async () => {
  const m = fixture([200, 200], { ...FIGURE, labels: { body: { color: "#0000ff" }, arm: { color: "#ff0000", parent: "body" } } });
  const r = await run(m);
  assert.equal(r.overlap, 1);
  assert.equal(r.unknown, 0);
  assert.deepEqual(r.parts.map((p) => [p.id, p.pixels, p.components, p.holes]), [["body", 9600, 1, 0], ["arm", 800, 1, 0]]);
  const data = await load(m);
  assert.deepEqual(data.PARTS["arm"]?.box, { x: 140, y: 70, w: 40, h: 20 });
  assert.equal(data.PARTS["arm"]?.color, "#d0a080");
  assert.equal(data.PARTS["body"]?.color, "#c08060");
  const arm = data.RIG?.find((p) => p.id === "arm");
  assert.equal(arm?.parent, "body");
  assert.ok(Math.abs((arm?.pivot[0] ?? 0) - 141) <= 1 && Math.abs((arm?.pivot[1] ?? 0) - 80) <= 1, `pivot ${JSON.stringify(arm?.pivot)}`);
  // The arm is 20 px tall where it meets the body, so its joint band is 20 px long.
  assert.ok(Math.abs((arm?.width ?? 0) - 20) <= 1.5, `width ${String(arm?.width)}`);
  assert.equal(data.RIG?.find((p) => p.id === "body")?.width, 0, "the root has no joint");
  assert.deepEqual(data.RIG?.map((p) => p.id), ["body", "arm"]);
  assert.equal(data.RIG?.[0]?.parent, null);
  const piece = await loadImage(join(m.dir, "out", "piece-arm.png"));
  assert.deepEqual([piece.width, piece.height], [40, 20]);
  assert.match(summary(r).join("\n"), /arm: 800 px, 1 component, 0 holes, pivot \(141/u);
});

test("with no parents named there is no rig", async () => {
  const m = fixture([200, 200], { ...FIGURE, labels: BODY_ARM });
  const r = await run(m);
  assert.equal((await load(m)).RIG, undefined);
  assert.equal(r.parts[1]?.pivot, undefined);
  assert.equal(readFileSync(join(m.dir, "out", "partmap-data.ts"), "utf8").includes("RIG"), false);
});

test("a ring keeps its hole: the outline fills to the cutout under the nonzero rule", async () => {
  const ring: Draw = (ctx) => {
    ctx.fillStyle = "#0000ff";
    ctx.fillRect(20, 20, 80, 80);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(40, 40, 40, 40);
  };
  const m = fixture([120, 120], { image: (ctx) => { ctx.fillStyle = "#336699"; ctx.fillRect(20, 20, 80, 80); ctx.fillStyle = "#ffffff"; ctx.fillRect(40, 40, 40, 40); }, map: ring, labels: { ring: { color: "#0000ff" } } });
  const r = await run(m);
  assert.equal(r.parts[0]?.holes, 1);
  assert.equal(r.parts[0]?.pixels, 80 * 80 - 40 * 40);
  const filled = filledPixels((await load(m)).PARTS["ring"]?.path ?? [], [120, 120]);
  assert.ok(Math.abs(filled - 4800) / 4800 < 0.03, `filled ${filled} of 4800`);
  const canvas = new Canvas(120, 120);
  const piece = await loadImage(join(m.dir, "out", "piece-ring.png"));
  canvas.getContext("2d").drawImage(piece, 0, 0);
  assert.equal(canvas.getContext("2d").getImageData(30, 30, 1, 1).data[3], 0, "the hole is transparent in the piece");
});

test("a label with two separate pieces keeps both", async () => {
  const two = rects([["#0000ff", 10, 10, 30, 30], ["#0000ff", 100, 100, 30, 30]]);
  const m = fixture([150, 150], { image: two, map: two, labels: { pair: { color: "#0000ff" } } });
  const r = await run(m);
  assert.deepEqual([r.parts[0]?.pixels, r.parts[0]?.components], [1800, 2]);
  assert.deepEqual((await load(m)).PARTS["pair"]?.box, { x: 10, y: 10, w: 120, h: 120 });
});

test("a speck smaller than the minimum area is dropped, or joins the part it touches", async () => {
  const draw = rects([["#0000ff", 10, 10, 50, 50], ["#0000ff", 100, 100, 3, 3], ["#ff0000", 60, 10, 30, 30], ["#0000ff", 62, 12, 2, 2]]);
  const m = fixture([150, 150], { image: draw, map: draw, labels: BODY_ARM });
  const r = await run(m);
  assert.deepEqual(r.parts.map((p) => [p.pixels, p.components]), [[2500, 1], [900, 1]]);
});

test("anti-aliased edges and seams leave no unknown pixels", async () => {
  const circles = (ctx: SKRSContext2D): void => {
    for (const [color, x] of [["#0000ff", 60.3], ["#ff0000", 110.6]] as const) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, 60.4, 30.5, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  const m = fixture([180, 120], { image: circles, map: circles, labels: BODY_ARM });
  const r = await run(m);
  assert.equal(r.unknown, 0);
  const map = new Canvas(180, 120);
  const ctx = map.getContext("2d");
  ctx.drawImage(await loadImage(m.map), 0, 0);
  const px = ctx.getImageData(0, 0, 180, 120).data;
  let drawn = 0;
  for (let i = 0; i < px.length; i += 4) if ((px[i] ?? 255) < 250 || (px[i + 1] ?? 255) < 250 || (px[i + 2] ?? 255) < 250) drawn++;
  const total = r.parts.reduce((n, p) => n + p.pixels, 0);
  assert.ok(Math.abs(total - drawn) / drawn < 0.05, `parts cover ${total} of ${drawn} drawn pixels`);
  assert.ok(r.overlap > 0.95, `overlap ${r.overlap}`);
});

test("a palette with two colors too close to tell apart is refused, naming both", async () => {
  const m = fixture([50, 50], { ...FIGURE, labels: { a: { color: "#ff0000" }, b: { color: "#ff2010" } } });
  await assert.rejects(run(m), /"a" \(#ff0000\) and "b" \(#ff2010\).*2 × tolerance/u);
  const white = fixture([50, 50], { ...FIGURE, labels: { pale: { color: "#f5f5f5" } } });
  await assert.rejects(run(white), /"pale" \(#f5f5f5\) and white/u);
});

test("an image and map of different sizes stop the run", async () => {
  const m = fixture([100, 100], { ...FIGURE, labels: BODY_ARM });
  writeFileSync(m.image, png([120, 100], rects([])));
  await assert.rejects(run(m), /image is 120x100 but the map is 100x100/u);
});

test("a label with no pixels in the map is an error", async () => {
  const m = fixture([200, 200], { ...FIGURE, labels: { ...BODY_ARM, tail: { color: "#00ff00" } } });
  await assert.rejects(run(m), /"tail" \(#00ff00\) has no pixels/u);
});

test("bad labels files: an id that cannot name a file, an unknown parent, a cycle, a parent that does not touch", async () => {
  const bad = async (labels: Labels | string, message: RegExp): Promise<void> => assert.rejects(run(fixture([200, 200], { ...FIGURE, labels })), message);
  await bad({ "my part": { color: "#0000ff" } }, /part id "my part"/u);
  await bad({ body: { color: "#0000ff" }, arm: { color: "#ff0000", parent: "torso" } }, /"arm" names parent "torso"/u);
  await bad({ body: { color: "#0000ff", parent: "arm" }, arm: { color: "#ff0000", parent: "body" } }, /exactly one|every part but one/u);
  await bad("{ not json", /not valid JSON/u);
  const three = rects([["#0000ff", 10, 10, 30, 30], ["#ff0000", 40, 10, 30, 30], ["#00ff00", 150, 150, 30, 30]]);
  const cyc = fixture([200, 200], { image: three, map: three, labels: { root: { color: "#00ff00" }, a: { color: "#0000ff", parent: "b" }, b: { color: "#ff0000", parent: "a" } } });
  await assert.rejects(run(cyc), /cycle among a, b/u);
  const far = fixture([200, 200], { image: three, map: three, labels: { a: { color: "#0000ff" }, b: { color: "#ff0000", parent: "a" }, c: { color: "#00ff00", parent: "a" } } });
  await assert.rejects(run(far), /"c" names "a" as its parent but no pixel of "c" is within 2 px of "a"/u);
});

test("the summary warns when the map and the picture do not line up", async () => {
  const m = fixture([200, 200], { image: rects([["#c08060", 0, 0, 100, 100]]), map: rects([["#0000ff", 60, 60, 100, 100]]), labels: { body: { color: "#0000ff" } } });
  const text = summary(await run(m)).join("\n");
  assert.match(text, /warning: the map's silhouette and the image's differ/u);
});

test("a one-pixel hole stays in the outline", async () => {
  const draw: Draw = (ctx) => {
    ctx.fillStyle = "#0000ff";
    ctx.fillRect(10, 10, 24, 24);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(20, 20, 1, 1);
  };
  const m = fixture([50, 50], { image: draw, map: draw, labels: { tile: { color: "#0000ff" } } });
  const r = await run(m);
  assert.equal(r.parts[0]?.holes, 1);
  const path = (await load(m)).PARTS["tile"]?.path ?? [];
  const canvas = new Canvas(50, 50);
  const ctx = canvas.getContext("2d");
  const p = new Path2D();
  for (const c of path) {
    if (c[0] === "move") p.moveTo(c[1], c[2]);
    else if (c[0] === "line") p.lineTo(c[1], c[2]);
    else if (c[0] === "bezier") p.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]);
    else if (c[0] === "close") p.closePath();
  }
  ctx.fill(p, "nonzero");
  assert.equal(ctx.getImageData(20, 20, 1, 1).data[3], 0, "the hole is empty");
  assert.equal(ctx.getImageData(15, 15, 1, 1).data[3], 255);
});

test("a run that fails writes nothing into the output directory", async () => {
  const three = rects([["#0000ff", 10, 10, 30, 30], ["#ff0000", 100, 10, 30, 30]]);
  const m = fixture([200, 200], { image: three, map: three, labels: { a: { color: "#0000ff" }, b: { color: "#ff0000", parent: "a" } } });
  const out = join(m.dir, "out");
  mkdirSync(out);
  await assert.rejects(run(m), /no pixel of "b"/u);
  assert.deepEqual(readdirSync(out), []);
});

test("a piece keeps the source pixel's alpha", async () => {
  const sq = rects([["#0000ff", 10, 10, 20, 20]]);
  const m = fixture([50, 50], { image: sq, map: sq, labels: { sq: { color: "#0000ff" } } });
  const half = new Canvas(50, 50);
  const hctx = half.getContext("2d");
  hctx.fillStyle = "rgba(200, 100, 50, 0.5)";
  hctx.fillRect(10, 10, 1, 1);
  hctx.fillStyle = "#c86432";
  hctx.fillRect(11, 10, 19, 1);
  hctx.fillRect(10, 11, 20, 19);
  writeFileSync(m.image, half.encodeSync("png"));
  await run(m);
  const piece = await loadImage(join(m.dir, "out", "piece-sq.png"));
  const c = new Canvas(20, 20);
  c.getContext("2d").drawImage(piece, 0, 0);
  const a = c.getContext("2d").getImageData(0, 0, 1, 1).data[3] ?? 0;
  assert.ok(a > 100 && a < 150, `alpha ${a}`);
  assert.equal(c.getContext("2d").getImageData(5, 5, 1, 1).data[3], 255);
});

test("an opaque subject touching the corner of a transparent picture still matches its map", async () => {
  const map = rects([["#0000ff", 0, 0, 20, 20]]);
  const m = fixture([60, 60], { image: map, map, labels: { sq: { color: "#0000ff" } } });
  const img = new Canvas(60, 60);
  const ictx = img.getContext("2d");
  ictx.fillStyle = "#000000";
  ictx.fillRect(0, 0, 20, 20);
  writeFileSync(m.image, img.encodeSync("png"));
  const r = await run(m);
  assert.equal(r.overlap, 1);
});

test("specks only join parts that stay: AA.AB.BB with min-area 1 drops both specks", () => {
  const cls = Int16Array.from([0, 0, -1, 0, 1, -1, 1, 1]);
  absorbSpecks(cls, { grid: { w: 8, h: 1 }, minArea: 1 });
  assert.deepEqual([...cls], [0, 0, -1, -1, -1, -1, 1, 1]);
});

test("colors exactly twice the tolerance apart are refused", async () => {
  const m = fixture([50, 50], { ...FIGURE, labels: { pale: { color: "#ffff87" } } });
  await assert.rejects(run(m), /"pale" \(#ffff87\) and white/u);
});

test("parents named for only some parts are refused, with the rig rule in the message", async () => {
  const m = fixture([200, 200], { ...FIGURE, labels: { body: { color: "#0000ff" }, arm: { color: "#ff0000" }, leg: { color: "#00ff00", parent: "body" } } });
  await assert.rejects(run(m), /at least two parts and a parent for every part but one/u);
});

/** Alpha of the filled outline at every pixel of the cutout's box, to compare with the cutout. */
function outlineAlphas(...args: [path: readonly PathCommand[], size: [number, number]]): (x: number, y: number) => number {
  const [path, [w, h]] = args;
  const ctx = new Canvas(w, h).getContext("2d");
  const p = new Path2D();
  for (const c of path) {
    if (c[0] === "move") p.moveTo(c[1], c[2]);
    else if (c[0] === "line") p.lineTo(c[1], c[2]);
    else if (c[0] === "bezier") p.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]);
    else if (c[0] === "close") p.closePath();
  }
  ctx.fill(p, "nonzero");
  return (x, y) => ctx.getImageData(x, y, 1, 1).data[3] ?? 0;
}

async function holeCase(...args: [holes: readonly [number, number, number, number][], probes: readonly [number, number][]]): Promise<void> {
  const [holes, probes] = args;
  const draw: Draw = (ctx) => {
    ctx.fillStyle = "#0000ff";
    ctx.fillRect(10, 10, 24, 24);
    ctx.fillStyle = "#ffffff";
    for (const [x, y, w, h] of holes) ctx.fillRect(x, y, w, h);
  };
  const m = fixture([50, 50], { image: draw, map: draw, labels: { tile: { color: "#0000ff" } } });
  await run(m);
  const alpha = outlineAlphas((await load(m)).PARTS["tile"]?.path ?? [], [50, 50]);
  const piece = await loadImage(join(m.dir, "out", "piece-tile.png"));
  const cut = new Canvas(24, 24).getContext("2d");
  cut.drawImage(piece, 0, 0);
  for (const [x, y] of probes) {
    assert.equal(alpha(x, y), cut.getImageData(x - 10, y - 10, 1, 1).data[3], `pixel ${x},${y}`);
  }
}

test("two one-pixel holes in a row each stay in the outline", async () => {
  await holeCase([[20, 20, 1, 1], [22, 20, 1, 1]], [[20, 20], [22, 20], [21, 20], [15, 15]]);
});

test("a one-pixel hole touching a taller hole at a corner keeps both holes", async () => {
  await holeCase([[20, 20, 1, 1], [21, 21, 1, 3]], [[20, 20], [21, 21], [21, 22], [21, 23], [20, 21], [21, 20]]);
});

test("an image with a black L along two edges of a transparent canvas matches its map", async () => {
  const map = rects([["#0000ff", 0, 50, 60, 10], ["#0000ff", 50, 0, 10, 60]]);
  const m = fixture([60, 60], { image: map, map, labels: { ell: { color: "#0000ff" } } });
  const img = new Canvas(60, 60);
  const ictx = img.getContext("2d");
  ictx.fillStyle = "#000000";
  ictx.fillRect(0, 50, 60, 10);
  ictx.fillRect(50, 0, 10, 60);
  writeFileSync(m.image, img.encodeSync("png"));
  assert.equal((await run(m)).overlap, 1);
});
