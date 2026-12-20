// Adapted from Rumpus. Delegate one image edit to the local Codex CLI.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { readImage, writeImage } from "./image.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string" },
    between: { type: "boolean" },
    ref: { type: "string" },
    flying: { type: "boolean" },
  },
});

function usage(): never {
  console.error('usage: node art.mjs pose <drawing.png> "<pose>" [--out file.png]');
  console.error('       node art.mjs pose --between <a.png> <b.png> ["<motion>"] [--ref original.png]');
  process.exit(2);
}

function slug(text: string): string {
  return text
    .toLowerCase()
    .replaceAll(/[^\da-z]+/g, "-")
    .slice(0, 40);
}

const work = mkdtempSync(path.join(tmpdir(), "dapple-pose-"));
const images: string[] = [];
/** Paper for cutouts: a scan's off-white, with a margin of 20% around the drawing. */
const PAPER = [252, 251, 246] as const;

/** Copies a PNG into the work folder, on paper if it has transparency. */
async function attach(file: string, name: string): Promise<string> {
  const png = await readImage(file);
  const dest = path.join(work, name);
  if (png.data.some((v, i) => i % 4 === 3 && v < 255)) {
    const margin = Math.round(Math.max(png.width, png.height) * 0.2);
    const width = png.width + 2 * margin,
      height = png.height + 2 * margin;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i += 4) data.set([...PAPER, 255], i);
    for (let y = 0; y < png.height; y++)
      for (let x = 0; x < png.width; x++) {
        const from = (y * png.width + x) * 4,
          to = ((y + margin) * width + x + margin) * 4;
        const alpha = png.data[from + 3]! / 255;
        for (let c = 0; c < 3; c++) data[to + c] = png.data[from + c]! * alpha + PAPER[c]! * (1 - alpha);
      }
    await writeImage(dest, { width, height, data });
  } else await writeImage(dest, png);
  images.push(name);
  return name;
}

const STYLE = "in exactly the same hand-drawn style, colors, proportions and line weight.";
const KEEP = `Keep the plain paper background with nothing else on it, the same canvas size, and the character the same size and ${
  values.flying === true
    ? "its body in the same place on the page (it is flying; there is no ground)"
    : "standing on the same ground line"
}.`;

let prompt: string;
let defaultName: string;
if (values.between === true) {
  const [a, b, motion] = positionals;
  if (a === undefined || b === undefined) usage();
  await attach(a, "a.png");
  await attach(b, "b.png");
  const ref = values.ref === undefined ? "" : await attach(values.ref, "ref.png");
  prompt = [
    "You are an animation in-betweener. Use your image editing tool.",
    `a.png and b.png are two key frames of the same character in a ${values.flying === true ? "wing-flap" : "walk"} cycle.`,
    `Draw the single in-between frame exactly halfway from a.png to b.png${motion === undefined ? "" : ` (${motion})`},`,
    STYLE,
    KEEP,
    ref === "" ? "" : "ref.png is the original drawing: match its line quality and colors exactly.",
    "Save the result as pose.png in the current directory.",
    "If you cannot generate or edit images, say exactly why and stop.",
  ].join(" ");
  defaultName = `${path.basename(a, ".png")}-to-${path.basename(b, ".png")}`;
} else {
  const [source, pose] = positionals;
  if (source === undefined || pose === undefined) usage();
  await attach(source, "source.png");
  prompt = [
    "Use your image editing tool on the attached drawing (source.png).",
    `Redraw the same character ${STYLE} Pose: ${pose}.`,
    KEEP,
    "Save the result as pose.png in the current directory.",
    "If you cannot generate or edit images, say exactly why and stop.",
  ].join(" ");
  defaultName = `${path.basename(source, ".png")}-${slug(pose)}`;
}

const out = path.resolve(values.out ?? path.join("out", "poses", `${defaultName}.png`));
const local = path.join(homedir(), ".local", "bin", "codex");
const codex = existsSync(local) ? local : "codex";
console.log(`Asking Codex for ${path.basename(out)} (a minute or two)…`);
execFileSync(
  codex,
  ["exec", "--skip-git-repo-check", "-s", "workspace-write", ...images.flatMap((i) => ["-i", i])],
  {
    cwd: work,
    input: prompt,
    stdio: ["pipe", "ignore", "inherit"],
    timeout: 10 * 60 * 1000,
  },
);
const made = path.join(work, "pose.png");
if (!existsSync(made)) {
  console.error(`Codex didn't produce pose.png (left in ${work}: ${readdirSync(work).join(", ")})`);
  process.exit(1);
}
mkdirSync(path.dirname(out), { recursive: true });
await readImage(made);
copyFileSync(made, out);
console.log(`Wrote ${path.relative(process.cwd(), out)}`);
