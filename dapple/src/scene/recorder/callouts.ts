// Lower to ordinary nodes so symbols, hit testing and SVG all see the same text.
import type { DrawTools, Drawing, DrawingNode, Label, LabelOptions, LabelLayout, PlacedLabel, Vec2 } from "../../core/tea.js";
import { labelText } from "../../core/callouts/layout.js";
import { normalize, sub } from "../../core/vector.js";

function arrow(label: PlacedLabel): Vec2[] {
  const [x, y] = label.anchor;
  const [dx, dy] = normalize(sub(label.anchor, label.leader.at(-2) ?? label.anchor));
  return [label.anchor, [x - 8 * dx + 3 * dy, y - 8 * dy - 3 * dx], [x - 8 * dx - 3 * dy, y - 8 * dy + 3 * dx]];
}

export function calloutsFor(d: DrawTools, warn: (key: string, message: string) => void): DrawTools["callouts"] {
  return (...args: [LabelLayout] | [readonly Label[], LabelOptions]) => {
    const layout = args.length === 1 ? args[0] : d.placeLabels(...args);
    for (const problem of layout.problems) warn(`callouts ${problem}`, `d.callouts: ${problem} (docs/callouts.md)`);
    return drawCallouts(d, layout);
  };
}

function drawCallouts(d: DrawTools, layout: LabelLayout): DrawingNode {
  const { style, labels } = layout;
  const { fill, halo, box, marker } = style;
  const lines: Drawing[] = [], ends: Drawing[] = [], words: Drawing[] = [];
  for (const label of labels) {
    const { leader, anchor, bounds: r, center: [x, y], name } = label;
    if (halo !== "none") lines.push(d.polyline(leader, { stroke: halo, strokeWidth: 3.5 }));
    lines.push(d.polyline(leader, { stroke: fill, strokeWidth: 1.25 }));
    const mark = halo === "none" ? { fill } : { fill, stroke: halo, strokeWidth: 1.25 };
    if (marker === "dot") ends.push(d.circle(...anchor, 3, mark));
    if (marker === "arrow") ends.push(d.polygon(arrow(label), mark));
    if (box) {
      const radius = box.radius === "pill" ? r.h / 2 : box.radius ?? 4;
      words.push(d.roundRect(r.x, r.y, r.w, r.h, radius, { fill: box.fill }));
    }
    words.push(d.text(label.text, { x, y }, { ...labelText(style), ...(name !== undefined && { name }) }));
  }
  return d.group({}, [lines, ends, words]);
}
