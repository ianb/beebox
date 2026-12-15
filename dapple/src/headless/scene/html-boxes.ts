// What a headless run shows of the tick's HTML nodes (plan:dapple-html-layer,
// track E): a labelled box per node at an estimated size, placed by the same
// function the browser uses, and transcript lines with all of its text, links
// and button states, since the box only estimates what a browser lays out.
// Markdown problems (raw HTML, a bad link, an undeclared image) warn once each.
import type { Drawing, DrawTools } from "../../core/tea.js";
import type { HtmlPlaced } from "../../scene/html/nodes.js";
import { linksOf, markdownReader, plainLines } from "../../scene/html/markdown.js";
import type { Markdown } from "../../scene/html/markdown.js";
import { anchorShown, placeButtons, placePopup } from "../../scene/html/place.js";
import type { Rect } from "../../scene/html/place.js";

/** Popup text size, padding and gap from the anchor, as figure.css's defaults (logical pixels). */
const SIZE = 12;
const LINE = 15;
const PAD = 8;
const GAP = 8;
const BUTTON_H = 24;
const BUTTON_PAD = 10;

const fmt = (n: number): string => String(Math.round(n));
const at = (r: Rect): string => `${fmt(r.x)},${fmt(r.y)} ${fmt(r.w)}×${fmt(r.h)}`;

export class HtmlBoxes {
  readonly #read: (source: string) => Markdown;
  readonly #canvas: { w: number; h: number };
  readonly #warned = new Set<string>();

  constructor(a: { images: ReadonlySet<string>; width: number; height: number }) {
    this.#read = markdownReader(a.images);
    this.#canvas = { w: a.width, h: a.height };
  }

  /** The Markdown of a popup, read. */
  read(source: string): Markdown {
    return this.#read(source);
  }

  /** Problems not warned yet in the tick's popups, each as a warning. */
  problems(placed: readonly HtmlPlaced[]): string[] {
    const out: string[] = [];
    for (const { spec } of placed) {
      if (spec.kind !== "popup") continue;
      for (const p of this.#read(spec.markdown).problems) {
        const message = `popup("${spec.key}"): ${p}`;
        if (this.#warned.has(message)) continue;
        this.#warned.add(message);
        out.push(message);
      }
    }
    return out;
  }

  /** The tick's boxes, drawn with `d` (an overlay recorder's DrawTools), and their transcript lines. */
  draw(d: DrawTools, placed: readonly HtmlPlaced[]): { drawing: Drawing; lines: string[] } {
    const lines: string[] = [];
    const drawing = placed.map((p) => {
      const [x, y] = p.anchor;
      const where = `at (${fmt(x)},${fmt(y)})`;
      const shown = anchorShown(p.anchor, this.#canvas);
      const { spec } = p;
      if (spec.kind === "buttons") {
        const widths = spec.items.map((i) => d.textWidth(i.label, { fontSize: SIZE }) + 2 * BUTTON_PAD);
        const column = spec.direction === "column";
        const size = column ? { w: Math.max(...widths), h: BUTTON_H * widths.length } : { w: widths.reduce((a, b) => a + b, 0), h: BUTTON_H };
        const rect = placeButtons({ anchor: p.anchor, corner: spec.corner, size, stage: this.#canvas });
        const toggle = { true: " pressed", false: " not pressed", undefined: "" } as const;
        const items = spec.items.map((i) => `${i.key} ${JSON.stringify(i.label)}${toggle[`${i.pressed}`]}${i.disabled ? " disabled" : ""}`);
        lines.push(`html buttons ${spec.key} ${where} ${spec.corner}${shown ? `, estimated ${at(rect)}` : ", hidden (anchor off the canvas)"}: ${items.join(", ")}`);
        if (!shown) return null;
        let offset = 0;
        return spec.items.map((item, i) => {
          const w = column ? size.w : (widths[i] ?? 0);
          const bx = column ? rect.x : rect.x + offset;
          const by = column ? rect.y + i * BUTTON_H : rect.y;
          offset += w;
          return [
            d.rect(bx, by, w, BUTTON_H, { fill: item.pressed ? "#cbd5e1" : "#f1f5f9", stroke: "#64748b", strokeWidth: 1 }),
            d.text(item.label, { x: bx + w / 2, y: by + BUTTON_H / 2 }, { fontSize: SIZE, align: "center", valign: "middle", fill: item.disabled ? "#94a3b8" : "#0f172a", overlay: true }),
          ];
        });
      }
      const md = this.#read(spec.markdown);
      const text = plainLines(md.blocks);
      const w = Math.min(spec.maxWidth, this.#canvas.w);
      const inner = Math.max(1, w - 2 * PAD);
      const rows = text.reduce((n, line) => n + Math.max(1, d.textBounds(line === "" ? " " : line, { x: 0, y: 0, w: inner }, { fontSize: SIZE, lineHeight: LINE / SIZE }).lines), 0);
      const h = Math.min(this.#canvas.h, rows * LINE + 2 * PAD + (spec.close ? LINE : 0));
      const { rect, side } = placePopup({ anchor: p.anchor, side: spec.side, size: { w, h }, stage: this.#canvas, gap: GAP });
      lines.push(`html popup ${spec.key} ${where} ${spec.side}${shown ? `, placed ${side}, estimated ${at(rect)}` : ", hidden (anchor off the canvas)"}${spec.close ? ", closable" : ""}`);
      for (const line of text) lines.push(`  ${line}`);
      for (const link of linksOf(md.blocks)) lines.push(`  link ${JSON.stringify(link.text)} → ${link.kind === "web" ? link.href : `#msg:${link.msg}`}`);
      if (!shown) return null;
      return [
        d.rect(rect.x, rect.y, rect.w, rect.h, { fill: "#ffffff", stroke: "#475569", strokeWidth: 1 }),
        d.text(`${spec.key} (html, estimated)`, { x: rect.x + PAD, y: rect.y + 2 }, { fontSize: 9, fill: "#64748b", overlay: true }),
        d.text(text.join("\n"), { x: rect.x + PAD, y: rect.y + PAD + (spec.close ? LINE : 0) - 2, w: inner, h: rect.h - 2 * PAD }, { fontSize: SIZE, lineHeight: LINE / SIZE, fill: "#0f172a", overlay: true }),
      ];
    });
    return { drawing, lines };
  }
}
