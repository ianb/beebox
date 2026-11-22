// A small PNG writer for image fixtures: 8-bit RGBA, no filtering, and an
// optional colour profile (an ICC v2 matrix/TRC profile built here), so a
// test can make a PNG whose pixels are not sRGB without shipping a vendor
// profile. Used by the decode-contract test and make-fixtures.ts.
import { deflateSync } from "node:zlib";

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) === 1 ? 0xed_b8_83_20 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xff_ff_ff_ff;
  for (const b of bytes) c = (CRC_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xff_ff_ff_ff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** A PNG of `width × height` straight-alpha RGBA pixels, with `icc` as its iCCP profile and `exif` as its eXIf chunk when given. */
export function writePng(image: { width: number; height: number; rgba: Uint8Array; icc?: Uint8Array; exif?: Uint8Array }): Buffer {
  const { width, height, rgba } = image;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  const iccp = image.icc === undefined ? [] : [chunk("iCCP", Buffer.concat([Buffer.from("fixture\0\0", "latin1"), deflateSync(image.icc)]))];
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), ...iccp, ...(image.exif === undefined ? [] : [chunk("eXIf", image.exif)]), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array())]);
}

type Xyz = readonly [number, number, number];

/** Display P3's colorants, adapted to the D50 profile connection space (Bradford), as Display P3 profiles state them. */
export const P3_COLORANTS: readonly [Xyz, Xyz, Xyz] = [
  [0.515_102, 0.241_196, -0.001_05],
  [0.291_965, 0.692_245, 0.041_885],
  [0.157_153, 0.066_561, 0.784_073],
];

/** The gamma the fixture profile's curves hold: 2.2 as u8Fixed8 (563 / 256). */
export const FIXTURE_GAMMA = 563 / 256;

const D50: Xyz = [0.9642, 1, 0.8249];

function s15(value: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeInt32BE(Math.round(value * 65_536), 0);
  return b;
}

function xyzTag(xyz: Xyz): Buffer {
  return Buffer.concat([Buffer.from("XYZ \0\0\0\0", "latin1"), ...xyz.map((v) => s15(v))]);
}

function textTag(text: string): Buffer {
  return Buffer.concat([Buffer.from("text\0\0\0\0", "latin1"), Buffer.from(`${text}\0`, "latin1")]);
}

function descTag(text: string): Buffer {
  const ascii = Buffer.from(`${text}\0`, "latin1");
  const head = Buffer.alloc(12);
  head.write("desc", 0, "latin1");
  head.writeUInt32BE(ascii.length, 8);
  // Then the empty Unicode and ScriptCode parts: language, count 0; code, count, 67 bytes.
  return Buffer.concat([head, ascii, Buffer.alloc(8), Buffer.alloc(3 + 67)]);
}

function gammaTag(gamma: number): Buffer {
  const b = Buffer.alloc(14);
  b.write("curv", 0, "latin1");
  b.writeUInt32BE(1, 8);
  b.writeUInt16BE(Math.round(gamma * 256), 12);
  return b;
}

const pad4 = (b: Buffer): Buffer => (b.length % 4 === 0 ? b : Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]));

/** An ICC v2 display profile: `colorants` (D50) and a pure-gamma curve, `FIXTURE_GAMMA`, for each channel. */
export function matrixProfile(colorants: readonly [Xyz, Xyz, Xyz], name: string): Buffer {
  return profileWith({ colorants, name, curve: gammaTag(FIXTURE_GAMMA) });
}

/** sRGB's colorants (D50), as sRGB profiles state them. */
export const SRGB_COLORANTS: readonly [Xyz, Xyz, Xyz] = [
  [0.436_066, 0.222_488, 0.013_916],
  [0.385_147, 0.716_873, 0.097_076],
  [0.143_066, 0.060_608, 0.714_096],
];

/** The sRGB curve as a parametric curve (type 3: g 2.4, a 1/1.055, b 0.055/1.055, c 1/12.92, d 0.04045). */
function srgbCurveTag(): Buffer {
  const b = Buffer.alloc(12);
  b.write("para", 0, "latin1");
  b.writeUInt16BE(3, 8);
  return Buffer.concat([b, ...[2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.040_45].map((v) => s15(v))]);
}

/** An ICC display profile with sRGB's colorants and curve: what an encoder writes for an ordinary sRGB image. */
export function srgbProfile(): Buffer {
  return profileWith({ colorants: SRGB_COLORANTS, name: "canvas-loop fixture: sRGB", curve: srgbCurveTag() });
}

function profileWith(a: { colorants: readonly [Xyz, Xyz, Xyz]; name: string; curve: Buffer }): Buffer {
  const { colorants, name, curve } = a;
  const tags: [string, Buffer][] = [
    ["desc", descTag(name)],
    ["cprt", textTag("CC0")],
    ["wtpt", xyzTag(D50)],
    ["rXYZ", xyzTag(colorants[0])],
    ["gXYZ", xyzTag(colorants[1])],
    ["bXYZ", xyzTag(colorants[2])],
    ["rTRC", curve],
    ["gTRC", curve],
    ["bTRC", curve],
  ];
  const tableSize = 4 + tags.length * 12;
  let offset = 128 + tableSize;
  const table = Buffer.alloc(tableSize);
  table.writeUInt32BE(tags.length, 0);
  const bodies: Buffer[] = [];
  for (const [i, [sig, data]] of tags.entries()) {
    table.write(sig, 4 + i * 12, "latin1");
    table.writeUInt32BE(offset, 8 + i * 12);
    table.writeUInt32BE(data.length, 12 + i * 12);
    const padded = pad4(data);
    bodies.push(padded);
    offset += padded.length;
  }
  const header = Buffer.alloc(128);
  header.writeUInt32BE(offset, 0);
  header.writeUInt32BE(0x02_10_00_00, 8);
  header.write("mntrRGB XYZ ", 12, "latin1");
  header.writeUInt16BE(2026, 24);
  header.writeUInt16BE(1, 26);
  header.writeUInt16BE(1, 28);
  header.write("acsp", 36, "latin1");
  s15(D50[0]).copy(header, 68);
  s15(D50[1]).copy(header, 72);
  s15(D50[2]).copy(header, 76);
  return Buffer.concat([header, table, ...bodies]);
}

const P3_COLOURS = [
  [200, 100, 50],
  [100, 170, 140],
  [128, 128, 128],
  [255, 255, 255],
] as const;

/** The decode-contract fixture's pixels: four colours in Display P3 (gamma 2.2), opaque in row 0 and at alpha 128 in row 1. */
export const DISPLAY_P3_FIXTURE = {
  width: 4,
  height: 2,
  rgba: Uint8Array.from([...P3_COLOURS.flatMap((c) => [...c, 255]), ...P3_COLOURS.flatMap((c) => [...c, 128])]),
};

/**
 * The fixture's colours in sRGB: each P3 value linearised with `FIXTURE_GAMMA`, taken through the
 * P3 colorants to XYZ (D50) and back through sRGB's, then sRGB-encoded. The first two differ from
 * the P3 values by 16 or more in a channel, so a decoder that ignores the profile fails.
 */
export const DISPLAY_P3_AS_SRGB = [
  [216, 93, 24],
  [72, 174, 139],
  [129, 129, 129],
  [255, 255, 255],
] as const;

/** The AVIF fixtures' pixels, 32×16: the `P3_COLOURS` as four 8×8 blocks a row, both rows opaque (the AVIF encoder here writes no alpha). Block centres are at x 4, 12, 20, 28. */
export const P3_BLOCKS = {
  width: 32,
  height: 16,
  rgba: Uint8Array.from(Array.from({ length: 32 * 16 }, (_, i) => [...(P3_COLOURS[Math.floor((i % 32) / 8)] ?? [0, 0, 0]), 255]).flat()),
};

/**
 * The `P3_COLOURS` as Display P3 with the sRGB transfer (as the P3 AVIF states it), in sRGB: linearised
 * with the sRGB curve, through the P3 colorants and back through sRGB's. The first two differ from the
 * P3 values by 15 or more in a channel.
 */
export const DISPLAY_P3_SRGB_TRANSFER_AS_SRGB = [
  [215, 93, 31],
  [72, 172, 138],
  [128, 128, 128],
  [255, 255, 255],
] as const;

/** `P3_BLOCKS` with the bottom row at alpha 128: the ICC AVIF fixtures' pixels. */
export const P3_BLOCKS_ALPHA = {
  width: 32,
  height: 16,
  rgba: P3_BLOCKS.rgba.map((v, i) => (i % 4 === 3 && i >= 32 * 8 * 4 ? 128 : v)),
};

/** A 1×1 RGBA PNG whose chunks all have valid CRCs but whose IDAT holds `idat` as its (compressed) data. */
export function pngWithIdat(idat: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", new Uint8Array())]);
}
