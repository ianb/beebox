// attachFigure decodes a module's images before the figure starts (docs/draw-images.md):
// each bitmap closes once read or on failure, a failure is
// reported once, and a teardown during decoding drops the result and starts
// nothing. `createImageBitmap` and `OffscreenCanvas` are stand-ins here; the
// real decode is checked in a browser (decode-contract gate).
import assert from "node:assert/strict";
import { test } from "node:test";
import { attachFigure } from "@ianb/dapple/browser";
import { SketchUsageError } from "../../src/core/errors.js";
import type { DrawTools } from "../../src/core/tea.js";
import { asPlaygroundModule } from "../../src/browser/sketch-types.js";
import { FakeElement, asHTMLCanvas, fakeGpu, settle, settleUntil } from "../fake-dom.js";
import { pngWithIdat, writePng } from "../images/png-write.js";
import { preloadImages } from "../../src/scene/images/preload.js";
import { decodeInBrowser } from "../../src/browser/scene/image-decode.js";

const DOT = new Uint8Array(writePng({ width: 2, height: 1, rgba: new Uint8Array(8).fill(200) }));

interface Stand {
  closed: number;
  decodes: number;
  reads: number;
  /** Hold each decode until `release` is called. */
  hold: boolean;
  release: () => void;
  /** getImageData throws. */
  failRead: boolean;
}

function standIns(): Stand {
  const stand: Stand = { closed: 0, decodes: 0, reads: 0, hold: false, release: () => {}, failRead: false };
  Object.assign(globalThis, {
    createImageBitmap: async () => {
      stand.decodes++;
      if (stand.hold) await new Promise<void>((resolve) => (stand.release = resolve));
      return { width: 2, height: 1, close: () => void stand.closed++ };
    },
    OffscreenCanvas: class {
      getContext(): object {
        return {
          drawImage: () => {},
          getImageData: (...[, , w, h]: [number, number, number, number]) => {
            stand.reads++;
            if (stand.failRead) throw new RangeError("read failed");
            return { data: new Uint8ClampedArray(w * h * 4).fill(200) };
          },
        };
      }
    },
  });
  return stand;
}

function attach(a: { errors: unknown[]; leases: { n: number }; images: unknown }): ReturnType<typeof attachFigure> {
  const gpu = fakeGpu();
  const canvas = new FakeElement("canvas");
  return attachFigure(asHTMLCanvas(canvas), {
    renderer: "gpu",
    module: asPlaygroundModule({ accepts: {}, images: a.images, init: () => ({}), update: (m: object) => m, draw: (d: DrawTools) => [d.use(d.image("dot"), 0, 0)] }),
    seed: 1,
    paused: true,
    onCompletedTicks: () => {},
    onError: (e) => a.errors.push(e),
    gpu: { ...gpu, lease: async () => {
      a.leases.n++;
      return gpu.lease === undefined ? Promise.reject(new RangeError("no lease")) : gpu.lease();
    } },
  });
}

test("the images decode before the figure starts, and d.image draws them", async () => {
  const stand = standIns();
  const errors: unknown[] = [];
  const leases = { n: 0 };
  const attached = attach({ errors, leases, images: { dot: DOT } });
  await settleUntil(() => attached.runtime !== undefined || errors.length > 0);
  assert.deepEqual(errors, []);
  assert.ok(attached.runtime !== undefined, "the figure runs: its first draw found the image");
  assert.equal(stand.closed, 1, "the bitmap closed once read");
  attached.teardown();
});

test("a decode that fails is reported once, naming the image, and the bitmap closes", async () => {
  const stand = standIns();
  stand.failRead = true;
  const errors: unknown[] = [];
  const leases = { n: 0 };
  attach({ errors, leases, images: { dot: DOT } });
  await settleUntil(() => errors.length > 0);
  await settle();
  assert.equal(errors.length, 1);
  assert.ok(errors[0] instanceof SketchUsageError && /image "dot": the PNG file does not decode \(read failed\)/.test(errors[0].message), String(errors[0]));
  assert.equal(stand.closed, 1);
  assert.equal(leases.n, 0, "no device was asked for");
});

test("a bad images export is reported before anything decodes", async () => {
  standIns();
  const errors: unknown[] = [];
  attach({ errors, leases: { n: 0 }, images: { dot: "./dot.png" } });
  await settle();
  assert.ok(errors[0] instanceof SketchUsageError && /images\.dot must be an imported image file's bytes/.test(errors[0].message), String(errors[0]));
});

test("a teardown while the images decode closes the one in flight unread, decodes no other, and starts nothing", async () => {
  const stand = standIns();
  stand.hold = true;
  const errors: unknown[] = [];
  const leases = { n: 0 };
  const attached = attach({ errors, leases, images: { dot: DOT, other: DOT } });
  await settleUntil(() => stand.decodes > 0);
  attached.teardown();
  stand.release();
  await settle();
  assert.deepEqual(errors, []);
  assert.equal(stand.closed, 1, "the bitmap still closes");
  assert.equal(stand.reads, 0, "it is not read back");
  assert.equal(stand.decodes, 1, "the second image is not decoded");
  assert.equal(leases.n, 0, "the figure never asked for a device");
  assert.equal(attached.runtime, undefined);
});

test("a PNG whose image data does not inflate is refused before createImageBitmap, as headless refuses it", async () => {
  const stand = standIns();
  const corrupt = new Uint8Array(pngWithIdat(new Uint8Array([0x78, 0x9c, 0xff, 0xff, 0xff, 0x00, 0x01, 0x02])));
  await assert.rejects(preloadImages({ corrupt }, { decode: decodeInBrowser }), (e: unknown) => e instanceof SketchUsageError && /image "corrupt": the PNG file does not decode \(the file has image data that does not inflate/.test(e.message));
  assert.equal(stand.decodes, 0);
});

test("a teardown while a PNG's stream is checked decodes nothing", async () => {
  const stand = standIns();
  let torn = false;
  const decoding = decodeInBrowser(DOT, { header: { format: "PNG", mime: "image/png", width: 2, height: 1 }, stopped: () => torn });
  torn = true;
  assert.equal(await decoding, undefined);
  assert.equal(stand.decodes, 0, "createImageBitmap was not called");
});
