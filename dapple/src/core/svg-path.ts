// SVG 2 §9.3.9. Read one argument at a time: in "A10 10 0 0110 20"
// the two flags take one digit each, even though a number would eat four.
import { SketchUsageError } from "./errors.js";
import type { PathCommand, Vec2 } from "./paint.js";

class Reader {
  pos = 0;
  readonly #number = /[+-]?(?:\d*\.\d+|\d+)(?:[Ee][+-]?\d+)?/y;
  constructor(readonly data: string, readonly call: string) {}

  get next(): string {
    return this.data.charAt(this.pos);
  }

  fail(expected: string, at?: number): never {
    const pos = at ?? this.pos;
    const got = pos === this.data.length ? "end of path" : JSON.stringify(this.data.charAt(pos));
    throw new SketchUsageError({ detail: `${this.call}: SVG path at position ${pos} (zero-based) expected ${expected}, got ${got}` });
  }

  space(): void {
    while (/[\t\n\f\r ]/.test(this.next)) this.pos++;
  }

  separator(required?: boolean): void {
    const before = this.pos;
    this.space();
    if (this.next === ",") {
      this.pos++;
      this.space();
    }
    if (required && this.pos === before) this.fail("a space or comma before the arc flags");
  }

  repeat(): boolean {
    this.space();
    if (!/[\d+,.-]/.test(this.next)) return false;
    this.separator();
    return true;
  }

  number(): number {
    this.#number.lastIndex = this.pos;
    const match = this.#number.exec(this.data);
    if (match === null) this.fail("a number");
    const n = Number(match[0]);
    if (!Number.isFinite(n)) this.fail("a finite number");
    this.pos = this.#number.lastIndex;
    if (/[Ee]/.test(this.next)) {
      this.pos++;
      if (/[+-]/.test(this.next)) this.pos++;
      this.fail("exponent digits");
    }
    return n;
  }

  pair(offset: Vec2): Vec2 {
    const x = offset[0] + this.number();
    this.separator();
    return [x, offset[1] + this.number()];
  }

  // Relative offsets, reflected controls and radius correction can overflow.
  checkFinite(...[out, first, pos]: [PathCommand[], number, number]): void {
    for (let i = first; i < out.length; i++) {
      if (out[i]?.some((n) => typeof n === "number" && !Number.isFinite(n))) this.fail("finite path coordinates", pos);
    }
  }

  flag(name: string): boolean {
    const ch = this.next;
    if (ch !== "0" && ch !== "1") this.fail(`${name} flag (0 or 1)`);
    this.pos++;
    return ch === "1";
  }
}

/** The recorder owns the result. Relative coordinates, shorthand and arcs end here. */
export function parsePath(data: string, call: string): PathCommand[] {
  const r = new Reader(data, call);
  const out: PathCommand[] = [];
  const origin: Vec2 = [0, 0];
  let point = origin, start = point;
  let cubic: Vec2 | undefined, quad: Vec2 | undefined;
  r.space();
  if (r.next !== "" && !/[Mm]/.test(r.next)) r.fail("M or m to start the path");
  while (r.next !== "") {
    const commandPos = r.pos;
    const letter = r.next;
    if (!/[A-Za-z]/.test(letter)) r.fail("a path command");
    let op = letter.toUpperCase();
    const relative = letter !== op;
    r.pos++;
    r.space();
    if (op === "Z") {
      out.push(["Z"]);
      point = start;
      cubic = quad = undefined;
      continue;
    }
    // A comma can separate argument sets, but cannot follow a command letter.
    do {
      const pos = r.pos;
      const [x, y] = point;
      const offset = relative ? point : origin;
      const reflect = (p: Vec2 | undefined): Vec2 => p === undefined ? point : [x + (x - p[0]), y + (y - p[1])];
      let nextCubic: Vec2 | undefined, nextQuad: Vec2 | undefined;
      const first = out.length;
      switch (op) {
        case "M":
          start = point = r.pair(offset);
          out.push(["M", ...point]);
          op = "L";
          break;
        case "L":
        case "H":
        case "V":
          point = op === "H" ? [offset[0] + r.number(), y] : op === "V" ? [x, offset[1] + r.number()] : r.pair(offset);
          out.push(["L", ...point]);
          break;
        case "C":
        case "S": {
          const c1 = op === "C" ? r.pair(offset) : reflect(cubic);
          if (op === "C") r.separator();
          nextCubic = r.pair(offset);
          r.separator();
          point = r.pair(offset);
          out.push(["C", ...c1, ...nextCubic, ...point]);
          break;
        }
        case "Q":
        case "T":
          nextQuad = op === "Q" ? r.pair(offset) : reflect(quad);
          if (op === "Q") r.separator();
          point = r.pair(offset);
          out.push(["Q", ...nextQuad, ...point]);
          break;
        case "A": {
          const rx = Math.abs(r.number());
          r.separator();
          const ry = Math.abs(r.number());
          r.separator();
          const degrees = r.number();
          r.separator(true);
          const large = r.flag("large-arc");
          r.separator();
          const sweep = r.flag("sweep");
          r.separator();
          const to = r.pair(offset);
          if (!to.every(Number.isFinite)) r.fail("finite path coordinates", pos);
          arc(out, { from: point, to, rx, ry, degrees, large, sweep });
          point = to;
          break;
        }
        default:
          r.fail("a path command", commandPos);
      }
      r.checkFinite(out, first, pos);
      // Reflect only a control from the matching source command, never an arc's cubic.
      cubic = nextCubic;
      quad = nextQuad;
    } while (r.repeat());
  }
  return out;
}

interface Arc {
  from: Vec2;
  to: Vec2;
  rx: number;
  ry: number;
  degrees: number;
  large: boolean;
  sweep: boolean;
}

/** SVG 2 implementation notes B.2.4–5, in the ellipse's unit circle. */
function arc(out: PathCommand[], a: Arc): void {
  const [x, y] = a.from, [endX, endY] = a.to;
  if (x === endX && y === endY) return;
  let { rx, ry } = a;
  if (rx === 0 || ry === 0) {
    out.push(["L", endX, endY]);
    return;
  }
  const deg = a.degrees % 360, phi = deg * Math.PI / 180;
  const cos = Math.abs(deg % 180) === 90 ? 0 : Math.cos(phi);
  const sin = deg % 180 === 0 ? 0 : Math.sin(phi);
  const dx = x / 2 - endX / 2, dy = y / 2 - endY / 2;
  const u = (cos * dx + sin * dy) / rx, v = (cos * dy - sin * dx) / ry;
  const half = Math.hypot(u, v);
  // The normalized half-chord cannot exceed one radius. Enlarge both axes together.
  if (half > 1) {
    rx *= half;
    ry *= half;
  }
  const len = Math.min(1, half);
  const height = (a.large === a.sweep ? -1 : 1) * Math.sqrt((1 - len) * (1 + len));
  // Unit vector from the chosen center to the start, then its signed rotation.
  const sx = (u / half) * len - (v / half) * height;
  const sy = (v / half) * len + (u / half) * height;
  const small = 2 * Math.asin(len);
  const angle = (a.sweep ? 1 : -1) * (a.large ? 2 * Math.PI - small : small);

  // Tangent cubics at most 11.25 degrees each: radial error < 1.1e-9 of
  // the larger radius, even when the recorded symbol is later magnified.
  const n = Math.max(1, Math.ceil(Math.abs(angle) / (Math.PI / 16)));
  const step = angle / n, k = 4 / 3 * Math.tan(step / 4);
  const map = (i: number, j: number): Vec2 => [rx * i * cos - ry * j * sin, rx * i * sin + ry * j * cos];
  let p = a.from, tangent = map(-sy, sx);
  for (let i = 1; i <= n; i++) {
    const t = i * step;
    // Measure from the start, avoiding center + radius cancellation on shallow arcs.
    const s = Math.sin(t), c = -2 * Math.sin(t / 2) ** 2;
    const du = sx * c - sy * s, dv = sx * s + sy * c;
    const delta = map(du, dv);
    const q: Vec2 = i === n ? a.to : [x + delta[0], y + delta[1]];
    const next = map(-(sy + dv), sx + du);
    out.push(["C", p[0] + k * tangent[0], p[1] + k * tangent[1], q[0] - k * next[0], q[1] - k * next[1], ...q]);
    p = q;
    tangent = next;
  }
}
