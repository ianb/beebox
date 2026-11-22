// An AVIF file's size and colour from its boxes (ISOBMFF), without decoding:
// the `ftyp` brand must be `avif` or `avis`; inside `meta`, `pitm` names the
// primary item, `iprp` → `ipco` lists the properties and `ipma` says which
// belong to that item; its `ispe` gives the size and its `colr` the colour.
// The scan is bounded: it reads only the boxes on that path, inside the file.
//
// Both runtimes convert an AVIF's colour primaries to sRGB (BT.709, Display
// P3 and BT.2020 are checked by fixture), but the headless decoder
// (@napi-rs/canvas 1.1.0) ignores an HDR transfer (PQ, HLG) and draws the
// coded values as they are, where a browser tone-maps them. So an AVIF must
// use the sRGB transfer (or state none, taken as sRGB), and one with another
// transfer, other primaries or an ICC profile is refused here (TEA.md, "Images").

interface Box {
  readonly type: string;
  /** The box's content, after its header. */
  readonly start: number;
  readonly end: number;
}

/** At most this many boxes are read in one list: a file of empty boxes does not make the scan long. */
const MAX_BOXES = 4096;

/** nclx colour primaries both runtimes convert: 1 (BT.709, as sRGB), 2 (unspecified), 9 (BT.2020), 12 (Display P3). */
const PRIMARIES = new Set([1, 2, 9, 12]);
/** nclx transfers drawn alike: 13 (sRGB) and 2 (unspecified, taken as sRGB). */
const TRANSFERS = new Set([2, 13]);

/** The boxes in `[start, end)` of `bytes`, or a reason when one runs past the end. */
function boxes(d: DataView, range: { start: number; end: number }): Box[] | string {
  const out: Box[] = [];
  let at = range.start;
  while (at + 8 <= range.end && out.length < MAX_BOXES) {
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
  return out;
}

/** The first box of `type` in the list, or undefined. */
const find = (list: readonly Box[], type: string): Box | undefined => list.find((b) => b.type === type);

/** The 1-based `ipco` property indexes `ipma` associates with `item`. */
function propertiesOf(d: DataView, a: { ipma: Box; item: number }): number[] {
  const { ipma } = a;
  const version = d.getUint8(ipma.start);
  const wide = (d.getUint32(ipma.start) & 1) === 1;
  let at = ipma.start + 4;
  const count = d.getUint32(at);
  at += 4;
  for (let i = 0; i < count && at < ipma.end; i++) {
    const id = version < 1 ? d.getUint16(at) : d.getUint32(at);
    at += version < 1 ? 2 : 4;
    const n = d.getUint8(at++);
    const indexes: number[] = [];
    for (let k = 0; k < n && at < ipma.end; k++, at += wide ? 2 : 1) indexes.push(wide ? d.getUint16(at) & 0x7f_ff : d.getUint8(at) & 0x7f);
    if (id === a.item) return indexes;
  }
  return [];
}

/** Why the `colr` property's colour is not sRGB, or undefined when it is. */
function colourProblem(d: DataView, colr: Box): string | undefined {
  const kind = String.fromCodePoint(d.getUint8(colr.start), d.getUint8(colr.start + 1), d.getUint8(colr.start + 2), d.getUint8(colr.start + 3));
  if (kind !== "nclx") return `has an ICC colour profile (colr "${kind}"), which an AVIF may not: state its colour as nclx (primaries BT.709, BT.2020 or Display P3; sRGB transfer)`;
  const [primaries, transfer] = [d.getUint16(colr.start + 4), d.getUint16(colr.start + 6)];
  if (PRIMARIES.has(primaries) && TRANSFERS.has(transfer)) return undefined;
  if (!TRANSFERS.has(transfer)) return `has transfer ${transfer} (${transfer === 16 || transfer === 18 ? "HDR" : "not sRGB"}), which the browser and headless runs do not draw alike; encode it with the sRGB transfer (13)`;
  return `has colour primaries ${primaries}; an AVIF may use BT.709 (1), BT.2020 (9) or Display P3 (12)`;
}

/** The size of an AVIF's primary item, or why the file is not read (a phrase following "the AVIF file"). */
export function avifSize(bytes: Uint8Array): { width: number; height: number } | string {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const top = boxes(d, { start: 0, end: bytes.length });
  if (typeof top === "string") return top;
  const ftyp = find(top, "ftyp");
  const brands = ftyp === undefined ? [] : [ftyp.start, ...Array.from({ length: Math.max(0, (ftyp.end - ftyp.start - 8) / 4) }, (_, i) => ftyp.start + 8 + i * 4)].map((at) => String.fromCodePoint(...bytes.subarray(at, at + 4)));
  if (!brands.some((b) => b === "avif" || b === "avis")) return `is not AVIF (its brands are ${brands.join(", ") || "none"})`;
  const meta = find(top, "meta");
  const inMeta = meta === undefined ? "has no meta box" : boxes(d, { start: meta.start + 4, end: meta.end });
  if (typeof inMeta === "string") return inMeta;
  const [pitm, iprp] = [find(inMeta, "pitm"), find(inMeta, "iprp")];
  const inIprp = iprp === undefined ? "has no iprp box" : boxes(d, iprp);
  if (pitm === undefined) return "has no primary item (pitm)";
  if (typeof inIprp === "string") return inIprp;
  const [ipco, ipma] = [find(inIprp, "ipco"), find(inIprp, "ipma")];
  const properties = ipco === undefined ? "has no ipco box" : boxes(d, ipco);
  if (ipma === undefined) return "has no ipma box";
  if (typeof properties === "string") return properties;
  const item = d.getUint8(pitm.start) === 0 ? d.getUint16(pitm.start + 4) : d.getUint32(pitm.start + 4);
  const mine = propertiesOf(d, { ipma, item }).map((i) => properties[i - 1]);
  const ispe = mine.find((b) => b?.type === "ispe");
  const colr = mine.find((b) => b?.type === "colr");
  if (ispe === undefined) return "gives its primary item no size (ispe)";
  const problem = colr === undefined ? undefined : colourProblem(d, colr);
  if (problem !== undefined) return problem;
  const [width, height] = [d.getUint32(ispe.start + 4), d.getUint32(ispe.start + 8)];
  return width > 0 && height > 0 ? { width, height } : `gives a size of ${width}×${height}`;
}
