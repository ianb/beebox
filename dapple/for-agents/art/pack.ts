// Adapted from Rumpus. Cut out and register drawings, then preview the loop.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { readImage, writeImage } from "./image.ts";
import { contentBounds, crop, cutout, DEFAULT_CUTOUT, type Pixels, removePaper } from "./cutout.ts";
import { DEFAULT_SPECKS, removeSpecks } from "./specks.ts";
import { registerFrames } from "./frames.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    label: { type: "string" },
    seq: { type: "string", multiple: true },
    title: { type: "string" },
    note: { type: "string" },
    fixed: { type: "boolean" },
    holes: { type: "boolean" },
  },
});
const [name, ...files] = positionals;
if (name === undefined || files.length === 0) {
  console.error('usage: node art.mjs frames <name> <frame.png>... [--label "A,B"] [--seq "Keys=0,2"]');
  process.exit(2);
}

if (!/^[a-zA-Z0-9_-]+$/.test(name))
  throw Error("Use letters, digits, underscores or hyphens for the take name");
const dir = path.join("out", "frames", name);
mkdirSync(dir, { recursive: true });
const options = { ...DEFAULT_CUTOUT, holes: values.holes === true };

/** Cut out in place, then cropped to the box that holds every frame. */
function inPlace(images: readonly Pixels[]): Pixels[] {
  if (images.some((i) => i.width !== images[0]?.width || i.height !== images[0]?.height))
    throw Error("--fixed needs matching canvas dimensions");
  const clear = images.map((image) => removeSpecks(removePaper(image, options), DEFAULT_SPECKS).image);
  const boxes = clear.flatMap((image) => {
    const box = contentBounds(image);
    return box === null ? [] : [box];
  });
  if (!boxes.length) throw Error("No drawing left after paper removal");
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.03);
  return clear.map((image) =>
    crop(image, { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 }),
  );
}

const images = await Promise.all(files.map(readImage));
const frames = values.fixed
  ? inPlace(images)
  : registerFrames(
      images.map((image) => cutout(image, options)),
      480,
    );
for (const [i, frame] of frames.entries()) await writeImage(path.join(dir, `frame-${i}.png`), frame);

const labels = values.label?.split(",") ?? files.map((f) => path.basename(f, ".png"));
// The first --seq plays first; "All frames" comes last.
const sequences = [
  ...(values.seq ?? []).map((s) => {
    const [seqName = s, order = ""] = s.split("=");
    return { name: seqName, order: order.split(",").map(Number) };
  }),
  { name: "All frames", order: frames.map((_, i) => i) },
];
const data = {
  title: values.title ?? name,
  note: values.note ?? "",
  frames: frames.map((_, i) => ({ src: `frame-${i}.png`, label: labels[i] ?? String(i) })),
  sequences,
};
const template = readFileSync(new URL("./flipbook.html", import.meta.url), "utf8");
writeFileSync(
  path.join(dir, "index.html"),
  template
    .replace("/*DATA*/ null", () => JSON.stringify(data).replaceAll("<", "\\u003c"))
    .replace("<!--TITLE-->", () => data.title.replaceAll("&", "&amp;").replaceAll("<", "&lt;")),
);
console.log(`Wrote ${frames.length} frames and ${path.join(dir, "index.html")}`);
