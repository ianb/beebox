// The renderer contract for resolved drawings. Keep the keys exhaustive over
// the public unions. The docs generator and manifest reader use these same rows.
import { BLEND_MODES, type BlendMode, type Effects } from "../core/compose.js";
import type { Brush, BrushKind } from "../core/brush/types.js";
import type { Gradient, GroupOptions, Light, Style, TextOptions, UseOptions } from "../core/paint.js";
import type { Geom, SceneNode } from "../scene/nodes.js";

const draws = { status: "draws", detail: "" } as const;
const different = (detail: string) => ({ status: "differs", detail } as const);
const missing = (detail: string) => ({ status: "unsupported", detail } as const);
interface Verdict { status: "draws" | "differs" | "unsupported"; detail: string }

const edges = different("Vector edges, joins and subpixel strokes use the viewer’s antialiasing.");
const adjustment = different("One sRGB adjustment per step. Intermediate rounding can differ.");
const lighting = missing("Lit groups draw unlit. SVG derives normals from alpha and lacks dapple’s material buffers, emission, cast shadows and tone curve.");
const geometry = {
  rect: edges, ellipse: edges, arc: edges, poly: edges, path: edges,
  "linear-gradient": different("The viewer interpolates stops and samples hard edges."),
  "radial-gradient": different("Ellipses use a gradient transform. Sampling can differ."),
} satisfies Record<Geom["kind"] | Gradient["kind"], Verdict>;

export const effects = {
  hue: adjustment, saturation: adjustment, brightness: adjustment, contrast: adjustment,
  grayscale: adjustment, sepia: adjustment, invert: adjustment,
  blur: different("Gaussian blur. Kernels and large-radius downsampling differ."),
  wash: different("Seeded displacement, grain, pooling and drying edges. Different noise and color boundaries, no backrun blooms."),
  hatching: different("Tiled lines follow absolute luminance. Spacing and angle round to whole cycles per tile. No group histogram, hand breaks or turns along contours."),
  paper: different("Same repeated paper texture. Transforms can resample the tile."),
  shader: missing("SVG cannot run WGSL. The layer draws without the custom shader."),
  glow: different("Blurred original alpha with the same strength curve. Blur and rounding differ."),
  shadow: different("Blurred original alpha. The GPU rounds offsets to device pixels."),
} satisfies Record<keyof Effects, Verdict>;

export const brushes = {
  ink: different("Round outlines with sampled pressure and fades. Marker gets one translucent coat per stroke, with round ends and no rim or limit on darkening between strokes."),
  stamp: different("Round dabs with pressure and flow. Pencil and chalk use a paper mask, lighter for pencil. Airbrush and wash use overlapping soft dabs. Overlap and transformed grain can differ."),
  bristle: missing("Stroke omitted. SVG lacks bristle strips, paint relief and pickup from earlier strokes."),
  smudge: missing("Stroke omitted. A smudge repeatedly samples the changing target."),
  wet: missing("Stroke omitted. Wet paint mixes with the changing target at each dab."),
} satisfies Record<Exclude<BrushKind, "smear"> | "smudge" | "wet", Verdict>;

const nodes = {
  background: draws, shape: edges, at: draws, group: draws, clip: different("Antialiased clip edges can show seams."),
  mask: draws, erase: draws, opacity: draws, isolate: draws,
  use: different("Nested placements keep vector coordinates. Only outer placements snap to device pixels."),
  symbol: draws, pixels: different("Embedded PNGs use viewer sampling."), image: different("Decoded pixels use viewer sampling."),
  tint: draws, multiply: draws,
  text: different("Real text at measured positions. Fonts, ligatures, halos and rasterization can differ."),
  debug: { ...draws, detail: "Only in the headless outline overlay." }, light: lighting, lighting, material: lighting,
  point: lighting, spot: lighting, directional: lighting,
  fill: draws, fillRule: draws, stroke: edges, strokeWidth: edges,
  strokeLinecap: edges, strokeLinejoin: edges, strokeMiterlimit: edges, strokeDasharray: edges, strokeDashoffset: edges,
  translate: draws, pivot: draws, rotate: draws, scale: draws, skew: draws, matrix: draws, clipRule: draws,
  align: draws, valign: draws, wrap: draws, fit: draws, lineHeight: draws, keepInside: draws,
  fontSize: draws, fontFamily: draws, fontStyle: draws, fontWeight: draws, halo: edges,
  name: { ...draws, detail: "Named drawings have accessible labels and titles." },
  gesture: different("Pressure and wobble use the same envelopes and seeds. Sampling precision differs."),
} satisfies Record<SceneNode["kind"] | Light["kind"] | Exclude<keyof (Style & GroupOptions & TextOptions & UseOptions),
  "effects" | "blend" | "brush" | "overlay" | "hitPad"> | "symbol" | "pixels" | "image", Verdict>;

export function brushFeature(b: Brush) {
  return b.kind === "smear" ? (b.color > 0 ? "wet" : "smudge") : b.kind;
}

// All GPU modes have CSS equivalents. Keep the mapping beside the published names.
const css = {
  normal: undefined, multiply: "multiply", screen: "screen", overlay: "overlay",
  darken: "darken", lighten: "lighten", "soft-light": "soft-light", "hard-light": "hard-light",
  "color-dodge": "color-dodge", "color-burn": "color-burn", add: "plus-lighter",
  difference: "difference", exclusion: "exclusion", hue: "hue", saturation: "saturation",
  color: "color", luminosity: "luminosity",
} satisfies Record<BlendMode, string | undefined>;

export function blendCss(mode: BlendMode): string | undefined {
  return css[mode];
}

export const coverage = [
  ...Object.entries(nodes).map(([name, svg]) => ({ feature: name, svg, gpu: draws })),
  ...Object.entries(geometry).map(([name, svg]) => ({ feature: name, svg, gpu: draws })),
  ...Object.entries(effects).map(([name, svg]) => ({ feature: "effects." + name, svg, gpu: draws })),
  ...Object.entries(brushes).map(([name, svg]) => ({ feature: "brush." + name, svg, gpu: draws })),
  ...BLEND_MODES.map(mode => ({ feature: "blend." + mode, svg: mode === "add" ? different("Requires CSS plus-lighter. Some standalone viewers use normal instead.") : draws, gpu: draws, css: blendCss(mode) ?? "normal" })),
];

const features = { ...brushes, ...effects, lighting };
export type UnsupportedKind = { [K in keyof typeof features]: typeof features[K]["status"] extends "unsupported" ? K : never }[keyof typeof features];
export const unsupportedKinds = Object.entries(features)
  .filter((entry): entry is [UnsupportedKind, ReturnType<typeof missing>] => entry[1].status === "unsupported")
  .map(([name]) => name);

export function unsupportedBrush(brush: Brush): UnsupportedKind | undefined {
  const key = brushFeature(brush);
  return unsupportedKinds.find(k => k === key);
}

export function unsupportedMessage(kind: UnsupportedKind): string {
  return `${kind} unsupported in SVG. ${features[kind].detail}`;
}
