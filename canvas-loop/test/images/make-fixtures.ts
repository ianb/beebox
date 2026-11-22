// Writes the committed image files, all CC0, made here from code:
//   src/examples/images-badge.png — the images example's 64×64 badge (sRGB, soft edge);
//   test/fixtures/images/display-p3.png and .webp — the decode-contract fixture (DISPLAY_P3_FIXTURE),
//     the WebP lossless with the same profile;
//   test/fixtures/images/display-p3.avif — P3_BLOCKS in Display P3 (nclx), 10-bit, opaque;
//   test/fixtures/images/hdr-pq.avif — the same with the PQ (HDR) transfer, which preload refuses;
//   test/fixtures/images/display-p3-bt709.avif — the same with the BT.709 (SDR) transfer;
//   test/fixtures/images/animated.webp and .avif — two frames, red then blue (preload refuses the AVIF sequence);
//   test/fixtures/images/icc-srgb.avif and icc-display-p3.avif — P3_BLOCKS_ALPHA with an sRGB or a
//     Display P3 ICC profile, made by avifenc (libavif 1.4.2, aom) from a PNG carrying the profile;
//   test/fixtures/images/quad.jpg — QUAD (jpeg-write.ts), baseline, quality 100, no chroma subsampling, no
//     metadata (the tests add EXIF orientations); quad-progressive.jpg — the same, progressive (jpegtran);
//   test/fixtures/images/blocks.jpg — P3_BLOCKS' values the same way (the tests add an ICC profile);
//   test/fixtures/images/quad-<transform>.avif — QUAD with the irot and imir properties of AVIF_TURNS (avifenc, 4:4:4).
// The WebP, AVIF and JPEG files need cwebp, img2webp, ffmpeg (libsvtav1), avifenc, magick and jpegtran on PATH; their bytes depend on
// those encoders' versions, so the tests read the values back, not the bytes.
// Run from canvas-loop/: node --import tsx test/images/make-fixtures.ts
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { AVIF_TURNS, QUAD } from "./jpeg-write.js";
import { DISPLAY_P3_FIXTURE, P3_BLOCKS, P3_BLOCKS_ALPHA, P3_COLORANTS, matrixProfile, srgbProfile, writePng } from "./png-write.js";

const ROOT = new URL("../../", import.meta.url);
const out = (rel: string): string => fileURLToPath(new URL(rel, ROOT));
const tmp = mkdtempSync(join(tmpdir(), "canvas-loop-fixtures-"));

/** A sun badge: a warm disc darkening to its rim, eight rays, a soft (semi-transparent) edge. */
function badge(size: number): Uint8Array {
  const rgba = new Uint8Array(size * size * 4);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [dx, dy] = [x - c, y - c];
      const r = Math.hypot(dx, dy) / c;
      const ray = 0.82 + 0.1 * Math.cos(Math.atan2(dy, dx) * 8);
      const alpha = Math.min(1, Math.max(0, (ray - r) * 12));
      const t = Math.min(1, r / ray);
      const ring = Math.abs(t - 0.62) < 0.05 ? 0.75 : 1;
      rgba.set([Math.round((255 - 20 * t) * ring), Math.round((214 - 110 * t) * ring), Math.round((80 - 60 * t) * ring), Math.round(alpha * 255)], (y * size + x) * 4);
    }
  }
  return rgba;
}

/** One colour, `size` square, opaque. */
function solid(colour: readonly [number, number, number], size: number): Uint8Array {
  const rgba = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) rgba.set([...colour, 255], i * 4);
  return rgba;
}

/** ffmpeg to a 10-bit AVIF tagged with these colour primaries and transfer (full range, BT.709 matrix). */
function avif(a: { from: string; to: string; primaries: string; transfer: string; frames?: boolean }): void {
  const tags = `setparams=color_primaries=${a.primaries}:color_trc=${a.transfer}:colorspace=bt709:range=pc,format=yuv420p10le`;
  const input = a.frames === true ? ["-framerate", "2", "-i", a.from] : ["-i", a.from];
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...input, "-vf", tags, "-c:v", "libsvtav1", "-svtav1-params", "enable-restoration=0:aq-mode=0:log-level=0", "-crf", "2", ...(a.frames === true ? [] : ["-frames:v", "1"]), a.to], { stdio: "pipe" });
}

writeFileSync(out("src/examples/images-badge.png"), writePng({ width: 64, height: 64, rgba: badge(64) }));
const p3 = out("test/fixtures/images/display-p3.png");
writeFileSync(p3, writePng({ ...DISPLAY_P3_FIXTURE, icc: matrixProfile(P3_COLORANTS, "canvas-loop fixture: Display P3 primaries, gamma 2.2") }));
execFileSync("cwebp", ["-quiet", "-lossless", "-exact", "-metadata", "icc", p3, "-o", out("test/fixtures/images/display-p3.webp")], { stdio: "pipe" });
const blocks = join(tmp, "blocks.png");
writeFileSync(blocks, writePng(P3_BLOCKS));
avif({ from: blocks, to: out("test/fixtures/images/display-p3.avif"), primaries: "smpte432", transfer: "iec61966-2-1" });
avif({ from: blocks, to: out("test/fixtures/images/hdr-pq.avif"), primaries: "bt2020", transfer: "smpte2084" });
avif({ from: blocks, to: out("test/fixtures/images/display-p3-bt709.avif"), primaries: "smpte432", transfer: "bt709" });
writeFileSync(join(tmp, "f0.png"), writePng({ width: 16, height: 16, rgba: solid([220, 30, 30], 16) }));
writeFileSync(join(tmp, "f1.png"), writePng({ width: 16, height: 16, rgba: solid([30, 60, 220], 16) }));
execFileSync("img2webp", ["-loop", "0", "-lossless", "-d", "500", join(tmp, "f0.png"), join(tmp, "f1.png"), "-o", out("test/fixtures/images/animated.webp")], { stdio: "pipe" });
avif({ from: join(tmp, "f%d.png"), to: out("test/fixtures/images/animated.avif"), primaries: "bt709", transfer: "iec61966-2-1", frames: true });
for (const [name, icc] of [["icc-srgb", srgbProfile()], ["icc-display-p3", matrixProfile(P3_COLORANTS, "canvas-loop fixture: Display P3 primaries, gamma 2.2")]] as const) {
  const from = join(tmp, `${name}.png`);
  writeFileSync(from, writePng({ ...P3_BLOCKS_ALPHA, icc }));
  execFileSync("avifenc", ["-q", "90", "--yuv", "444", "-s", "6", from, out(`test/fixtures/images/${name}.avif`)], { stdio: "pipe" });
}
/** magick to a baseline JPEG: quality 100, no chroma subsampling, no metadata. */
function jpeg(a: { image: { width: number; height: number; rgba: Uint8Array }; to: string }): void {
  const from = join(tmp, "jpeg-source.png");
  writeFileSync(from, writePng(a.image));
  execFileSync("magick", [from, "-strip", "-quality", "100", "-sampling-factor", "1x1", a.to], { stdio: "pipe" });
}
jpeg({ image: QUAD, to: out("test/fixtures/images/quad.jpg") });
execFileSync("jpegtran", ["-progressive", "-outfile", out("test/fixtures/images/quad-progressive.jpg"), out("test/fixtures/images/quad.jpg")], { stdio: "pipe" });
jpeg({ image: P3_BLOCKS, to: out("test/fixtures/images/blocks.jpg") });
const quadPng = join(tmp, "quad.png");
writeFileSync(quadPng, writePng(QUAD));
for (const name of Object.keys(AVIF_TURNS)) {
  const args = name.split("-").flatMap((t) => [`--${t.slice(0, 4)}`, t.slice(4)]);
  execFileSync("avifenc", ["-q", "100", "--yuv", "444", "-s", "6", ...args, quadPng, out(`test/fixtures/images/quad-${name}.avif`)], { stdio: "pipe" });
}
