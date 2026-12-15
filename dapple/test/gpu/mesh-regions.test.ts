// Program queries and clip eligibility, before a GPU is involved.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import { Builder, half, VERTEX_BYTES } from "../../src/gpu/mesh-builder.js";
import { MeshCache } from "../../src/gpu/mesh-cache.js";
import type { Program } from "../../src/gpu/mesh-compile.js";
import { chunkClipsFit, clipChunk, compileChunk, versionProgram, visitRuns } from "../../src/gpu/mesh-compile.js";
import { ringsTris } from "../../src/gpu/mesh-fill.js";
import { resolveSize } from "../../src/gpu/mesh-pass.js";
import { PlacementCache } from "../../src/gpu/placement-cache.js";
import { RasterCache } from "../../src/gpu/rasters.js";
import type { SceneNode } from "../../src/scene/nodes.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

function program(body: (d: DrawTools) => Drawing): Program {
  const rec = new SceneRecorder({ width: 100, height: 100 });
  const [n] = rec.record((d) => d.use(d.symbol({ key: "map", width: 100, height: 100 }, () => body(d)), 0, 0)).scene.children;
  assert.ok(n?.kind === "use" && n.symbol.kind === "symbol");
  const p = versionProgram(n.symbol);
  assert.ok(typeof p !== "string");
  return p;
}

function query(...[p, step, x]: [Program, number, number?]): (readonly SceneNode[])[] {
  const hits: (readonly SceneNode[])[] = [];
  for (const e of p.entries) {
    assert.equal(e.k, "chunk");
    visitRuns(e, { step, visible: (b) => x === undefined || (b.x0 <= x && b.x1 >= x), visit: (nodes) => {
      hits.push(nodes);
    } });
  }
  return hits;
}

test("a spatial query keeps interleaved paint order, spill, unbounded entries and stable runs", () => {
  const p = program((d) => [
    d.background("#ccc"),
    d.rect(9000, 0, 4, 4, { fill: "#eee" }),
    d.group({ translate: [-4, 0] }, d.rect(0, 0, 8, 4, { fill: "#e00" })),
    d.circle(5000, 0, 2, { fill: "#f00" }),
    d.line(2, 0, 2, 4, { stroke: "#0e0", strokeWidth: 8 }),
    d.circle(-5000, 0, 2, { fill: "#00e" }),
  ]);
  for (const step of [8, 32, 128]) {
    const all = query(p, step).flat();
    const near = query(p, step, -1);
    assert.deepEqual(near.flat(), [all[0], all[2], all[4]]);
    assert.deepEqual(query(p, step, 9000).flat(), [all[0], all[1]]);
    for (const [i, run] of query(p, step, -1).entries()) assert.equal(run, near[i]);
  }
});

test("mesh chunks follow the run array and step, including after release", () => {
  const p = program((d) => Array.from({ length: 257 }, (_, x) => d.rect(x, 0, 1, 1, { fill: "#aaa" })));
  const runs = query(p, 8);
  assert.deepEqual(runs.map((r) => r.length), [128, 128, 1]);
  const [first] = runs;
  assert.ok(first);
  // eslint-disable-next-line no-restricted-syntax -- no device calls before upload
  const cache = new MeshCache({} as GPUDevice, true);
  const get = (nodes: readonly SceneNode[], step: number) => cache.chunk(nodes, { step, colors: () => [0, 0, 0, 1] });
  const view = { w: 100, h: 100 };
  cache.beginFrame(view);
  const kept = get(first, 8);
  assert.equal(get(first, 8), kept);
  assert.notEqual(get([...first], 8), kept);
  assert.notEqual(get(first, 16), kept);
  assert.equal(cache.compiled, 3);
  cache.endFrame(true);
  cache.release();
  assert.equal(cache.held.meshChunks, 0);
  cache.beginFrame(view);
  assert.notEqual(get(first, 8), kept);
  cache.endFrame(true);
});

test("an isolated background keeps its command without upload arrays and follows frame validation", () => {
  const p = program((d) => [d.background("#ccc"), d.rect(9000, 0, 4, 4, { fill: "#eee" })]);
  const [nodes] = query(p, 8, 0);
  assert.ok(nodes?.length === 1 && nodes[0]?.kind === "background");
  // eslint-disable-next-line no-restricted-syntax -- no device calls before upload
  const cache = new MeshCache({} as GPUDevice, true);
  const view = { w: 100, h: 100 };
  const get = () => cache.chunk(nodes, { step: 8, colors: () => [0, 0, 0, 1] });
  cache.beginFrame(view);
  const failed = get();
  assert.equal(failed.chunk.cpu, undefined);
  assert.equal(failed.chunk.cmds[0]?.k, "background");
  assert.equal(failed.chunk.shapes, 1);
  cache.endFrame(false);
  assert.equal(cache.held.meshChunks, 0);
  cache.beginFrame(view);
  const clean = get();
  assert.notEqual(clean, failed);
  cache.endFrame(true);
  cache.beginFrame(view);
  assert.equal(get(), clean);
  assert.equal(cache.compiled, 0);
  cache.endFrame(true);
  assert.deepEqual(cache.held, { meshBuffers: 0, meshCpu: 0, meshChunks: 1 });
  for (let i = 0; i < 121; i++) {
    cache.beginFrame(view);
    cache.endFrame(true);
  }
  assert.equal(cache.held.meshChunks, 0, "unused commands eventually release their nodes");
});

test("a hidden crossing clip still refuses the whole program", () => {
  const p = program((d) => [
    d.circle(0, 0, 1, { fill: "#444" }),
    d.clip([[9000, 0], [9010, 10], [9010, 0], [9000, 10]], d.rect(9000, 0, 10, 10, { fill: "#bbb" })),
  ]);
  assert.equal(query(p, 64, 0).flat().length, 1);
  assert.ok(p.entries.some((e) => e.k === "chunk" && !chunkClipsFit(e.nodes, 64)));
});

test("a long clip shares triangles across recordings only for the exact transformed ring", () => {
  // eslint-disable-next-line no-restricted-syntax -- no device calls before upload
  const device = {} as GPUDevice;
  const cache = new MeshCache(device, true);
  const ring = Array.from({ length: 300 }, (_, i): [number, number] => {
    const a = i * Math.PI / 150;
    return [50 + 45 * Math.cos(a), 50 + 45 * Math.sin(a)];
  });
  const record = (x: number, points?: typeof ring) => query(program((d) =>
    d.group({ translate: [x, 0] }, d.clip(points ?? ring, d.rect(0, 0, 100, 100, { fill: "#abc" })))), 8).flat();
  const first = record(0);
  assert.ok(chunkClipsFit(first, 8, cache.clips));
  const original = cache.clips?.last;
  assert.ok(original);
  assert.ok(chunkClipsFit(record(0), 8, cache.clips));
  assert.equal(cache.clips?.last, original);
  const crossed = ring.slice();
  crossed.splice(200, 2, ...ring.slice(200, 202).toReversed());
  assert.equal(chunkClipsFit(record(0, crossed), 8, cache.clips), false);
  const moved = record(1);
  const options = { step: 8, colors: (): [number, number, number, number] => [0, 0, 0, 1] };
  const compiled = cache.chunk(moved, options);
  assert.notEqual(cache.clips?.last, original);
  const cold = new MeshCache(device, false);
  assert.deepEqual(compiled.chunk.cpu, cold.chunk(moved, options).chunk.cpu);
  assert.equal(cold.held.meshCpu, 0);
  cache.release();
  assert.equal(cache.held.meshCpu, 0);
  assert.equal(cache.clips?.last, undefined);
});

test("ear clipping keeps doubled bridge vertices around a hole and rejects crossings", () => {
  const outer = [0, 0, 20, 0, 20, 20, 0, 20];
  const hole = [4, 4, 4, 16, 16, 16, 16, 4];
  assert.equal(ringsTris([outer, hole])?.[0]?.idx.length, 8 * 3);
  assert.equal(ringsTris([[0, 0, 20, 20, 0, 20, 20, 0]]), undefined);
});

test("small resolves bucket each axis independently and stop at a band", () => {
  assert.deepEqual(resolveSize(1, 65), { w: 64, h: 128 });
  assert.deepEqual(resolveSize(512, 255), { w: 512, h: 256 });
  assert.equal(resolveSize(513, 1), undefined);
  assert.equal(resolveSize(1, 513), undefined);
});

test("growing packed vertex buffers retain anchors, half offsets, paint and shape ids", () => {
  const b = new Builder(() => [1, 1, 1, 1], 8);
  for (let i = 0; i < 90; i++) {
    b.shape([{ pts: [i + 0.25, -i, 0, 0, 1, 2], off: [-0.5, 1, 0, 0, 0, 0], idx: [0, 1, 2] }], i + 5);
  }
  const chunk = b.finish();
  assert.ok(chunk.cpu);
  const { vertices, indices } = chunk.cpu;
  assert.equal(vertices.byteLength, 270 * VERTEX_BYTES);
  assert.equal(chunk.indexCount, 270);
  const floats = new Float32Array(vertices), words = new Uint32Array(vertices), halves = new Uint16Array(vertices);
  for (let i = 0; i < 90; i++) {
    const start = i * 3 * VERTEX_BYTES / 4;
    assert.equal(indices[3 * i], 3 * i);
    assert.equal(floats[start], i + 0.25);
    assert.equal(floats[start + 1], -i);
    assert.equal(halves[2 * start + 4], half(-0.5));
    assert.equal(halves[2 * start + 5], half(1));
    assert.equal(words[start + 3], i + 5);
    assert.equal(words[start + 4], i);
  }
});

test("compact layer saves are bounded per frame and in total until the placements leave", () => {
  const rec = new SceneRecorder({ width: 200, height: 200 });
  const [node] = rec.record((d) => d.use(d.symbol({ key: "dots" }, () =>
    Array.from({ length: 32 }, (_, i) => d.circle(i, 0, 2, { fill: "#888" }))), 0, 0)).scene.children;
  assert.ok(node?.kind === "use" && node.symbol.kind === "symbol");
  const version = node.symbol;
  const still = new PlacementCache();
  // eslint-disable-next-line no-restricted-syntax -- no device calls before texture allocation
  const rasters = new RasterCache({} as GPUDevice, { enabled: true, tile: undefined, turns: undefined });
  const rect = { x0: 0, y0: 0, x1: 128, y1: 128 };
  let saved = 0;
  for (const limit of [48, 48, 48, 48, 48, 16, 0]) {
    still.beginFrame(rasters);
    assert.equal(still.reserve(version, "wide", { ...rect, x1: 129 }), false);
    for (let i = 0; i < limit; i++) assert.ok(still.reserve(version, String(saved++), rect));
    assert.equal(still.reserve(version, "extra", rect), false);
    for (let i = 0; i < saved; i++) still.drawn(version, String(i), { used: [], images: [] });
  }
  assert.equal(saved, 256);
  assert.ok(still.reserve(version, "0", rect), "retry an existing slot");
  still.beginFrame(rasters);
  still.beginFrame(rasters);
  assert.ok(still.reserve(version, "extra", rect));
});

test("even-odd fill and stencil bridge a same-direction hole and keep the island", () => {
  const data = "M0 0H40V40H0 M5 5H35V35H5 M10 10H30V30H10";
  const nodes = query(program((d) => d.clip(data, d.path(data, { fill: "red", fillRule: "evenodd" }), { clipRule: "evenodd" })), 8).flat();
  assert.ok(chunkClipsFit(nodes, 8));
  const opts = { step: 8, colors: (): [number, number, number, number] => [1, 0, 0, 1] };
  const chunk = compileChunk(nodes, opts);
  // Eight triangles around the hole and two in the island for each.
  assert.equal(chunk.indexCount, 60);
  assert.deepEqual(chunk.cmds.map((c) => c.k), ["enter", "tris", "leave"]);
  const clip = nodes[0];
  assert.ok(clip?.kind === "clip");
  assert.equal(clipChunk(clip.shapes, opts)?.indexCount, 30);
  const a = [0, 0, 20, 0, 20, 20, 0, 20];
  const b = [10, 10, 30, 10, 30, 30, 10, 30];
  assert.equal(ringsTris([a, b], "nonzero")?.length, 2);
  assert.equal(ringsTris([a, b], "evenodd"), undefined, "intersections fall back to winding coverage");
});

test("mesh paints keep single-element opacity, and a faded fill with stroke requires a layer", () => {
  const nodes = query(program(d => [
    d.rect(0, 0, 10, 10, { fill: "red", opacity: 0.25 }),
    d.rect(0, 0, 10, 10, { fill: "blue", stroke: "red", strokeWidth: 0, opacity: 0.5 }),
  ]), 8).flat();
  const chunk = compileChunk(nodes, { step: 8, colors: () => [1, 0, 0, 1] });
  assert.equal(chunk.cpu?.paints[19], 0.25);
  assert.equal(chunk.cpu?.paints[39], 0.5);
  const rec = new SceneRecorder({ width: 100, height: 100 });
  const [n] = rec.record(d => d.use(d.symbol({ key: "s", width: 20, height: 20 }, () =>
    d.rect(1, 1, 10, 10, { fill: "red", stroke: "blue", opacity: 0.5 })), 0, 0)).scene.children;
  assert.ok(n?.kind === "use" && n.symbol.kind === "symbol");
  assert.equal(versionProgram(n.symbol), "translucent fill and stroke");
});
