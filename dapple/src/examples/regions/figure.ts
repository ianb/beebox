// Zoom in on a ladybird to reveal spots, then dew (docs/regions.md,
// Detail by width). The leaf, insect and additions share one camera.
import type { AcceptsDecl, ParamValues, RootDrawing, DrawTools } from "@ianb/dapple";
import { regions } from "@ianb/dapple/regions";

export const size = { width: 480, height: 350 };
export const accepts = {
  params: {
    zoom: { type: "number", default: 1, min: 1, max: 5, step: 0.1, label: "Zoom" },
  },
} as const satisfies AcceptsDecl;

const ink = "#252636";
const garden = regions({ key: "garden" }, [
  {
    key: "leaf", cullBox: { x: -230, y: -160, w: 460, h: 320 },
    draw: (d) => [
      d.path("M-210 100 Q-130 -145 210 -100 Q120 145 -210 100", { fill: "#61aa72" }),
      d.line(-210, 100, 210, -100, { stroke: "#abd574", strokeWidth: 4 }),
      [-120, -60, 0, 60, 120].map((x) => [-1, 1].map((s) => {
        const length = 60 - Math.abs(x) / 5;
        return d.line(x, -x / 2, x + 28 * s, -x / 2 - length * s, { stroke: "#abd574", strokeWidth: 2 });
      })),
    ],
  },
  {
    key: "ladybird", cullBox: { x: -34, y: -34, w: 68, h: 68 }, referenceWidth: 40,
    draw: (d) => [
      d.ellipse(2, 5, 21, 23, { fill: "#275d5177" }),
      [-1, 1].map((s) => [
        d.line(4 * s, -17, 11 * s, -29, { stroke: ink, strokeWidth: 1.4 }),
        d.circle(11 * s, -29, 1.6, { fill: ink }),
        [-9, 2, 13].map((y) => d.line(0, 0, s * 24, y, { stroke: ink, strokeWidth: 2 })),
      ]),
      d.circle(0, -15, 10, { fill: ink }),
      d.ellipse(0, 3, 20, 21, { fill: "#f64a34", stroke: ink, strokeWidth: 1 }),
      d.line(0, -18, 0, 24, { stroke: ink, strokeWidth: 1 }),
    ],
    details: [
      { key: "spots", minWidthPx: 60, draw: (d) => [-1, 1].map((s) => [
        d.circle(7 * s, -7, 3, { fill: ink }), d.circle(12 * s, 3, 4, { fill: ink }),
        d.circle(6 * s, 14, 3, { fill: ink }), d.circle(4 * s, -20, 1.6, { fill: "#fff9d8" }),
      ]) },
      { key: "dew", minWidthPx: 120, fadeOverPx: 40, draw: (d) => [2, 1, 0.7].map((r, i) => d.group({ translate: [-6 - 3 * i, 3 + 3 * i], scale: r }, [
        d.circle(0.2, 0.3, 1, { fill: "#9e2d32" }), d.circle(0, 0, 1, { fill: "#ff9679" }),
        d.circle(-0.3, -0.3, 0.32, { fill: "#fff" }),
      ])) },
    ],
  },
]);

export function draw(d: DrawTools, _model: undefined, { zoom }: ParamValues<typeof accepts.params>): RootDrawing {
  const w = d.width / zoom, h = d.height / zoom;
  const view = { x: -w / 2, y: -h / 2, w, h };
  return [
    d.background("#183f41"),
    d.group({ translate: [d.width / 2, d.height / 2], scale: zoom }, garden(d, { view, scale: zoom })),
  ];
}
