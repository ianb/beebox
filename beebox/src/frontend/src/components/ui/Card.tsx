import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { MaterialContext } from "./material";

export type CardPadding = "none" | "sm" | "md" | "lg";
export type CardBackground = "white" | "warm" | "info" | "transparent";
export type CardBorder = "none" | "subtle" | "default";
export type CardRounding = "none" | "default" | "lg";

export interface CardProps {
  children: ReactNode;
  /** Inner padding. Default `"md"` (1rem). */
  padding?: CardPadding;
  /** Background color. Default `"white"`. */
  background?: CardBackground;
  /** Border weight. Default `"default"` (warm-200). */
  border?: CardBorder;
  /** Corner rounding. Default `"lg"`. */
  rounding?: CardRounding;
  /** Drop shadow. Default false. */
  shadow?: boolean;
  /** Dim to indicate inactive/archived content. Default false. */
  muted?: boolean;
  /** Take background and border from the enclosing card's material (`white` becomes the raised sheet, `warm` the tint). Text primitives inside follow it (`useMaterial`). */
  material?: boolean;
  /** Outer-layout classes (margin, padding, flex item, sizing, position). */
  className?: string;
  /** Render as a different element. Use `"section"` (with `aria-label`) for landmark grouping. Default `"div"`. */
  as?: "div" | "section" | "article";
  /** Stable `bbx-` address for a landmark card (see lib/ui-scan). */
  id?: string;
  /** `"group"` (with `aria-labelledby`) names one of a repeated set of cards, so its controls are told apart by it rather than becoming another landmark. */
  role?: "group";
  "aria-label"?: string;
  "aria-labelledby"?: string;
  /** Marks the card as busy (e.g. still loading) for assistive tech. */
  "aria-busy"?: boolean;
}

const PADDING_CLASSES: Record<CardPadding, string> = {
  none: "",
  sm: "p-2",
  md: "p-4",
  lg: "p-6",
};

/**
 * An app surface brings its own ink: inside a dark card theme it would
 * otherwise inherit light ink. `bbx-app-panel` (themes/materials.css) resets
 * the material tokens too, for content that reads them in CSS (prose, figures).
 */
const BACKGROUND_CLASSES: Record<CardBackground, string> = {
  white: "bbx-app-panel bg-white text-warm-900",
  warm: "bbx-app-panel bg-warm-50 text-warm-900",
  info: "bbx-app-panel bg-info-50 text-warm-900",
  transparent: "",
};

const BORDER_CLASSES: Record<CardBorder, string> = {
  none: "",
  subtle: "border border-warm-200",
  default: "border border-warm-300",
};

const MATERIAL_BACKGROUND_CLASSES: Record<CardBackground, string> = {
  white: "bg-card-sheet",
  warm: "bg-card-tint",
  info: "bg-card-tint",
  transparent: "",
};

const MATERIAL_BORDER_CLASSES: Record<CardBorder, string> = {
  none: "",
  subtle: "border border-card-rule",
  default: "border border-card-rule",
};

const ROUNDING_CLASSES: Record<CardRounding, string> = {
  none: "",
  default: "rounded",
  lg: "rounded-lg",
};

export function Card({
  children,
  padding,
  background,
  border,
  rounding,
  shadow,
  muted,
  material,
  className,
  as: asArg,
  id,
  role,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-busy": ariaBusy,
}: CardProps) {
  padding = padding ?? "md";
  background = background ?? "white";
  border = border ?? "default";
  rounding = rounding ?? "lg";
  shadow = shadow ?? false;
  muted = muted ?? false;
  const Tag = asArg ?? "div";
  const classes = cn(
    PADDING_CLASSES[padding],
    material === true ? MATERIAL_BACKGROUND_CLASSES[background] : BACKGROUND_CLASSES[background],
    material === true ? MATERIAL_BORDER_CLASSES[border] : BORDER_CLASSES[border],
    ROUNDING_CLASSES[rounding],
    shadow ? "shadow" : "",
    muted ? "opacity-60" : "",
    className,
  );
  return <Tag id={id} role={role} className={classes} aria-label={ariaLabel} aria-labelledby={ariaLabelledBy} aria-busy={ariaBusy}>
    <MaterialContext.Provider value={material === true}>{children}</MaterialContext.Provider>
  </Tag>;
}
