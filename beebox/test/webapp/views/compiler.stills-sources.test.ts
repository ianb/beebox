// # Views compiler: the sources a figure compile read
//
// plan:canvas-loop-tiles, Track 3. `bundleView` records every file it hands
// esbuild, by a logical id and the hash of the bytes esbuild got: the entry
// string, box code, canvas-loop helpers and image files. A figure's still
// images are keyed by these, so an edit to any of them, the entry alone or an
// image alone, gives a new fingerprint, and the browser compile (the module
// route) and the Node compile (`bbx figure stills`) agree.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { realpathSync } from "node:fs";
import { build } from "esbuild";
import { stillsFingerprint } from "../../../src/core/figure-stills-cache.js";
import { bundleView } from "../../../src/webapp/views/compiler/compile.js";
import { sourceRecorder } from "../../../src/webapp/views/compiler/sources.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";

async function put(root: string, [rel, text]: [string, string | Uint8Array]): Promise<string> {
  const file = join(root, rel);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
  return file;
}

const sha = (text: string | Uint8Array): string => createHash("sha256").update(text).digest("hex");
const ENTRY = 'import { hash } from "@ianbicking/canvas-loop/random";\nimport { GREEN } from "./palette";\nimport ground from "./ground.png";\nexport const images = { ground };\nexport default () => [hash(1), GREEN];\n';
const PALETTE = 'export const GREEN = "#2a6";\n';
const PNG = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);

async function figureBox(): Promise<{ root: string; entry: string; cleanup: () => Promise<void> }> {
  const box = await makeTmpBox({});
  const entry = await put(box.root, ["_content/figs/Map.attach/map-tea.ts", ENTRY]);
  await put(box.root, ["_content/figs/Map.attach/palette.ts", PALETTE]);
  await put(box.root, ["_content/figs/Map.attach/ground.png", PNG]);
  return { root: box.root, entry, cleanup: () => box.cleanup() };
}

const browser = (entry: string): ReturnType<typeof bundleView> => bundleView(entry, { external: ["p5", "three", "d3"], cache: false, images: true });
const node = (entry: string): ReturnType<typeof bundleView> => bundleView(entry, { target: "node", cache: false, outfile: join(dirname(entry), "out", "entry.mjs"), images: true });

void test("A figure compile records the entry, its box imports, its image and canvas-loop's helper files by logical id", async (t) => {
  const box = await figureBox();
  t.teardown(box.cleanup);
  const { sources } = await browser(box.entry);
  const byId = new Map(sources.map((s) => [s.id, s.sha256]));
  t.check([...byId.keys()].filter((id) => !id.startsWith("canvas-loop:")), ["_content/figs/Map.attach/ground.png", "_content/figs/Map.attach/map-tea.ts", "_content/figs/Map.attach/palette.ts"]);
  t.check([byId.get("_content/figs/Map.attach/map-tea.ts"), byId.get("_content/figs/Map.attach/palette.ts"), byId.get("_content/figs/Map.attach/ground.png")], [sha(ENTRY), sha(PALETTE), sha(PNG)]);
  // The helper's subpath file and the canvas-loop source it imports.
  t.check([...byId.keys()].filter((id) => id.startsWith("canvas-loop:")), ["canvas-loop:src/core/random.ts", "canvas-loop:src/exports/random.ts"]);
});

void test("The browser compile and the Node compile of one figure give one fingerprint", async (t) => {
  const box = await figureBox();
  t.teardown(box.cleanup);
  const [a, b] = await Promise.all([browser(box.entry), node(box.entry)]);
  t.check(a.sources, b.sources);
  t.check(stillsFingerprint(a.sources), stillsFingerprint(b.sources));
});

void test("An edit to the entry alone, or to the image alone, changes the fingerprint", async (t) => {
  const box = await figureBox();
  t.teardown(box.cleanup);
  const before = stillsFingerprint((await browser(box.entry)).sources);
  // Same length, so a stat-based record could miss it too.
  await writeFile(box.entry, ENTRY.replace("hash(1)", "hash(2)"));
  const entryEdited = stillsFingerprint((await browser(box.entry)).sources);
  await put(box.root, ["_content/figs/Map.attach/ground.png", new Uint8Array([137, 80, 78, 71, 1, 2, 4])]);
  const imageEdited = stillsFingerprint((await browser(box.entry)).sources);
  t.check([entryEdited === before, imageEdited === before, imageEdited === entryEdited], [false, false, false]);
});

// The recorder hashes the bytes it handed esbuild, not the file as a later read finds it.
void test("A file edited after esbuild loaded it is hashed as loaded", async (t) => {
  const box = await figureBox();
  t.teardown(box.cleanup);
  const palette = join(box.root, "_content/figs/Map.attach/palette.ts");
  const recorder = sourceRecorder({ box: realpathSync(box.root), canvasLoop: [], engine: "/nonexistent-engine" });
  const editAfterLoad = { name: "edit-after-load", setup: (b: { onEnd: (cb: () => Promise<void>) => void }) => b.onEnd(() => writeFile(palette, 'export const GREEN = "#f00";\n')) };
  const result = await build({ entryPoints: [palette], bundle: true, write: false, format: "esm", plugins: [recorder.plugin, editAfterLoad], logLevel: "silent" });
  t.check(result.outputFiles[0]?.text, any(String).includes("#2a6"));
  t.check(await readFile(palette, "utf8"), 'export const GREEN = "#f00";\n');
  t.check(recorder.sources(), [{ id: "_content/figs/Map.attach/palette.ts", sha256: sha(PALETTE) }]);
});
