// Every brush preset in one picture: a thin stroke and a wide tapered stroke
// each, crossing a dark bar and a light bar so opacity, pickup and smearing
// show. Its render is docs/brush-samples.jpg, shown in docs/brush-strokes.md.
import type { AcceptsDecl, Drawing, RootDrawing, Style, DrawTools } from "@ianb/dapple";

export const accepts = {} as const satisfies AcceptsDecl;

const CELL = { w: 360, h: 92 };
const CAPTION = 26;
export const size = { width: CELL.w * 2, height: CELL.h * 6 + CAPTION };

type Preset = NonNullable<Style["brush"]> & string;
// [preset, thin strokeWidth, wide strokeWidth], inside each preset's typical range.
const ROWS: ReadonlyArray<readonly [Preset, number, number]> = [
  ["ink", 2, 8], ["marker", 8, 20], ["pencil", 2, 5], ["chalk", 8, 20],
  ["airbrush", 10, 24], ["wash", 10, 24], ["bristle", 12, 24], ["oil", 6, 24],
  ["acrylic", 6, 24], ["gouache", 6, 24], ["smudge", 10, 22], ["wet", 10, 22],
];
const PAINT = "#b0563a";

function cell(d: DrawTools, row: (typeof ROWS)[number], i: number): Drawing {
  const [brush, thin, wide] = row;
  const x = (i % 2) * CELL.w;
  const y = Math.floor(i / 2) * CELL.h;
  const mark = (yy: number, strokeWidth: number, pressure: "even" | "taper"): Drawing =>
    d.curve([[x + 16, yy + 4], [x + 110, yy - 7], [x + 220, yy + 6], [x + 344, yy - 4]], false, {
      brush, stroke: PAINT, strokeWidth, gesture: { pressure, wobble: 1 },
    });
  return [
    d.rect(x + 236, y + 24, 22, 62, { fill: "#1d2a44" }),
    d.rect(x + 282, y + 24, 22, 62, { fill: "#e3b23c" }),
    mark(y + 38, thin, "even"),
    mark(y + 68, wide, "taper"),
    d.text(`${brush} · strokeWidth ${thin}, ${wide}`, { x: x + 12, y: y + 17 }, { fontSize: 13, fill: "#222", valign: "baseline" }),
  ];
}

export function draw(d: DrawTools): RootDrawing {
  return d.group({ effects: { paper: 0.2 } }, [
    d.background("#f4efe2"),
    ROWS.map((row, i) => cell(d, row, i)),
    d.text("Each brush: an even stroke and a wide tapered stroke. The bars show what it does over paint already there.", { x: 12, y: size.height - 9 }, { fontSize: 13, fill: "#222", valign: "baseline" }),
  ]);
}
