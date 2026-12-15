// Named brush presets and brush validation.
import { SketchUsageError } from "../errors.js";
import { BLEND_MODES, type BlendMode } from "../compose.js";
import type { BristleBrush, Brush, BrushKind, BrushOverrides, InkBrush, PaintMedium, SmearBrush, StampBrush } from "./types.js";

const INK: InkBrush = { kind: "ink", opacity: 1, grain: 0, thinning: 0.75 };

const PENCIL: StampBrush = {
  kind: "stamp",
  opacity: 1,
  grain: 1,
  tip: "hard",
  spacing: 0.12,
  flow: 1,
  sizeByPressure: 0.035,
  opacityByPressure: 0,
  scatter: 0.025,
  sizeJitter: 0.24,
};

const BRISTLE: BristleBrush = {
  kind: "bristle",
  opacity: 1,
  grain: 0,
  bristles: 12,
  flow: 1,
  load: 0.8,
  spread: 0.9,
};

/**
 * Paint bodies (`medium`): opaque, no paper grain (it would let the ground through), bristle
 * count chosen by width up to `bristles`. Oil is the round-5 prototype's brush (plan:dapple-oil-paint-effects).
 */
const PAINT = { kind: "bristle", opacity: 1, grain: 0, bristles: 22, flow: 1, spread: 0.45 } as const;
const OIL: BristleBrush = { ...PAINT, medium: "oil", load: 1.4, pickup: 0.5 };
const ACRYLIC: BristleBrush = { ...PAINT, medium: "acrylic", load: 0.83, pickup: 0 };
const GOUACHE: BristleBrush = { ...PAINT, medium: "gouache", load: 2, pickup: 0 };

/** Alcohol dye from a chisel nib. The draw shader limits build-up. */
const MARKER: InkBrush = { kind: "ink", opacity: 1, grain: 0, thinning: 0, blend: "multiply" };

const CHALK: StampBrush = {
  kind: "stamp",
  opacity: 1,
  grain: 1,
  tip: "hard",
  spacing: 0.1,
  flow: 1,
  sizeByPressure: 0.055,
  opacityByPressure: 0,
  scatter: 0.055,
  sizeJitter: 0.105,
};

/** A soft, even spray with no paper texture: gradients and glows. */
const AIRBRUSH: StampBrush = {
  kind: "stamp",
  opacity: 1,
  grain: 0,
  tip: "soft",
  spacing: 0.1,
  flow: 0.14,
  sizeByPressure: 0.2,
  opacityByPressure: 0.8,
  scatter: 0,
  sizeJitter: 0,
};

/** A broad, soft-edged, translucent wash for shadows and tone. */
const WASH: StampBrush = {
  kind: "stamp",
  opacity: 0.4,
  grain: 0,
  tip: "soft",
  spacing: 0.08,
  flow: 1,
  sizeByPressure: 0.25,
  opacityByPressure: 0.4,
  scatter: 0,
  sizeJitter: 0,
};

/** Drags the drawing under it along the stroke; lays down no color of its own. */
const SMUDGE: SmearBrush = {
  kind: "smear",
  opacity: 1,
  grain: 0.1,
  tip: "soft",
  spacing: 0.1,
  flow: 0.9,
  sizeByPressure: 0.3,
  opacityByPressure: 0.6,
  strength: 0.93,
  color: 0,
};

/** Wet paint: lays down the stroke color and mixes it with the paint it crosses. */
const WET: SmearBrush = {
  kind: "smear",
  opacity: 1,
  grain: 0.2,
  tip: "hard",
  spacing: 0.1,
  flow: 0.85,
  sizeByPressure: 0.4,
  opacityByPressure: 0.3,
  strength: 0.7,
  color: 0.3,
};

export const BRUSH_PRESETS = {
  ink: INK,
  marker: MARKER,
  pencil: PENCIL,
  chalk: CHALK,
  airbrush: AIRBRUSH,
  wash: WASH,
  bristle: BRISTLE,
  oil: OIL,
  acrylic: ACRYLIC,
  gouache: GOUACHE,
  smudge: SMUDGE,
  wet: WET,
} as const satisfies Record<string, Brush>;

/** A preset name accepted by `brush()`. */
export type BrushName = keyof typeof BRUSH_PRESETS;

const PRESET_NAMES = Object.keys(BRUSH_PRESETS).join(", ");

/** Fields each kind accepts, with the numeric range of each (undefined = not numeric). */
const UNIT: readonly [number, number] = [0, 1];
const KIND_FIELDS: Record<BrushKind, Record<string, readonly [number, number] | undefined>> = {
  ink: { opacity: UNIT, grain: UNIT, blend: undefined, thinning: UNIT, opacityByPressure: UNIT },
  stamp: {
    opacity: UNIT,
    grain: UNIT,
    blend: undefined,
    tip: undefined,
    spacing: [0.02, 10],
    flow: UNIT,
    sizeByPressure: UNIT,
    opacityByPressure: UNIT,
    scatter: [0, 10],
    sizeJitter: UNIT,
    hueJitter: [0, 180],
    lightJitter: UNIT,
  },
  smear: {
    opacity: UNIT,
    grain: UNIT,
    tip: undefined,
    spacing: [0.02, 10],
    flow: UNIT,
    sizeByPressure: UNIT,
    opacityByPressure: UNIT,
    strength: UNIT,
    color: UNIT,
  },
  bristle: { opacity: UNIT, grain: UNIT, blend: undefined, bristles: [1, 64], flow: UNIT, load: [0.01, 10], spread: UNIT, hueJitter: [0, 180], lightJitter: UNIT, medium: undefined, pickup: UNIT },
};

const BLENDS: readonly BlendMode[] = BLEND_MODES;
/** The paint media, in the order the shaders number them from 1 (shader-bristle.ts, shader-mark.ts). */
export const PAINT_MEDIA: readonly PaintMedium[] = ["oil", "acrylic", "gouache"];
const MEDIA_LIST = PAINT_MEDIA.map((m) => `"${m}"`).join(", ");

function isBrushName(name: string): name is BrushName {
  return Object.hasOwn(BRUSH_PRESETS, name);
}

function checkField(kind: BrushKind, entry: readonly [string, unknown]): void {
  const [key, value] = entry;
  const fields = KIND_FIELDS[kind];
  if (key === "kind") return;
  if (!Object.hasOwn(fields, key)) {
    throw new SketchUsageError({ detail: `brush field "${key}" does not apply to a ${kind} brush (fields: ${Object.keys(fields).join(", ")})` });
  }
  const range = fields[key];
  if (key === "blend" && !new Set<unknown>(BLENDS).has(value)) {
    throw new SketchUsageError({ detail: `brush blend "${String(value)}" is not one of: ${BLENDS.join(", ")}` });
  }
  if (key === "medium" && !new Set<unknown>(PAINT_MEDIA).has(value)) {
    throw new SketchUsageError({ detail: `brush medium must be one of ${MEDIA_LIST}, got ${JSON.stringify(value)}` });
  }
  if (key === "tip" && value !== "hard" && value !== "soft") {
    throw new SketchUsageError({ detail: 'brush tip must be "hard" or "soft"' });
  }
  if (range === undefined) return;
  if (typeof value !== "number" || !Number.isFinite(value) || value < range[0] || value > range[1]) {
    throw new SketchUsageError({ detail: `brush ${key} must be a number in ${range[0]}..${range[1]}, got ${String(value)}` });
  }
}

// The named nib travels with the resolved brush, including in structural
// cache keys. Attach it only after validating the author's fields.
export const NIB = { marker: 1, pencil: 2, chalk: 3, wash: 4, bristle: 5 } as const;

export function nibOf(brush: Brush): number {
  return "nib" in brush && typeof brush.nib === "number" ? brush.nib : 0;
}

/** Resolve `brush(name | Brush, overrides?)` to a validated brush. */
export function resolveBrush(base: BrushName | Brush, overrides: BrushOverrides | undefined): Brush {
  let brush: Brush;
  if (typeof base === "string") {
    if (!isBrushName(base)) throw new SketchUsageError({ detail: `unknown brush "${String(base)}" (presets: ${PRESET_NAMES})` });
    brush = BRUSH_PRESETS[base];
  } else {
    if (!Object.hasOwn(KIND_FIELDS, base.kind)) throw new SketchUsageError({ detail: `unknown brush kind "${String(base.kind)}"` });
    brush = base;
  }
  // A copy: a whole brush object the figure changes later does not change a stroke already recorded.
  const merged: Brush = { ...brush, ...overrides };
  for (const entry of Object.entries(merged)) checkField(merged.kind, entry);
  if (merged.kind === "bristle" && merged.medium === undefined && (merged.pickup ?? 0) > 0) {
    throw new SketchUsageError({ detail: `brush pickup needs a medium (${MEDIA_LIST}), or a paint preset: "oil", "acrylic" or "gouache"` });
  }
  // Like spread on a paint body, grain is valid for the kind but has
  // no effect on these presets. Keep the same rule in SVG.
  if (base === "marker" || (base === "bristle" && !overrides?.medium)) {
    return Object.assign(merged, { grain: 0, nib: NIB[base] });
  }
  if (base === "wash") Object.assign(merged, { grain: 0 });
  // A color-jittered dab needs all three color channels. A change
  // of tip also asks for ordinary round hard or soft dabs.
  if ((base === "pencil" || base === "chalk" || base === "wash") && merged.kind === "stamp" &&
      !merged.hueJitter && !merged.lightJitter && merged.tip === BRUSH_PRESETS[base].tip) {
    return Object.assign(merged, { nib: NIB[base] });
  }
  return merged;
}
