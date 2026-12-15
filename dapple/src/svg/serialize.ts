// SVG elements (lower.ts) as XML text: attributes in the order they were set,
// text and attribute values escaped, two-space indents for elements that hold
// elements, so the same scene always gives the same bytes.
import type { El } from "./el.js";

const escText = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escAttr = (s: string): string => escText(s).replace(/"/g, "&quot;");

function write(...[e, depth, out]: [e: El, depth: number, out: string[]]): void {
  const pad = "  ".repeat(depth);
  const attrs = Object.entries(e.attrs)
    .filter(([, v]) => v !== "")
    .map(([k, v]) => ` ${k}="${escAttr(v)}"`)
    .join("");
  if (e.children.length === 0) {
    out.push(`${pad}<${e.tag}${attrs}/>`);
    return;
  }
  // An element holding text (text, tspan) stays on one line: whitespace inside it would be drawn.
  if (e.children.some((c) => typeof c === "string") || e.tag === "text") {
    out.push(`${pad}<${e.tag}${attrs}>${e.children.map((c) => (typeof c === "string" ? escText(c) : inline(c))).join("")}</${e.tag}>`);
    return;
  }
  out.push(`${pad}<${e.tag}${attrs}>`);
  for (const c of e.children) if (typeof c !== "string") write(c, depth + 1, out);
  out.push(`${pad}</${e.tag}>`);
}

function inline(e: El): string {
  const out: string[] = [];
  write(e, 0, out);
  return out.join("");
}

/** The element tree as an SVG document. */
export function serializeSvg(root: El): string {
  const out: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];
  write(root, 0, out);
  return `${out.join("\n")}\n`;
}
