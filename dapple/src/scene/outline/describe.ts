// The scene as an indented outline (`run --scene`): one node per line, then
// each symbol version the frame placed, once, with its body. Also the name a
// node takes in an error's node path (`nodeName`).
//
// A light's line says how bright it makes the floor at its brightest (drawing-
// round finding 3): its added term in the lit group's sum (shader-light.ts
// `light`) on a flat matte floor, where it peaks: below a point light, beside a
// spot on its beam (`peakPlace`): energy × the window at height ÷ reach; a
// directional light adds the same everywhere: energy × its slope's cosine.
// With the lit group's ambient, exposure and tone curve, it also gives what a
// white floor shows there, ambient alone and with this light.
import type { CallSite } from "../call-site.js";
import type { ColorParser } from "../colors.js";
import type { LightRec, LightingRec, SymbolVersion, PixelsVersion, Scene, SceneNode, ShapeNode } from "../nodes.js";
import { bytesHash, fieldsText, paperText, geomText, paintText, r, shapesText, siteText, strokeDetail, styleExtra, textDetail } from "./parts.js";

const r2 = (n: number): string => n.toFixed(2);
const lum = (c: readonly number[]): number => 0.2126 * (c[0] ?? 0) + 0.7152 * (c[1] ?? 0) + 0.0722 * (c[2] ?? 0);

/** shader-light.ts `tone`: from a clip at white toward a film curve (strength `k`). */
function tone(x: number, k: number): number {
  const p = 1.4;
  const m = 0.6 ** p;
  const w = 4 ** p;
  const v = Math.max(x, 0) ** p;
  return (1 - k) * Math.min(x, 1) + k * Math.min(1, ((v / (v + m)) * (w + m)) / w);
}

/** Linear light to an sRGB value 0..1. */
function toSrgb(x: number): number {
  const c = Math.min(Math.max(x, 0), 1);
  return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
}

/** The light's peak added term on a flat floor, per unit of its color. */
function peakOf(l: LightRec): number {
  if (l.kind === "directional") {
    const slope = l.height / 100;
    return l.energy * (slope / Math.hypot(1, slope));
  }
  const x = l.height / l.reach;
  const win = Math.min(Math.max(1 - x ** 4, 0), 1);
  return (l.energy * win * win) / (1 + 6 * x * x);
}

/**
 * Where the light peaks on the floor, in words. A point light peaks right below it. A spot's cone is an angle
 * around its direction in the plane: along that direction the cone lets all of it through, so it peaks just
 * beside the light on its beam (the same value as a point light's), and behind the light it adds nothing.
 */
function peakPlace(l: LightRec): string {
  if (l.kind === "directional") return "everywhere";
  const at = `(${r(l.at[0])},${r(l.at[1])})`;
  if (l.kind === "point" || l.cone >= 180) return `below ${at}`;
  return `beside ${at} on its beam, toward ${r(l.direction)}°`;
}

/** ` peak +X` where it peaks and, inside a known lit group, what a white floor there shows. */
function peakText(l: LightRec, a: { colors: ColorParser | undefined; lighting: LightingRec | undefined }): string {
  if (a.colors === undefined) return "";
  const c = a.colors(l.color);
  const added = peakOf(l) * lum(c) * c[3];
  const head = ` peak +${r2(added)} ${peakPlace(l)}`;
  if (a.lighting === undefined) return head;
  const amb = a.colors(a.lighting.ambient);
  const base = lum(amb) * amb[3];
  const k = a.lighting.toneCurve;
  const exp = 2 ** a.lighting.exposure;
  const before = toSrgb(tone(base * exp, k));
  const after = toSrgb(tone((base + added) * exp, k));
  return `${head}, over ambient ${r2(base)} (a white floor there: ${r2(before)} → ${r2(after)})`;
}

/** A symbol version's name in messages: its key and its deps. */
export function versionName(v: Pick<SymbolVersion | PixelsVersion, "kind" | "key" | "deps">): string {
  return `${v.kind} "${v.key}"${v.deps === undefined ? "" : ` ${JSON.stringify(v.deps)}`}`;
}

function shapeLine(n: ShapeNode): string {
  const s = n.style;
  const winding = n.geom.kind === "path" || (n.geom.kind === "poly" && n.call !== "line") || n.geom.rule !== undefined;
  const rule = winding ? ` fillRule ${n.geom.rule ?? "nonzero"}` : "";
  return `${n.call} ${geomText(n.geom)}${rule} fill ${paintText(s.fill)} stroke ${paintText(s.stroke)}${strokeDetail(s)}${styleExtra(s)}`;
}

/** What a line needs beyond its node: for a light, the color parser and the lit group around it, if known; for any node, where the figure made it. */
interface LightContext {
  readonly colors: ColorParser | undefined;
  readonly lighting: LightingRec | undefined;
  readonly sites: WeakMap<SceneNode, CallSite> | undefined;
}

function nodeLine(n: SceneNode, cx: LightContext): string {
  switch (n.kind) {
    case "shape":
      return shapeLine(n);
    case "background":
      return `background ${paintText(n.paint)}`;
    case "at":
      return `at [${n.matrix.join(", ")}]`;
    case "group": {
      const fx = n.effects === undefined ? "" : ` effects ${fieldsText(n.effects)}`;
      const l = n.lighting;
      const lit = l === undefined ? "" : ` lit ambient ${l.ambient} shadows ${l.shadows}${l.exposure === 0 ? "" : ` exposure ${l.exposure}`}${l.toneCurve === 0 ? "" : ` toneCurve ${l.toneCurve}`}`;
      return `group opacity ${n.opacity} blend ${n.blend}${fx}${lit}${n.clip === undefined ? "" : ` clip ${shapesText(n.clip)}`}${paperText(n.paper)}`;
    }
    case "clip":
      return `clip ${shapesText(n.shapes)}`;
    case "mask":
      return "mask";
    case "text":
      return `text ${JSON.stringify(n.content)} ${textDetail(n)}`;
    case "debug":
      return `debugBox "${n.label}" (${r(n.x)},${r(n.y)}) ${r(n.w)}×${r(n.h)}`;
    case "light": {
      const l = n.light;
      return `light ${l.kind} at (${r(l.at[0])},${r(l.at[1])}) height ${r(l.height)} ${l.color} energy ${r(l.energy)} reach ${r(l.reach)}${l.kind === "point" ? "" : ` direction ${r(l.direction)}`}${l.kind === "spot" ? ` cone ${r(l.cone)}` : ""}${peakText(l, cx)}`;
    }
    case "use":
      return `use ${versionName(n.symbol)} at (${r(n.x)},${r(n.y)}) opacity ${n.opacity} blend ${n.blend}${n.erase ? " erase" : ""}${n.multiply === undefined ? "" : ` multiply ${n.multiply}`}${n.tint === undefined ? "" : ` tint ${n.tint}`}${n.material === undefined ? "" : ` material ${fieldsText(n.material)}`}`;
  }
}

/** A node's line with its name, when it has one, after the first word (`circle "atom-3" (40,40) r 14×14 …`). */
function namedLine(n: SceneNode, cx: LightContext): string {
  const line = nodeLine(n, cx);
  const name = "name" in n ? n.name : undefined;
  if (name === undefined) return line;
  const cut = line.indexOf(" ");
  return `${line.slice(0, cut)} ${JSON.stringify(name)}${line.slice(cut)}`;
}

function outlineInto(out: string[], args: { nodes: readonly SceneNode[]; depth: number; versions: Set<SymbolVersion | PixelsVersion>; cx: LightContext }): void {
  const pad = "  ".repeat(args.depth);
  for (const n of args.nodes) {
    out.push(pad + namedLine(n, args.cx) + siteText(n, args.cx.sites));
    if (n.kind === "mask") {
      out.push(`${pad}  mask body:`);
      outlineInto(out, { ...args, nodes: n.mask, depth: args.depth + 2 });
      out.push(`${pad}  drawn:`);
      outlineInto(out, { ...args, nodes: n.body, depth: args.depth + 2 });
    } else if (n.kind === "at" || n.kind === "clip") {
      outlineInto(out, { ...args, nodes: n.children, depth: args.depth + 1 });
    } else if (n.kind === "group") {
      outlineInto(out, { ...args, nodes: n.children, depth: args.depth + 1, cx: n.lighting === undefined ? args.cx : { ...args.cx, lighting: n.lighting } });
    } else if (n.kind === "use") {
      args.versions.add(n.symbol);
    }
  }
}

/**
 * The scene as an indented outline, one node per line, then the symbol versions it places. With `colors`, each
 * light says how much it adds where it peaks and, inside a lit group, what a white floor there shows. With `sites`
 * (a frame's `sites`), each node ends with `  @file:line`, where the figure made it.
 */
export function sceneOutline(scene: Scene, a?: { colors?: ColorParser | undefined; sites?: WeakMap<SceneNode, CallSite> | undefined }): string {
  const colors = a?.colors;
  const sites = a?.sites;
  const out = [`scene ${scene.width}×${scene.height}`];
  const versions = new Set<SymbolVersion | PixelsVersion>();
  outlineInto(out, { nodes: scene.children, depth: 1, versions, cx: { colors, lighting: undefined, sites } });
  const done = new Set<SymbolVersion | PixelsVersion>();
  for (const v of versions) {
    if (done.has(v)) continue;
    done.add(v);
    out.push(`${versionName(v)} ${r(v.width)}×${r(v.height)}${v.kind === "symbol" && !v.sized ? ` sized to its drawing from (${r(v.x)}, ${r(v.y)})` : ""}${v.kind === "symbol" ? paperText(v.paper) : ` #${bytesHash(v.data)}`}`);
    if (v.kind === "symbol") outlineInto(out, { nodes: v.children, depth: 1, versions, cx: { colors, lighting: undefined, sites } });
  }
  return out.join("\n");
}

/** A node's name in a path: its group name or symbol key when it has one, else its call and place among its siblings (1-based). */
export function nodeName(n: SceneNode, index: number): string {
  switch (n.kind) {
    case "group":
      return n.name === undefined ? `group #${index}` : `group ${JSON.stringify(n.name)}`;
    case "use":
      return `use ${n.symbol.kind} ${JSON.stringify(n.symbol.key)}`;
    case "shape":
      return `${n.call} #${index}`;
    case "background":
    case "at":
    case "clip":
    case "mask":
    case "text":
    case "debug":
    case "light":
      return `${n.kind} #${index}`;
  }
}
