// `pnpm run brush-samples:build`: renders the brush-samples example and
// writes docs/brush-samples.jpg, the one render kept in the repository (AGENTS.md).
// The render is saved as a JPEG at quality 85 without chroma subsampling:
// about 90 KB, and enlarged three times it matches the render. A PNG palette
// small enough to compete (128 colors) speckles the wash and puts stray
// flecks in the oil.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Sharp from "sharp";
import { exitWithHelp } from "./help.js";

exitWithHelp("usage: pnpm run brush-samples:build\n\nRender the brush-samples example and write docs/brush-samples.jpg.");

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const EXAMPLE = join(ROOT, "src/examples/brush-samples");
const TARGET = join(ROOT, "docs/brush-samples.jpg");

const out = mkdtempSync(join(tmpdir(), "brush-samples-"));
try {
  execFileSync(
    "sh",
    [join(ROOT, "src/headless/with-gpu.sh"), "node", "--import", "tsx", join(ROOT, "src/headless/cli/main.ts"), "run", EXAMPLE, "--inputs", join(EXAMPLE, "inputs.json"), "--out", out],
    { cwd: ROOT, stdio: "inherit" },
  );
  const [render, ...others] = readdirSync(out).filter((name) => name.endsWith(".png"));
  if (render === undefined || others.length > 0) {
    console.error("brush-samples:build: the run did not write exactly one snapshot");
    process.exitCode = 1;
  } else {
    await Sharp(join(out, render)).jpeg({ quality: 85, mozjpeg: true, chromaSubsampling: "4:4:4" }).toFile(TARGET);
    console.log(`${TARGET}: ${statSync(TARGET).size} bytes`);
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
