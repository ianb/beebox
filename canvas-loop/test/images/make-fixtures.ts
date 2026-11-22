// Writes the committed image files, all CC0, made here from code:
//   src/examples/images-badge.png — the images example's 64×64 badge (sRGB, soft edge);
//   test/fixtures/images/display-p3.png — the decode-contract fixture (DISPLAY_P3_FIXTURE).
// Run from canvas-loop/: node --import tsx test/images/make-fixtures.ts
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DISPLAY_P3_FIXTURE, P3_COLORANTS, matrixProfile, writePng } from "./png-write.js";

const ROOT = new URL("../../", import.meta.url);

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

writeFileSync(fileURLToPath(new URL("src/examples/images-badge.png", ROOT)), writePng({ width: 64, height: 64, rgba: badge(64) }));
writeFileSync(fileURLToPath(new URL("test/fixtures/images/display-p3.png", ROOT)), writePng({ ...DISPLAY_P3_FIXTURE, icc: matrixProfile(P3_COLORANTS, "canvas-loop fixture: Display P3 primaries, gamma 2.2") }));
