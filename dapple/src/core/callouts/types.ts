import type { FontFaceOptions, Vec2 } from "../paint.js";
import type { Rect } from "../point-tests.js";

export interface Label {
  text: string;
  /** Point on the part. The layout never moves it. */
  anchor: Vec2;
  /** Preferred column, normally the nearer one. */
  side?: "left" | "right";
  /** Pin the center of the label here, even if it conflicts. */
  position?: Vec2;
  /** Optional hit target on the text. */
  name?: string;
}

export interface LabelOptions extends FontFaceOptions {
  /** Outer rectangle for both columns, in the drawing's coordinates. */
  bounds: Rect;
  /** Boxes for labels to stay clear of. Leaders can enter them. */
  avoid?: readonly Rect[];
  /** Clearance between labels and from the edges and obstacles. Default 8. */
  gap?: number;
  fontSize?: number;
  fontFamily?: string;
  /** Color for text, leaders and markers. */
  fill?: string;
  /** Outline color under text and leaders. Use "none" to turn it off. */
  halo?: string;
  leader?: "straight" | "elbow";
  marker?: "dot" | "arrow" | "none";
  /** Optional backing behind each label. */
  box?: { fill: string; radius?: number | "pill" };
}

export interface PlacedLabel {
  text: string;
  name?: string;
  anchor: Vec2;
  side: "left" | "right";
  center: Vec2;
  /** Includes the halo and any backing. */
  bounds: Rect;
  /** From the label to the anchor, including the bend if present. */
  leader: readonly Vec2[];
}

/** Plain data, safe to keep in the model. */
export interface LabelLayout {
  /** Same order as the input. */
  labels: readonly PlacedLabel[];
  problems: readonly string[];
  style: Required<Omit<LabelOptions, "bounds" | "avoid" | "gap" | "box">> & Pick<LabelOptions, "box">;
}
