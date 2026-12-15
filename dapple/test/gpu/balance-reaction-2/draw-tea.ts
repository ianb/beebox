// Painting for the balancing sketch. `paint` draws one frame from the model
// and the analysis of the current numbers.
import type { DeepReadonly, Drawing, Style, TextOptions, Vec2, DrawTools } from "@ianb/dapple";
import { ELEMENTS, formulaParts } from "./chem-tea.js";
import type { Analysis, El, Molecule, Slot, Tally } from "./chem-tea.js";
import { ARROW_GAP, BANNER, EQUATION, HEADER, SYMBOL, TALLY, tallyRow, W } from "./layout-tea.js";
import type { Box } from "./layout-tea.js";

export interface Model {
  tick: number;
  /** The element under the pointer in the tally. */
  hover: El | null;
  /** The element the learner clicked to keep lit. */
  pinned: El | null;
  /** The tick the current balanced answer was first reached, or null. */
  balancedAt: number | null;
  /** Which answer `balancedAt` belongs to (reaction + numbers). */
  balancedKey: string;
}

const FONT = "Trebuchet MS, Verdana, sans-serif";
const PAGE = "#fbf7ee";
const INK = "#1f2937";
const MUTED = "#6b7280";
const GOOD = "#16a34a";
const GOOD_FILL = "#22c55e";
const BAD = "#dc2626";
const BAD_FILL = "#f87171";

const CARD: Style = { fill: "#fffdf8", stroke: "#e7dcc6", strokeWidth: 1.5 };
const T: TextOptions = { fontFamily: FONT, fill: INK, fontSize: 14 };

interface Frame {
  model: DeepReadonly<Model>;
  analysis: Analysis;
}

function focusOf(model: DeepReadonly<Model>): El | null {
  return model.hover ?? model.pinned;
}

// ── formulas with real subscripts ────────────────────────────────────

function formulaWidth(d: DrawTools, formula: string, size: number): number {
  let w = 0;
  for (const part of formulaParts(formula)) {
    w += d.textWidth(part.symbol, { ...T, fontSize: size, fontWeight: "bold" });
    if (part.sub !== "") w += d.textWidth(part.sub, { ...T, fontSize: size * 0.62, fontWeight: "bold" });
  }
  return w;
}

/** Draw `formula` with its left end at x and its baseline at y. */
function drawFormula(d: DrawTools, formula: string, at: { x: number; y: number; fontSize: number; fill: string }): Drawing {
  const out: Drawing[] = [];
  let x = at.x;
  for (const part of formulaParts(formula)) {
    const big: TextOptions = { ...T, fontSize: at.fontSize, fontWeight: "bold", fill: at.fill, valign: "baseline" };
    out.push(d.text(part.symbol, { x, y: at.y }, big));
    x += d.textWidth(part.symbol, big);
    if (part.sub !== "") {
      const small: TextOptions = { ...big, fontSize: at.fontSize * 0.62 };
      out.push(d.text(part.sub, { x, y: at.y + at.fontSize * 0.22 }, small));
      x += d.textWidth(part.sub, small);
    }
  }
  return out;
}

// ── header ───────────────────────────────────────────────────────────

function drawHeader(d: DrawTools, analysis: Analysis): Drawing {
  const out: Drawing[] = [];
  out.push(d.line(34, HEADER.y + 38, 290, HEADER.y + 36, { stroke: "#fde68a", strokeWidth: 14, brush: "marker", gesture: { seed: 3, wobble: 1.5 } }));
  out.push(d.text("Balance the equation", { x: 32, y: HEADER.y + 12 }, { ...T, fontSize: 26, fontWeight: "bold" }));
  out.push(d.text(analysis.reaction.story, { x: 32, y: HEADER.y + 44 }, { ...T, fontSize: 14, fill: MUTED }));
  out.push(d.text("Reaction", { x: 548, y: HEADER.y + 33 }, { ...T, fontSize: 14, fontWeight: "bold", align: "right", valign: "middle" }));
  d.control("reaction", { x: 560, y: HEADER.y + 16, w: W - 32 - 560, h: 34, fontSize: 15 });
  return out;
}

// ── equation row with the number boxes ───────────────────────────────

const BOX_W = 56;
const BOX_H = 44;
const EQ_SIZE = 30;

function drawArrow(d: DrawTools, x: number, y: number, color: string): Drawing {
  const style: Style = { stroke: color, strokeWidth: 3.5 };
  return [
    d.line(x, y, x + 34, y, style),
    d.path([["M", x + 24, y - 9], ["L", x + 35, y], ["L", x + 24, y + 9]], style),
  ];
}

function equationItems(d: DrawTools, analysis: Analysis): { width: number; plus: number } {
  const plus = d.textWidth(" + ", { ...T, fontSize: EQ_SIZE });
  let width = 0;
  const all = [...analysis.left, ...analysis.right];
  for (const slot of all) width += BOX_W + 8 + formulaWidth(d, slot.molecule.formula, EQ_SIZE);
  width += (all.length - 2) * plus + 64;
  return { width, plus };
}

function drawUnusedSlot(d: DrawTools, right: number, rowY: number): Drawing {
  const x = right - 196;
  return [
    d.roundRect(x, rowY, BOX_W, BOX_H, 6, { fill: "#f3f4f6", stroke: "#d1d5db", strokeWidth: 1.5 }),
    d.line(x + 10, rowY + BOX_H - 10, x + BOX_W - 10, rowY + 10, { stroke: "#9ca3af", strokeWidth: 2 }),
    d.text("4th box not used:\nthis reaction has\nonly 3 substances", { x: x + BOX_W + 10, y: rowY + BOX_H / 2 }, {
      ...T,
      fontSize: 12,
      fill: MUTED,
      valign: "middle",
    }),
  ];
}

/** A slot's box and formula, and the x where the slot ends. */
function drawSlot(d: DrawTools, slot: Slot, at: { x: number; rowY: number; mid: number }): { drawing: Drawing; end: number } {
  const box = d.roundRect(at.x - 4, at.rowY - 4, BOX_W + 8, BOX_H + 8, 9, { fill: "#fef3c7", stroke: "#f59e0b", strokeWidth: 1.5 });
  d.control(`c${slot.index + 1}`, { x: at.x, y: at.rowY, w: BOX_W, h: BOX_H, fontSize: 24, align: "center", bold: true });
  const fx = at.x + BOX_W + 8;
  const formula = drawFormula(d, slot.molecule.formula, { x: fx, y: at.mid + EQ_SIZE * 0.36, fontSize: EQ_SIZE, fill: INK });
  return { drawing: [box, formula], end: fx + formulaWidth(d, slot.molecule.formula, EQ_SIZE) };
}

function drawEquation(d: DrawTools, frame: Frame): Drawing {
  const out: Drawing[] = [];
  const { analysis } = frame;
  out.push(d.roundRect(EQUATION.x, EQUATION.y, EQUATION.w, EQUATION.h, 14, CARD));
  const four = analysis.left.length + analysis.right.length === 4;
  out.push(d.text("Type how many of each molecule (1 to 12) in the yellow boxes.", { x: EQUATION.x + 16, y: EQUATION.y + 10 }, {
    ...T,
    fontSize: 13,
    fill: MUTED,
  }));
  const rowY = EQUATION.y + 36;
  const mid = rowY + BOX_H / 2;
  const right = EQUATION.x + EQUATION.w - 16;
  const span = four ? EQUATION.w : EQUATION.w - 200;
  const { width, plus } = equationItems(d, analysis);
  let x = EQUATION.x + (span - width) / 2;
  const sides = [analysis.left, analysis.right];
  for (const [s, side] of sides.entries()) {
    for (const [i, slot] of side.entries()) {
      if (i > 0) {
        out.push(d.text(" + ", { x, y: mid }, { ...T, fontSize: EQ_SIZE, fill: MUTED, valign: "middle" }));
        x += plus;
      }
      const drawn = drawSlot(d, slot, { x, rowY, mid });
      out.push(drawn.drawing);
      x = drawn.end;
    }
    if (s === 0) {
      out.push(drawArrow(d, x + 15, mid, analysis.balanced ? GOOD : INK));
      x += 64;
    }
  }
  if (!four) out.push(drawUnusedSlot(d, right, rowY));
  return out;
}

// ── molecules ────────────────────────────────────────────────────────

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function boundsOf(m: Molecule): Bounds {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const atom of m.atoms) {
    const r = ELEMENTS[atom.el].r;
    b.minX = Math.min(b.minX, atom.x - r);
    b.maxX = Math.max(b.maxX, atom.x + r);
    b.minY = Math.min(b.minY, atom.y - r);
    b.maxY = Math.max(b.maxY, atom.y + r);
  }
  return b;
}

/** The pixels-per-unit at which `count` copies of `m` fit `box`, and the grid that does it. */
function fit(m: Molecule, count: number, box: Box): { scale: number; cols: number } {
  const b = boundsOf(m);
  const mw = b.maxX - b.minX + 0.6;
  const mh = b.maxY - b.minY + 0.6;
  let best = { scale: 0, cols: 1 };
  for (let cols = 1; cols <= count; cols += 1) {
    const rows = Math.ceil(count / cols);
    const scale = Math.min(box.w / cols / mw, box.h / rows / mh);
    if (scale > best.scale) best = { scale, cols };
  }
  return best;
}

const PALE: Readonly<Record<El, string>> = {
  H: "#f8fafc",
  C: "#d6d9de",
  N: "#d4e3fb",
  O: "#fbd5d5",
  Fe: "#f8e2c2",
};

function drawAtom(d: DrawTools, a: { el: El; x: number; y: number; s: number; focus: El | null }): Drawing {
  const out: Drawing[] = [];
  const info = ELEMENTS[a.el];
  const diameter = info.r * 2 * a.s;
  const dim = a.focus !== null && a.focus !== a.el;
  out.push(d.circle(a.x, a.y, diameter / 2, { fill: dim ? PALE[a.el] : info.fill, stroke: dim ? "#d1d5db" : info.edge, strokeWidth: 1.4 }));
  if (dim) return out;
  out.push(d.circle(a.x - diameter * 0.18, a.y - diameter * 0.2, (diameter * 0.32) / 2, { fill: "rgba(255,255,255,0.45)" }));
  if (diameter >= 17) {
    out.push(d.text(a.el, { x: a.x, y: a.y + 0.5 }, { ...T, fontSize: diameter * 0.42, fontWeight: "bold", fill: info.text, align: "center", valign: "middle" }));
  }
  return out;
}

function drawMolecule(d: DrawTools, m: Molecule, at: { x: number; y: number; s: number; focus: El | null }): Drawing {
  const out: Drawing[] = [];
  for (const atom of m.atoms) {
    if (atom.el === at.focus) out.push(d.circle(at.x + atom.x * at.s, at.y + atom.y * at.s, (ELEMENTS[atom.el].r * 2 * at.s + 7) / 2, { fill: "#facc15" }));
  }
  for (const atom of m.atoms) out.push(drawAtom(d, { el: atom.el, x: at.x + atom.x * at.s, y: at.y + atom.y * at.s, s: at.s, focus: at.focus }));
  return out;
}

const LABEL_H = 28;

function moleculeArea(box: Box): Box {
  return { x: box.x + 4, y: box.y + LABEL_H, w: box.w - 8, h: box.h - LABEL_H - 4 };
}

function splitBoxes(area: Box, fraction: number, count: number): Box[] {
  const gap = 28;
  if (count === 1) return [area];
  const w1 = (area.w - gap) * fraction;
  return [
    { ...area, w: w1 },
    { ...area, x: area.x + w1 + gap, w: area.w - gap - w1 },
  ];
}

/** Boxes for one side's species, split so the smaller of their molecule scales is as large as possible. */
function speciesBoxes(side: readonly Slot[], area: Box): Box[] {
  let best = { score: -1, boxes: splitBoxes(area, 0.5, side.length) };
  if (side.length !== 2) return best.boxes;
  for (let f = 0.25; f <= 0.75 + 1e-9; f += 0.025) {
    const boxes = splitBoxes(area, f, 2);
    let score = Infinity;
    for (const [i, box] of boxes.entries()) {
      const slot = side[i];
      if (slot) score = Math.min(score, fit(slot.molecule, slot.coefficient, moleculeArea(box)).scale);
    }
    if (score > best.score + 1e-6) best = { score, boxes };
  }
  return best.boxes;
}

function sideAreas(): { left: Box; right: Box } {
  const top = SYMBOL.y + 34;
  const h = SYMBOL.h - 44;
  const w = (SYMBOL.w - ARROW_GAP) / 2 - 16;
  return {
    left: { x: SYMBOL.x + 16, y: top, w, h },
    right: { x: SYMBOL.x + SYMBOL.w / 2 + ARROW_GAP / 2, y: top, w, h },
  };
}

function bob(model: DeepReadonly<Model>, i: number): number {
  if (model.balancedAt === null) return 0;
  const t = model.tick - model.balancedAt;
  if (t > 150) return 0;
  return Math.sin(t / 6 + i * 0.9) * 4 * (1 - t / 150);
}

function drawSpecies(d: DrawTools, slot: Slot, at: { box: Box; scale: number; frame: Frame }): Drawing {
  const out: Drawing[] = [];
  const { box, scale } = at;
  const label = `${slot.coefficient} ×`;
  const lw = d.textWidth(`${label} `, { ...T, fontSize: 17, fontWeight: "bold" });
  const fw = formulaWidth(d, slot.molecule.formula, 17);
  const lx = box.x + (box.w - lw - fw) / 2;
  out.push(d.text(label, { x: lx, y: box.y + 20 }, { ...T, fontSize: 17, fontWeight: "bold", fill: MUTED, valign: "baseline" }));
  out.push(drawFormula(d, slot.molecule.formula, { x: lx + lw, y: box.y + 20, fontSize: 17, fill: INK }));
  const area = moleculeArea(box);
  const { cols } = fit(slot.molecule, slot.coefficient, area);
  const rows = Math.ceil(slot.coefficient / cols);
  const b = boundsOf(slot.molecule);
  const cw = (b.maxX - b.minX + 0.6) * scale;
  const ch = (b.maxY - b.minY + 0.6) * scale;
  const ox = area.x + (area.w - cw * cols) / 2;
  const oy = area.y + (area.h - ch * rows) / 2;
  for (let i = 0; i < slot.coefficient; i += 1) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const lastRow = row === rows - 1 ? slot.coefficient - row * cols : cols;
    const shift = ((cols - lastRow) * cw) / 2;
    const cx = ox + shift + col * cw + cw / 2 - ((b.minX + b.maxX) / 2) * scale;
    const cy = oy + row * ch + ch / 2 - ((b.minY + b.maxY) / 2) * scale + bob(at.frame.model, i + slot.index * 3);
    out.push(drawMolecule(d, slot.molecule, { x: cx, y: cy, s: scale, focus: focusOf(at.frame.model) }));
  }
  return out;
}

function drawSymbol(d: DrawTools, frame: Frame): Drawing {
  const out: Drawing[] = [];
  const { analysis } = frame;
  out.push(d.roundRect(SYMBOL.x, SYMBOL.y, SYMBOL.w, SYMBOL.h, 14, CARD));
  out.push(drawSparkles(d, frame.model));
  const { left, right } = sideAreas();
  out.push(d.text("Start with", { x: left.x + left.w / 2, y: SYMBOL.y + 12 }, { ...T, fontSize: 14, fontWeight: "bold", fill: MUTED, align: "center" }));
  out.push(d.text("End with", { x: right.x + right.w / 2, y: SYMBOL.y + 12 }, { ...T, fontSize: 14, fontWeight: "bold", fill: MUTED, align: "center" }));
  const ax = SYMBOL.x + SYMBOL.w / 2 - 17;
  out.push(drawArrow(d, ax, SYMBOL.y + SYMBOL.h / 2, analysis.balanced ? GOOD : "#9ca3af"));
  const placed = [
    ...speciesBoxes(analysis.left, left).map((box, i) => ({ box, slot: analysis.left[i] })),
    ...speciesBoxes(analysis.right, right).map((box, i) => ({ box, slot: analysis.right[i] })),
  ];
  let scale = 34;
  for (const { box, slot } of placed) if (slot) scale = Math.min(scale, fit(slot.molecule, slot.coefficient, moleculeArea(box)).scale);
  const sides = [
    { side: analysis.left, boxes: speciesBoxes(analysis.left, left) },
    { side: analysis.right, boxes: speciesBoxes(analysis.right, right) },
  ];
  for (const { side, boxes } of sides) {
    for (const [i, box] of boxes.entries()) {
      const slot = side[i];
      if (!slot) continue;
      if (i > 0) out.push(d.text("+", { x: box.x - 14, y: box.y + box.h / 2 }, { ...T, fontSize: 24, fill: MUTED, align: "center", valign: "middle" }));
      out.push(drawSpecies(d, slot, { box, scale, frame }));
    }
  }
  return out;
}

// ── tally ────────────────────────────────────────────────────────────

const BAR = { x: 230, w: 400, h: 15 };

function drawBar(d: DrawTools, at: { y: number; count: number; other: number; unit: number; label: string }): Drawing {
  const out: Drawing[] = [];
  const ok = at.count === at.other;
  out.push(d.text(at.label, { x: BAR.x - 10, y: at.y + BAR.h / 2 }, { ...T, fontSize: 12, fill: MUTED, align: "right", valign: "middle" }));
  out.push(d.rect(BAR.x, at.y, BAR.w, BAR.h, { fill: "#f3efe6" }));
  if (at.other > at.count) {
    out.push(d.rect(BAR.x + at.count * at.unit, at.y, (at.other - at.count) * at.unit, BAR.h, { stroke: BAD_FILL, strokeWidth: 1.5 }));
  }
  out.push(d.rect(BAR.x, at.y, at.count * at.unit, BAR.h, { fill: ok ? GOOD_FILL : BAD_FILL }));
  if (at.unit >= 5) {
    for (let i = 1; i < at.count; i += 1) out.push(d.line(BAR.x + i * at.unit, at.y, BAR.x + i * at.unit, at.y + BAR.h, { stroke: PAGE, strokeWidth: 1 }));
  }
  const end = BAR.x + Math.max(at.count, at.other) * at.unit;
  out.push(d.text(String(at.count), { x: end + 8, y: at.y + BAR.h / 2 }, { ...T, fontSize: 14, fontWeight: "bold", fill: ok ? GOOD : BAD, valign: "middle" }));
  return out;
}

function drawCheck(d: DrawTools, x: number, y: number): Drawing {
  return d.path([["M", x, y], ["L", x + 6, y + 6], ["L", x + 17, y - 7]], { stroke: GOOD, strokeWidth: 3.5 });
}

function drawCross(d: DrawTools, x: number, y: number): Drawing {
  const style: Style = { stroke: BAD, strokeWidth: 3.5 };
  return [
    d.line(x + 1, y - 7, x + 15, y + 7, style),
    d.line(x + 15, y - 7, x + 1, y + 7, style),
  ];
}

/** "H is in H₂, H₂O": the molecules to look at, drawn with real subscripts. */
function drawHolders(d: DrawTools, analysis: Analysis, at: { el: El; x: number; y: number }): Drawing {
  const out: Drawing[] = [];
  const small: TextOptions = { ...T, fontSize: 12, fill: MUTED, valign: "baseline" };
  const lead = `${at.el} is in `;
  out.push(d.text(lead, { x: at.x, y: at.y }, small));
  let x = at.x + d.textWidth(lead, small);
  const names = [...analysis.left, ...analysis.right]
    .filter((s) => s.molecule.atoms.some((atom) => atom.el === at.el))
    .map((s) => s.molecule.formula);
  for (const [i, name] of names.entries()) {
    if (i > 0) {
      out.push(d.text(", ", { x, y: at.y }, small));
      x += d.textWidth(", ", small);
    }
    out.push(drawFormula(d, name, { x, y: at.y, fontSize: 13, fill: MUTED }));
    x += formulaWidth(d, name, 13);
  }
  return out;
}

function drawTallyRow(d: DrawTools, t: Tally, at: { i: number; unit: number; frame: Frame }): Drawing {
  const out: Drawing[] = [];
  const row = tallyRow(at.i);
  const { model, analysis } = at.frame;
  const focused = focusOf(model) === t.el;
  if (focused) out.push(d.roundRect(row.x, row.y, row.w, row.h, 10, { fill: "#fef9c3", stroke: "#facc15", strokeWidth: 1.5 }));
  const info = ELEMENTS[t.el];
  const cy = row.y + row.h / 2;
  out.push(d.circle(row.x + 26, cy, 15, { fill: info.fill, stroke: info.edge, strokeWidth: 1.5 }));
  out.push(d.text(t.el, { x: row.x + 26, y: cy + 0.5 }, { ...T, fontSize: 13, fontWeight: "bold", fill: info.text, align: "center", valign: "middle" }));
  out.push(d.text(info.name, { x: row.x + 50, y: cy }, { ...T, fontSize: 15, fontWeight: "bold", valign: "middle" }));
  if (model.pinned === t.el) out.push(d.text("(kept lit)", { x: row.x + 50, y: cy + 16 }, { ...T, fontSize: 11, fill: MUTED, valign: "middle" }));
  out.push(drawBar(d, { y: row.y + 5, count: t.left, other: t.right, unit: at.unit, label: "left" }));
  out.push(drawBar(d, { y: row.y + row.h - 5 - BAR.h, count: t.right, other: t.left, unit: at.unit, label: "right" }));
  const sx = 690;
  if (t.left === t.right) {
    out.push(drawCheck(d, sx, cy));
    out.push(d.text(`${t.left} = ${t.right}  matches`, { x: sx + 26, y: cy }, { ...T, fontSize: 15, fontWeight: "bold", fill: GOOD, valign: "middle" }));
    return out;
  }
  out.push(drawCross(d, sx, cy));
  const more = t.left > t.right ? "more on the left" : "more on the right";
  out.push(d.text(`${t.left} ≠ ${t.right}  ${more}`, { x: sx + 26, y: cy - 9 }, { ...T, fontSize: 14, fontWeight: "bold", fill: BAD, valign: "middle" }));
  out.push(drawHolders(d, analysis, { el: t.el, x: sx + 26, y: cy + 15 }));
  return out;
}

function drawTally(d: DrawTools, frame: Frame): Drawing {
  const out: Drawing[] = [];
  out.push(d.roundRect(TALLY.x, TALLY.y, TALLY.w, TALLY.h, 14, CARD));
  out.push(d.text("Count the atoms on each side", { x: TALLY.x + 16, y: TALLY.y + 12 }, { ...T, fontSize: 16, fontWeight: "bold" }));
  const max = Math.max(10, ...frame.analysis.tallies.flatMap((t) => [t.left, t.right]));
  const unit = BAR.w / max;
  for (const [i, t] of frame.analysis.tallies.entries()) out.push(drawTallyRow(d, t, { i, unit, frame }));
  out.push(d.text("Point at an element to light up its atoms in the symbol. Click to keep it lit.", {
    x: TALLY.x + TALLY.w - 16,
    y: TALLY.y + 14,
  }, { ...T, fontSize: 12, fill: MUTED, align: "right" }));
  return out;
}

// ── banner and celebration ───────────────────────────────────────────

function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
}

function drawBanner(d: DrawTools, frame: Frame): Drawing {
  const out: Drawing[] = [];
  const { analysis } = frame;
  const box = BANNER;
  if (!analysis.balanced) {
    out.push(d.roundRect(box.x, box.y, box.w, box.h, 14, { fill: "#fef2f2", stroke: "#fecaca", strokeWidth: 1.5 }));
    const off = analysis.tallies.filter((t) => t.left !== t.right).map((t) => ELEMENTS[t.el].name);
    const verb = off.length === 1 ? "does not match" : "do not match";
    out.push(d.text(`Not balanced yet: ${joinNames(off)} ${verb}. Change one number at a time and watch the counts.`, {
      x: box.x + 20,
      y: box.y + box.h / 2,
    }, { ...T, fontSize: 16, fontWeight: "bold", fill: BAD, valign: "middle" }));
    return out;
  }
  out.push(d.roundRect(box.x, box.y, box.w, box.h, 14, { fill: "#dcfce7", stroke: "#86efac", strokeWidth: 1.5 }));
  out.push(drawCheck(d, box.x + 22, box.y + box.h / 2));
  const tip = analysis.divisor > 1 ? `  Tip: every number divides by ${analysis.divisor}; chemists use the smallest whole numbers.` : "";
  out.push(d.text(`Balanced! Every atom you start with is still there at the end.${tip}`, {
    x: box.x + 52,
    y: box.y,
    w: box.w - 70,
    h: box.h,
  }, { ...T, fontSize: 16, fontWeight: "bold", fill: GOOD, valign: "middle" }));
  return out;
}

/** A repeatable 0..1 value for confetti piece `i`, field `k`. */
function hash01(i: number, k: number): number {
  const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

const SPARK_COLORS = ["#fbbf24", "#f472b6", "#60a5fa", "#34d399", "#a78bfa"] as const;

function star(x: number, y: number, r: number, turn: number): Vec2[] {
  const points: Vec2[] = [];
  for (let k = 0; k < 8; k += 1) {
    const a = turn + (Math.PI / 4) * k;
    const d = k % 2 === 0 ? r : r * 0.38;
    points.push([x + Math.cos(a) * d, y + Math.sin(a) * d]);
  }
  return points;
}

/**
 * A gentle burst of sparkles from the symbol's arrow, behind the molecules.
 * Sparkles, not atoms: loose atoms would say atoms appeared from nowhere.
 */
function drawSparkles(d: DrawTools, model: DeepReadonly<Model>): Drawing {
  const out: Drawing[] = [];
  if (model.balancedAt === null) return out;
  const t = model.tick - model.balancedAt;
  const life = 90;
  if (t > life) return out;
  const ox = SYMBOL.x + SYMBOL.w / 2;
  const oy = SYMBOL.y + SYMBOL.h / 2;
  const fade = 1 - t / life;
  const ease = 1 - (1 - Math.min(1, t / 45)) ** 3;
  out.push(d.group({ opacity: Math.min(1, fade * 1.5), isolate: true }, ((): Drawing => {
    const drawn: Drawing[] = [];
    for (let i = 0; i < 30; i += 1) {
      const angle = Math.PI * 2 * hash01(i, 1);
      const travel = (40 + 170 * hash01(i, 2)) * ease;
      const x = ox + Math.cos(angle) * travel * 2;
      const y = oy + Math.sin(angle) * travel * 0.55;
      const r = (6 + 7 * hash01(i, 4)) * (0.7 + 0.3 * Math.sin(t / 5 + i));
      drawn.push(d.polygon(star(x, y, r, t / 25 + i), { fill: SPARK_COLORS[i % SPARK_COLORS.length] ?? "#fbbf24" }));
    }
    return drawn;
  })()));
  return out;
}

export function paint(d: DrawTools, frame: Frame): readonly Drawing[] {
  // Port: `d.paperTexture(0.22)` right after the background becomes the
  // background drawn in a group with `effects.paper` (draft section 2).
  return [
    d.group({ effects: { paper: 0.22 } }, d.background(PAGE)),
    drawHeader(d, frame.analysis),
    drawEquation(d, frame),
    drawSymbol(d, frame),
    drawTally(d, frame),
    drawBanner(d, frame),
  ];
}
