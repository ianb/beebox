// Resolve SVG's image viewport once. Both renderers, layout and picking see
// the same transform of the decoded symbol and (for slice) the same clip.
import { SketchUsageError } from "../../core/errors.js";
import type { AtOptions, ImageBox, DrawingSymbol, Vec2 } from "../../core/paint.js";
import { checkNumbers } from "./checks.js";
import { checkKeys } from "./options.js";

const fraction = (alignment: string): number => alignment === "Min" ? 0 : alignment === "Max" ? 1 : 0.5;

export function fitImage(pic: DrawingSymbol, box: ImageBox): { at: AtOptions; clip?: Vec2[] } {
  checkKeys("image", { options: box, keys: ["x", "y", "width", "height", "preserveAspectRatio", "name", "hitPad"], what: "box key" });
  const { x = 0, y = 0, width, height, preserveAspectRatio = "xMidYMid meet", name, hitPad } = box;
  checkNumbers("image", { values: { x, y, width, height }, nonNegative: ["width", "height"] });
  const value: unknown = preserveAspectRatio;
  const match = typeof value === "string" ? /^(?:none|x(Min|Mid|Max)Y(Min|Mid|Max))(?: (meet|slice))?$/u.exec(value) : null;
  if (match === null) throw new SketchUsageError({ detail: `image: invalid preserveAspectRatio "${preserveAspectRatio}", expected none or an alignment such as xMidYMid with optional meet or slice` });
  const [, horizontal, vertical, mode] = match;
  const sx = width / pic.width;
  const sy = height / pic.height;
  const named = { ...(name === undefined ? {} : { name }), ...(hitPad === undefined ? {} : { hitPad }) };
  if (horizontal === undefined || vertical === undefined || width === 0 || height === 0) return { at: { ...named, translate: [x, y], scale: [sx, sy] } };
  const slice = mode === "slice";
  const scale = slice ? Math.max(sx, sy) : Math.min(sx, sy);
  const dx = (width - pic.width * scale) * fraction(horizontal);
  const dy = (height - pic.height * scale) * fraction(vertical);
  const at: AtOptions = { ...named, translate: [x + dx, y + dy], scale };
  return slice && sx !== sy ? { at, clip: [[x, y], [x + width, y], [x + width, y + height], [x, y + height]] } : { at };
}
