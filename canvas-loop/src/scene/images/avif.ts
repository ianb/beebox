// An AVIF file's size and colour from its boxes (ISOBMFF), without decoding:
// the `ftyp` brand must be `avif` or `avis`; inside `meta`, `pitm` names the
// primary item, `iprp` → `ipco` lists the properties and `ipma` says which
// belong to that item; its `ispe` gives the size and each `colr` its colour.
// The scan is bounded: it reads only the boxes on that path, every field
// inside its own box, and a list of more than `MAX_BOXES` boxes is refused.
//
// Colour, measured in both runtimes (HeadlessChrome 150 and @napi-rs/canvas
// 1.1.0, 2026-11-21): nclx primaries BT.709, BT.2020 and Display P3 with the
// sRGB or BT.709 transfer, and ICC profiles (sRGB and Display P3), convert to
// the same sRGB within 2 levels. An HDR transfer (PQ, HLG) does not: headless draws the
// coded values, a browser tone-maps them. So an nclx `colr` must state the sRGB
// transfer (or none) and one of those primaries; others are refused here.
// A rotation (`irot`) and mirroring (`imir`) of the primary item are drawn
// alike in both (corners checked for every turn, both mirrors and turns with
// mirrors); a quarter turn swaps the size the limits and the decode check use.
// An image sequence (major brand `avis`, or a `moov` track) is refused too:
// the decoder may draw a sequence frame larger than the primary item's
// `ispe`, which no header check can bound before decoding (docs/draw-images.md).

interface Box {
  readonly type: string;
  /** The box's content, after its header. */
  readonly start: number;
  readonly end: number;
}

/** At most this many boxes are read in one list: a file of empty boxes does not make the scan long. */
const MAX_BOXES = 4096;

/** nclx colour primaries both runtimes convert alike: 1 (BT.709, as sRGB), 2 (unspecified), 9 (BT.2020), 12 (Display P3). */
const PRIMARIES = new Set([1, 2, 9, 12]);
/** nclx transfers drawn alike: 13 (sRGB), 1 (BT.709, SDR; both runtimes draw it as sRGB) and 2 (unspecified, taken as sRGB). */
const TRANSFERS = new Set([1, 2, 13]);

/** A field read past its box: the scan stops with this reason. */
class BoxOverrunError extends Error {
  name = "BoxOverrunError";
  constructor(box: string) {
    super(`has a ${box} box too short for its fields`);
  }
}

/** Reads inside one box only. */
class Fields {
  readonly #d: DataView;
  readonly #box: Box;
  constructor(d: DataView, box: Box) {
    this.#d = d;
    this.#box = box;
  }
  #at(offset: number, size: number): number {
    const at = this.#box.start + offset;
    if (offset < 0 || at + size > this.#box.end) throw new BoxOverrunError(this.#box.type);
    return at;
  }
  u8(offset: number): number {
    return this.#d.getUint8(this.#at(offset, 1));
  }
  u16(offset: number): number {
    return this.#d.getUint16(this.#at(offset, 2));
  }
  u32(offset: number): number {
    return this.#d.getUint32(this.#at(offset, 4));
  }
  text(offset: number): string {
    const at = this.#at(offset, 4);
    return String.fromCodePoint(...[0, 1, 2, 3].map((k) => this.#d.getUint8(at + k)));
  }
  get length(): number {
    return this.#box.end - this.#box.start;
  }
}

const printable = (s: string): string => s.replaceAll(/[^ -~]/gu, "?");

/** The boxes in `[start, end)` of `bytes`, or a reason when one runs past the end or there are too many. */
function boxes(d: DataView, range: { start: number; end: number }): Box[] | string {
  const out: Box[] = [];
  let at = range.start;
  while (at + 8 <= range.end) {
    if (out.length === MAX_BOXES) return `has more than ${MAX_BOXES} boxes in one list`;
    let size = d.getUint32(at);
    let header = 8;
    if (size === 1) {
      if (at + 16 > range.end) return "ends inside a box header";
      size = Number(d.getBigUint64(at + 8));
      header = 16;
    } else if (size === 0) size = range.end - at;
    if (size < header || at + size > range.end) return "has a box that runs past its end";
    out.push({ type: String.fromCodePoint(d.getUint8(at + 4), d.getUint8(at + 5), d.getUint8(at + 6), d.getUint8(at + 7)), start: at + header, end: at + size });
    at += size;
  }
  return at === range.end ? out : "ends inside a box header";
}

/** The first box of `type` in the list, or undefined. */
const find = (list: readonly Box[], type: string): Box | undefined => list.find((b) => b.type === type);

/** The 1-based `ipco` property indexes `ipma` associates with `item`. */
function propertiesOf(f: Fields, item: number): number[] {
  const version = f.u8(0);
  const wide = (f.u32(0) & 1) === 1;
  const count = f.u32(4);
  let at = 8;
  for (let i = 0; i < count; i++) {
    const id = version < 1 ? f.u16(at) : f.u32(at);
    at += version < 1 ? 2 : 4;
    const n = f.u8(at++);
    const indexes: number[] = [];
    for (let k = 0; k < n; k++, at += wide ? 2 : 1) indexes.push(wide ? f.u16(at) & 0x7f_ff : f.u8(at) & 0x7f);
    if (id === item) return indexes;
  }
  return [];
}

/** Why a `colr` property's colour does not draw alike in both runtimes, or undefined when it does. */
function colourProblem(f: Fields): string | undefined {
  const kind = f.text(0);
  if (kind === "prof" || kind === "rICC") return undefined;
  if (kind !== "nclx") return `has a colr box of an unknown kind ("${printable(kind)}")`;
  const [primaries, transfer] = [f.u16(4), f.u16(6)];
  if (!TRANSFERS.has(transfer)) return `has transfer ${transfer} (${transfer === 16 || transfer === 18 ? "HDR" : "not sRGB"}), which the browser and headless runs do not draw alike; encode it with the sRGB (13) or BT.709 (1) transfer`;
  if (!PRIMARIES.has(primaries)) return `has colour primaries ${primaries}; an AVIF may use BT.709 (1), BT.2020 (9) or Display P3 (12), or an ICC profile`;
  return undefined;
}

/** The ftyp brands (at most 16 named in a message). */
function brandsOf(f: Fields): string[] {
  const count = Math.max(0, Math.floor((f.length - 8) / 4));
  return [f.text(0), ...Array.from({ length: count }, (_, i) => f.text(8 + i * 4))];
}

/** The primary item's properties, or a reason. */
function primaryProperties(d: DataView, top: readonly Box[]): Box[] | string {
  const meta = find(top, "meta");
  if (meta === undefined) return "has no meta box";
  const inMeta = boxes(d, { start: meta.start + 4, end: meta.end });
  if (typeof inMeta === "string") return inMeta;
  const [pitm, iprp] = [find(inMeta, "pitm"), find(inMeta, "iprp")];
  if (pitm === undefined) return "has no primary item (pitm)";
  if (iprp === undefined) return "has no iprp box";
  const inIprp = boxes(d, iprp);
  if (typeof inIprp === "string") return inIprp;
  const [ipco, ipma] = [find(inIprp, "ipco"), find(inIprp, "ipma")];
  if (ipco === undefined) return "has no ipco box";
  if (ipma === undefined) return "has no ipma box";
  const properties = boxes(d, ipco);
  if (typeof properties === "string") return properties;
  const p = new Fields(d, pitm);
  const item = p.u8(0) === 0 ? p.u16(4) : p.u32(4);
  return propertiesOf(new Fields(d, ipma), item).flatMap((i) => properties[i - 1] ?? []);
}

function scan(d: DataView): { width: number; height: number } | string {
  const top = boxes(d, { start: 0, end: d.byteLength });
  if (typeof top === "string") return top;
  const ftyp = find(top, "ftyp");
  const brands = ftyp === undefined ? [] : brandsOf(new Fields(d, ftyp));
  if (!brands.some((b) => b === "avif" || b === "avis")) return `is not AVIF (its brands are ${brands.slice(0, 16).map(printable).join(", ") || "none"})`;
  if (brands[0] === "avis" || find(top, "moov") !== undefined) return "is an image sequence (animated AVIF), whose frames cannot be sized before decoding; use a still AVIF, a WebP or a PNG";
  const mine = primaryProperties(d, top);
  if (typeof mine === "string") return mine;
  for (const colr of mine.filter((b) => b.type === "colr")) {
    const problem = colourProblem(new Fields(d, colr));
    if (problem !== undefined) return problem;
  }
  const ispe = mine.find((b) => b.type === "ispe");
  if (ispe === undefined) return "gives its primary item no size (ispe)";
  const f = new Fields(d, ispe);
  const [width, height] = [f.u32(4), f.u32(8)];
  if (width === 0 || height === 0) return `gives a size of ${width}×${height}`;
  // Both decoders draw the item turned (irot, quarter turns anticlockwise) and mirrored (imir): a quarter or three-quarter turn swaps the sides.
  const [irot, imir] = [mine.filter((b) => b.type === "irot"), mine.filter((b) => b.type === "imir")];
  if (irot.length > 1 || imir.length > 1) return "has more than one rotation (irot) or mirroring (imir) for its primary item";
  // Each holds its one byte inside the box (a short one is refused).
  const quarter = irot.some((b) => (new Fields(d, b).u8(0) & 1) === 1);
  for (const b of imir) new Fields(d, b).u8(0);
  return quarter ? { width: height, height: width } : { width, height };
}

/** The size of an AVIF's primary item, or why the file is not read (a phrase following "the AVIF file"). */
export function avifSize(bytes: Uint8Array): { width: number; height: number } | string {
  try {
    return scan(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  } catch (error) {
    if (error instanceof BoxOverrunError) return error.message;
    throw error;
  }
}
