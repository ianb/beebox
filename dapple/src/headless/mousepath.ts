import type { PointerDetails } from "../core/clicks.js";
import type { TeaScriptInput } from "./tea-inputs.js";
import { InputsFileError } from "./errors.js";

/** Most moves one `mousepath` may expand to: a minute at 60 ticks a second. */
const PATH_MOVES = 3600;

function readPoints(record: Record<string, unknown>, where: string): (readonly [number, number])[] {
  const points = record["points"];
  const ok = (p: unknown): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === "number" && Number.isFinite(n));
  if (!Array.isArray(points) || points.length < 2 || !points.every(ok)) throw new InputsFileError({ detail: `${where}: a mousepath's "points" must be a list of two or more [x, y] pairs of finite numbers` });
  return points;
}

/**
 * `{ tick, type: "mousepath", points, ticks }`: one `mousemove` a tick
 * from `tick` to `tick + ticks`, walking the polyline through `points` at
 * an even speed, first at its first point and last at its last. The moves
 * between are `quiet`: they do not make their tick a captured one.
 */
export function parsePathInput(params: { details: PointerDetails; sequence?: boolean; record: Record<string, unknown>; tick: number; where: string }): TeaScriptInput[] {
  const { record, tick, where } = params;
  const extra = Object.keys(record).filter((key) => !["tick", "type", "points", "ticks", "shift", "alt", "ctrl", "meta", "pointerType"].includes(key));
  if (extra.length > 0) throw new InputsFileError({ detail: `${where}: a mousepath takes "tick", "type", "points", "ticks" and the modifier keys and "pointerType"; got ${extra.map((k) => `"${k}"`).join(", ")}` });
  const { details } = params;
  const points = readPoints(record, where);
  const ticks = record["ticks"];
  if (params.sequence) {
    if (ticks !== undefined) throw new InputsFileError({ detail: `${where}: omit "ticks" in a sequence. Supply one point per move.` });
    if (points.length > PATH_MOVES) throw new InputsFileError({ detail: `${where}: at most ${PATH_MOVES} points` });
    return points.map(([x, y], i) => ({ type: "mousemove", tick: i, x, y, ...details, ...(i > 0 && i < points.length - 1 && { quiet: true }) }));
  }
  if (typeof ticks !== "number" || !Number.isInteger(ticks) || ticks < 1 || ticks >= PATH_MOVES) throw new InputsFileError({ detail: `${where}: a mousepath's "ticks" must be a whole number 1..${PATH_MOVES - 1}: the ticks it takes from its first point to its last` });
  const cum = [0];
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1] ?? [0, 0];
    const [bx, by] = points[i] ?? [0, 0];
    cum.push((cum[i - 1] ?? 0) + Math.hypot(bx - ax, by - ay));
  }
  const total = cum.at(-1) ?? 0;
  const round = (n: number): number => Math.round(n * 100) / 100;
  const at = (d: number): [number, number] => {
    let i = 1;
    while (i < points.length - 1 && (cum[i] ?? 0) < d) i++;
    const [ax, ay] = points[i - 1] ?? [0, 0];
    const [bx, by] = points[i] ?? [0, 0];
    const span = (cum[i] ?? 0) - (cum[i - 1] ?? 0);
    const t = span === 0 ? 1 : (d - (cum[i - 1] ?? 0)) / span;
    return [round(ax + (bx - ax) * t), round(ay + (by - ay) * t)];
  };
  return Array.from({ length: ticks + 1 }, (_, k) => {
    const [x, y] = at((total * k) / ticks);
    return k === 0 || k === ticks ? { tick: tick + k, type: "mousemove", x, y, ...details } : { tick: tick + k, type: "mousemove", x, y, quiet: true, ...details };
  });
}
