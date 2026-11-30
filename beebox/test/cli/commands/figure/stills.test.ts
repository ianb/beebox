// # bbx figure stills
//
// plan:canvas-loop-tiles, Track 3. The command compiles a figure as
// `bbx figure run` does, builds each declared still in a guarded child into a
// private staging directory, and publishes it whole at
// `_tmp/figure-stills/<fingerprint>/` by one rename. A published set is never
// rebuilt. `--check` builds nothing and reports each still.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import { existsSync, promises as fs } from "node:fs";
import * as path from "node:path";
import { figureStills } from "../../../../src/cli/commands/figure/stills.js";
import { stillsFingerprint } from "../../../../src/core/figure-stills-cache.js";
import { bundleView } from "../../../../src/webapp/views/compiler/compile.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";

const CARD = "_content/figs/Map.figure.card";
const CARD_TEXT = "---\ntype: figure\ntitle: Map\nruntime: canvas-loop\nentry: attach/map-tea.ts\n---\nA map.\n";

// One opaque still and one that leaves pixels transparent.
const ENTRY = `import type { Msg, RootDrawing, StillsDecl, View } from "@ianbicking/canvas-loop";
export const canvas = { width: 80, height: 60 };
export const stills = {
  ground: { width: 40, height: 30, draw: (v) => [v.rect(0, 0, 40, 30, { fill: "#e6efd9" }), v.circle(20, 15, 8, { fill: "#2a6" })] },
  veil: { width: 20, height: 20, scale: 1, draw: (v) => v.circle(10, 10, 6, { fill: "#888" }) },
} satisfies StillsDecl;
export function init() { return {}; }
export function update(model: object, _msg: Msg) { return model; }
export function draw(v: View): RootDrawing {
  return [v.background("#fff"), v.place(v.still("ground"), 0, 0, { under: true }), v.group({}, [v.circle(40, 30, 5, { fill: "#c43" })])];
}
export default (cl: { mountSketch: (m: unknown, o: unknown) => () => void }, ctx: { mount: unknown }) =>
  cl.mountSketch(ctx.mount, { module: { canvas, stills, init, update, draw } });
`;

async function mapBox(entry: string): Promise<Awaited<ReturnType<typeof makeTmpBox>>> {
  const box = await makeTmpBox();
  await box.write(CARD, CARD_TEXT);
  await box.write("_content/figs/Map.attach/map-tea.ts", entry);
  return box;
}

/** The result without its notes, which say whether this machine has a memory guard. */
async function run(boxRoot: string, check: boolean): Promise<Omit<Awaited<ReturnType<typeof figureStills>>, "notes">> {
  const { notes: _notes, ...rest } = await figureStills({ boxRoot, card: CARD, check, timeoutMs: 120_000 });
  return rest;
}

void test("A build publishes one whole set; --check reports it; a second build stops as already built", async (t) => {
  const box = await mapBox(ENTRY);
  t.teardown(box.cleanup);
  const boxRoot = box.root;
  const unbuilt = await run(boxRoot, true);
  const fp = unbuilt.fingerprint ?? "";
  t.check(unbuilt, { card: CARD, ok: false, fingerprint: any(String).matches(/^[0-9a-f]{64}$/u), lines: [`fingerprint ${fp}`, "ground: not built", "veil: not built"], errors: [] });

  const built = await run(boxRoot, false);
  t.check(built, {
    card: CARD,
    ok: true,
    fingerprint: fp,
    lines: [
      any(String).matches(/^ground: 80×60 texels in 1 level, 1 tile, \d+ bytes, \d+ ms$/u),
      any(String).matches(/^veil: live only, 20×20 texels, \d+ ms: [\d.]+% of pixels are transparent/u),
      any(String).includes(`published _tmp/figure-stills/${fp}/ in `),
    ],
    errors: [],
  });
  const cache = path.join(boxRoot, "_tmp", "figure-stills");
  // Only the set remains: no staging or job directory.
  t.check(await fs.readdir(cache), [fp]);
  t.check((await fs.readdir(path.join(cache, fp), { recursive: true })).toSorted(), ["ground", "ground/0", "ground/0/0-0.webp", "manifest.json"]);

  const checked = await run(boxRoot, true);
  t.check(checked.lines, [`fingerprint ${fp}`, `ground: built, 80×60 texels in 1 level, 1 tile (_tmp/figure-stills/${fp}/ground/)`, any(String).matches(/^veil: live only: [\d.]+% of pixels are transparent/u)]);
  t.check(checked.ok, true);
  t.check((await run(boxRoot, false)).lines, [`already built: _tmp/figure-stills/${fp}/`]);

  // A hand-removed tile under a present manifest: --check names the file.
  await fs.rm(path.join(cache, fp, "ground", "0", "0-0.webp"));
  const damaged = await run(boxRoot, true);
  t.check({ ok: damaged.ok, line: damaged.lines[1] }, { ok: false, line: `ground: missing _tmp/figure-stills/${fp}/ground/0/0-0.webp; remove _tmp/figure-stills/${fp}/ and build again` });

  // An edit to the sketch is a new fingerprint, not yet built.
  await fs.writeFile(path.join(boxRoot, "_content/figs/Map.attach/map-tea.ts"), ENTRY.replace("#2a6", "#36a"));
  const edited = await run(boxRoot, true);
  t.check({ same: edited.fingerprint === fp, lines: edited.lines.slice(1) }, { same: false, lines: ["ground: not built", "veil: not built"] });
});

void test("A sketch with no stills builds nothing and says so", async (t) => {
  const box = await mapBox(ENTRY.replace(/export const stills = \{[^]*?\} satisfies StillsDecl;/u, "").replace(', v.place(v.still("ground"), 0, 0, { under: true })', "").replace("canvas, stills,", "canvas,").replace("StillsDecl, ", ""));
  t.teardown(box.cleanup);
  const boxRoot = box.root;
  const built = await run(boxRoot, false);
  t.check({ ok: built.ok, errors: built.errors }, { ok: false, errors: ["the sketch declares no stills: export const stills = { name: { width, height, draw } }"] });
  t.check(existsSync(path.join(boxRoot, "_tmp", "figure-stills")) ? await fs.readdir(path.join(boxRoot, "_tmp", "figure-stills")) : [], []);
  t.check((await run(boxRoot, true)).lines, [any(String).matches(/^fingerprint /u), "the sketch declares no stills"]);
});

// A linked entry compiles at its real path, as the module route compiles it, so
// its imports resolve beside the real file and both compiles key one set.
void test("A symlinked entry gets the route's fingerprint", async (t) => {
  const box = await mapBox(ENTRY.replace("import type {", 'import { TINT } from "./tint";\nimport type {').replace('"#2a6"', "TINT"));
  t.teardown(box.cleanup);
  await box.write("_content/figs/Map.attach/tint.ts", 'export const TINT = "#111";\n');
  await box.write("_content/figs/Real.attach/tint.ts", 'export const TINT = "#999";\n');
  const real = path.join(box.root, "_content/figs/Real.attach/map-tea.ts");
  await fs.rename(path.join(box.root, "_content/figs/Map.attach/map-tea.ts"), real);
  await fs.symlink(real, path.join(box.root, "_content/figs/Map.attach/map-tea.ts"));
  const { sources } = await bundleView(await fs.realpath(real), { external: ["p5", "three", "d3"], cache: false, images: true });
  t.check((await run(box.root, true)).fingerprint, stillsFingerprint(sources));
});
