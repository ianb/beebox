[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Diagram labels and leaders
<!-- Produced from dapple/facts/callouts.yaml at threshold topic; edit the base, not this file. -->

Calls: `d.callouts`, `d.placeLabels`, `u.placeLabels`.

Return `d.callouts(labels, { bounds, avoid })` after the drawing. Give each
label one line of `text` and an `anchor: [x, y]` **on the part**. Reuse the
point you drew. The leader ends there even if the label moves.

- `bounds: { x, y, w, h }` encloses both columns. Leave room at the sides.
  Optional `avoid` boxes of the same form keep labels off the drawing or
  title. Leaders can enter them. The default `gap` is 8 px.
- The nearer column wins unless space or crossings favor the other.
  Prefer a `side` of `"left"` or `"right"`, or pin the label’s **center**
  with `position: [x, y]`. A `name` makes the text a hit target.
- Options default to `fontSize: 15`, `fontWeight: "bold"`, sans-serif,
  dark `fill`, white `halo`, `leader: "elbow"` and `marker: "dot"`.
  Set `fontFamily` and `fontStyle` as for text. Try `leader: "straight"`,
  `marker: "arrow"` or `"none"`, `halo: "none"`, or a backing like
  `box: { fill: "#fff", radius: "pill" }` (a number sets a corner radius).

For positions, use `const layout = d.placeLabels(labels, options)` and
return `d.callouts(layout)`. In input order, each entry of `layout.labels`
has `text`, optional `name`, `anchor`, `side`, `center`, `bounds` including
halo and backing, and `leader` points. The types are `Label`, `LabelOptions`,
`PlacedLabel` and `LabelLayout`. In `init` or `update`, `u.placeLabels` gives
the same data. Measure in `draw` if fonts may load later.

Placement tries rows in two columns and can miss a solution. Check
`layout.problems` for conflicts. Drawing warns about them too. Make more
room or move a pin. List the parts in the manifest’s `description`.

## A plant cell

[Complete figure](../src/examples/callouts/figure.ts) with one box to avoid
and one pinned label. Run `dapple svg src/examples/callouts --out cell.svg`.

```ts
import type { DrawTools, Vec2 } from "@ianb/dapple";

export const size = { width: 840, height: 500 };
const cell = { x: 210, y: 80, w: 420, h: 370 };
const chloroplast: Vec2 = [287, 150];
const nucleolus: Vec2 = [292, 309];
const mitochondrion: Vec2 = [312, 398];

function chloroplastAt(d: DrawTools, center: Vec2, angle: number) {
  return d.group({ translate: center, rotate: angle }, [
    d.ellipse(0, 0, 44, 22, { fill: "#a5cf59", stroke: "#397248", strokeWidth: 2 }),
    d.line(-31, 0, 31, 0, { stroke: "#397248", strokeWidth: 2 }),
    [-23, 0, 23].map(x => [-7, -2, 3, 8].map(y =>
      d.roundRect(x - 7, y - 2, 14, 4, 2, { fill: "#397947" }))),
  ]);
}

export function draw(d: DrawTools) {
  return [
    d.background("#fffdf5"),
    d.text("Inside a plant cell", { x: 420, y: 18 },
      { fontSize: 28, fontWeight: "bold", align: "center", fill: "#173e38" }),
    d.roundRect(cell.x, cell.y, cell.w, cell.h, 68,
      { fill: "#80b59a", stroke: "#245b50", strokeWidth: 3 }),
    d.roundRect(228, 98, 384, 334, 50,
      { fill: "#fff1bd", stroke: "#226866", strokeWidth: 5 }),
    // The central vacuole curves around the nucleus.
    d.path("M362 142 C397 111 520 117 556 148 C600 186 573 266 539 287 C497 312 451 304 418 355 C388 393 363 361 373 323 C403 233 290 204 362 142 Z",
      { fill: "#a9dfe8", stroke: "#348ca3", strokeWidth: 2 }),
    d.path("M369 156 Q407 123 505 141", { stroke: "#e7fcfc", strokeWidth: 6 }),
    chloroplastAt(d, chloroplast, -24),
    chloroplastAt(d, [510, 397], -8),
    d.circle(305, 290, 57, { fill: "#b6a1d8", stroke: "#675589", strokeWidth: 3 }),
    d.circle(305, 290, 50, { stroke: "#e4d4ef", strokeWidth: 2 }),
    d.circle(...nucleolus, 18, { fill: "#61457e" }),
    d.group({ translate: mitochondrion, rotate: 9 }, [
      d.ellipse(0, 0, 40, 17, { fill: "#f5a66a", stroke: "#a14f3a", strokeWidth: 2 }),
      d.polyline([[-32, 0], [-22, -9], [-15, 9], [-5, -10], [4, 10], [13, -9], [21, 7], [30, -3]],
        { stroke: "#b05030", strokeWidth: 3 }),
    ]),
    [0, 9, 18, 27].map(dy => d.path(`M492 ${326 + dy} Q531 ${303 + dy} 564 ${326 + dy}`,
      { stroke: "#c56753", strokeWidth: 6 })),
    ([[484, 342], [573, 330], [577, 348], [495, 363]] as const).map(([x, y]) =>
      d.circle(x, y, 4, { fill: "#c56753" })),
    d.callouts([
      { text: "Chloroplast", anchor: chloroplast },
      { text: "Nucleus", anchor: [310, 264] },
      { text: "Nucleolus", anchor: nucleolus },
      { text: "Mitochondrion", anchor: mitochondrion },
      { text: "Cell wall", anchor: [590, 97], position: [688.5, 88] },
      { text: "Cell membrane", anchor: [612, 166] },
      { text: "Central vacuole", anchor: [498, 241] },
      { text: "Golgi apparatus", anchor: [532, 333] },
      { text: "Cytoplasm", anchor: [565, 408] },
    ], { bounds: { x: 12, y: 62, w: 816, h: 404 }, avoid: [cell] }),
  ];
}
```
