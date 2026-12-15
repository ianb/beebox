// An image import is the file's bytes through one checked load step, in the
// Node loader, the page bundler and the sketch type check alike.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { MAX_IMAGE_FILE_BYTES } from "../../src/core/helper-modules.js";
import { ImageImportError, readImageFile } from "../../src/headless/image-file.js";
import { registerSketchImports } from "../../src/headless/sketch-imports.js";
import { checkSketchTypes } from "../../src/headless/sketch-types.js";
import { bundleEntry } from "../../src/browser/bundle.js";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

/** A sketch outside this package, with no node_modules above it, beside `dot.png`; `importLine` imports an image. */
function sketchDir(importLine: string): { dir: string; file: string } {
  const dir = mkdtempSync(join(tmpdir(), "image-import-"));
  writeFileSync(join(dir, "dot.png"), PNG);
  const file = join(dir, "pic-tea.ts");
  writeFileSync(
    file,
    [
      'import type { RootDrawing, DrawTools } from "@ianb/dapple";',
      importLine,
      "export const images = { dot };",
      "export const SIZE: number = dot.length;",
      "export const accepts = {};",
      "export function init(): object { return {}; }",
      "export function update(m: object): object { return m; }",
      'export function draw(d: DrawTools): RootDrawing { return [d.use(d.image("dot"), 0, 0)]; }',
    ].join("\n"),
  );
  return { dir, file };
}

test("a sibling image import type-checks, loads as its bytes in Node, and bundles inline", async () => {
  const { file } = sketchDir('import dot from "./dot.png";');
  assert.deepEqual(await checkSketchTypes([file]), [], "the image declaration is in the check's roots");
  registerSketchImports();
  const loaded: Record<string, unknown> = await import(pathToFileURL(file).href);
  assert.deepEqual(loaded.images, { dot: PNG }, "the CLI's loader gives the bytes");
  const js = await bundleEntry(file);
  assert.ok(js.includes(Buffer.from(PNG).toString("base64")), "the page bundler inlines the bytes");
});

test("an upper-case extension is an image import in the type check, the Node loader and the bundler; mixed case is not", async () => {
  const { dir, file } = sketchDir('import dot from "./IMG_1.JPG";');
  writeFileSync(join(dir, "IMG_1.JPG"), PNG);
  assert.deepEqual(await checkSketchTypes([file]), []);
  registerSketchImports();
  const loaded: Record<string, unknown> = await import(pathToFileURL(file).href);
  assert.deepEqual(loaded.images, { dot: PNG });
  assert.ok((await bundleEntry(file)).includes(Buffer.from(PNG).toString("base64")));
  const mixed = sketchDir('import dot from "./IMG_2.Jpg";');
  writeFileSync(join(mixed.dir, "IMG_2.Jpg"), PNG);
  await assert.rejects(bundleEntry(mixed.file), /No loader is configured for "\.Jpg" files/);
});

test("an image outside the importer's directory is refused by the loader and the bundler", async () => {
  const { dir } = sketchDir('import dot from "./dot.png";');
  const inner = join(dir, "inner");
  mkdirSync(inner);
  const file = join(inner, "far-tea.ts");
  writeFileSync(file, 'import dot from "../dot.png";\nexport const N = dot.length;\n');
  registerSketchImports();
  await assert.rejects(import(pathToFileURL(file).href), (e: unknown) => e instanceof ImageImportError && /resolves outside/.test(e.message));
  await assert.rejects(bundleEntry(file), /image import .*dot\.png: it resolves outside/);
});

test("a missing image import fails the build naming the import", async () => {
  const { file } = sketchDir('import dot from "./nope.png";');
  await assert.rejects(bundleEntry(file), /"\.\/nope\.png": no such image file/);
});

test("the checked read refuses a symlink out of its root and a file over the limit", () => {
  const root = mkdtempSync(join(tmpdir(), "image-root-"));
  const outside = mkdtempSync(join(tmpdir(), "image-outside-"));
  writeFileSync(join(outside, "x.png"), PNG);
  symlinkSync(join(outside, "x.png"), join(root, "link.png"));
  assert.throws(() => readImageFile({ file: join(root, "link.png"), root }), (e: unknown) => e instanceof ImageImportError && /resolves outside/.test(e.message));
  writeFileSync(join(root, "big.png"), new Uint8Array(MAX_IMAGE_FILE_BYTES + 1));
  assert.throws(() => readImageFile({ file: join(root, "big.png"), root }), /over the 4 MB an image file may be/);
  writeFileSync(join(root, "ok.png"), new Uint8Array(MAX_IMAGE_FILE_BYTES));
  assert.equal(readImageFile({ file: join(root, "ok.png"), root }).length, MAX_IMAGE_FILE_BYTES);
  assert.throws(() => readImageFile({ file: join(root, "gone.png"), root }), /no such file/);
});

test("a FIFO named photo.png is refused without blocking; an in-root ..photo.png is read", () => {
  const root = mkdtempSync(join(tmpdir(), "image-fifo-"));
  execFileSync("mkfifo", [join(root, "photo.png")]);
  assert.throws(() => readImageFile({ file: join(root, "photo.png"), root }), (e: unknown) => e instanceof ImageImportError && /not a regular file/.test(e.message));
  writeFileSync(join(root, "..photo.png"), PNG);
  assert.deepEqual(readImageFile({ file: join(root, "..photo.png"), root }), PNG);
});

test("the Node loader checks each importer's directory, also for a module it has already loaded", async () => {
  const { dir, file } = sketchDir('import dot from "./dot.png";');
  registerSketchImports();
  await import(pathToFileURL(file).href);
  const inner = join(dir, "later");
  mkdirSync(inner);
  const far = join(inner, "later-tea.ts");
  writeFileSync(far, 'import dot from "../dot.png";\nexport const N = dot.length;\n');
  await assert.rejects(import(pathToFileURL(far).href), (e: unknown) => e instanceof ImageImportError && /resolves outside/.test(e.message));
});
