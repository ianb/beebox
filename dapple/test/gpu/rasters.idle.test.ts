import assert from "node:assert/strict";
import { test } from "node:test";
import { RasterCache } from "../../src/gpu/rasters.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import type { SymbolVersion } from "../../src/scene/nodes.js";

function retained(...[mib, parents, tiles, shared]: [number, number, number, boolean]): number {
  const rec = new SceneRecorder({ width: 16, height: 16 });
  const scene = rec.record((d) => Array.from({ length: parents }, (_, i) => {
    const child = d.pixels({ key: shared ? "one" : String(i), width: 4096, height: mib * 64 }, () => {});
    const p = d.symbol({ key: "parent" + String(i) }, () => d.use(child, 0, 0));
    return d.use(p, 0, 0);
  })).scene;
  // eslint-disable-next-line no-restricted-syntax -- no texture creation in this CPU cache test
  const cache = new RasterCache({} as GPUDevice, { enabled: true, tile: undefined, turns: undefined });
  const begin = (): void => cache.beginFrame({ w: 16, h: 16 });
  begin();
  const store = (version: SymbolVersion, key: string): void => {
    // eslint-disable-next-line no-restricted-syntax -- only the size and destroy method are used
    const tex = { width: 16, height: 16, destroy() {} } as GPUTexture;
    cache.store(version, { key, rect: { x0: 0, y0: 0, x1: 16, y1: 16 }, tex });
  };
  for (const n of scene.children) {
    assert.ok(n.kind === "use" && n.symbol.kind === "symbol");
    for (let i = 0; i < tiles; i++) store(n.symbol, String(i));
  }
  rec.forgetSymbols();
  cache.endFrame();
  begin();
  cache.endFrame();
  assert.equal(cache.held.tiles, parents * tiles);
  begin();
  cache.endFrame();
  return cache.held.tiles;
}

test("idle tiles pay for nested recordings once across tiles and parents", () => {
  assert.equal(retained(32, 1, 1, true), 0);
  assert.equal(retained(17, 2, 2, true), 4);
  assert.equal(retained(17, 2, 2, false), 2);
});
