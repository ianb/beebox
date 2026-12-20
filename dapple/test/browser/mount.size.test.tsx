// A `size` that is a function of the starting params, in a browser mount: read
// once, from the defaults under the host's values or a moment's; a later
// param change or a restart does not resize the figure.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { mountFigure } from "@ianb/dapple/browser";
import type { AcceptsDecl, ParamValues } from "@ianb/dapple";
import { DappleFigure } from "@ianb/dapple/react";
import { FakeElement, asHTMLElement, captureWarningsAsync, fakeGpu, runFrames, settle } from "../fake-dom.js";

const accepts = { params: { rows: { type: "number", min: 1, max: 6, step: 1, default: 2 }, layout: { type: "select", options: ["wide", "tall"], default: "wide" } } } as const satisfies AcceptsDecl;
let calls = 0;
const module = {
  accepts,
  size: (p: ParamValues<typeof accepts.params>) => {
    calls += 1;
    return p.layout === "wide" ? { width: 300, height: 40 * p.rows } : { width: 120, height: 80 * p.rows };
  },
  draw: () => null,
};
const manifest = { moments: { tall: { params: { rows: 4, layout: "tall" } } } };

async function mounted(extra: object): Promise<{ canvas: FakeElement; handle: ReturnType<typeof mountFigure>; errors: unknown[] }> {
  const host = new FakeElement("div");
  const errors: unknown[] = [];
  const handle = mountFigure(asHTMLElement(host), { module, manifest, gpu: fakeGpu(), onError: (e) => errors.push(e), ...extra });
  await settle();
  const canvas = host.find((el) => el.tagName === "canvas") ?? assert.fail("no canvas");
  return { canvas, handle, errors };
}

const sizeOf = (canvas: FakeElement): [number, number] => [canvas.width, canvas.height];

test("the mount's size comes from the defaults, the host's starting values, or a moment's params", async () => {
  assert.deepEqual(sizeOf((await mounted({})).canvas), [300, 80]);
  assert.deepEqual(sizeOf((await mounted({ initialParams: { rows: 3 } })).canvas), [300, 120]);
  const at = await mounted({ moment: "tall", initialParams: { rows: 1 } });
  assert.deepEqual(at.errors, []);
  assert.deepEqual(sizeOf(at.canvas), [120, 320], "the moment's params replace the mount's");
});

test("a param change after the mount does not resize, and a restart keeps the size", async () => {
  const m = await mounted({ initialParams: { rows: 3 } });
  const before = calls;
  m.handle.setParam("rows", 6);
  m.handle.setParam("layout", "tall");
  runFrames(3);
  assert.deepEqual({ ...m.handle.params }, { rows: 6, layout: "tall" });
  assert.deepEqual(sizeOf(m.canvas), [300, 120]);
  m.handle.restart(7);
  runFrames(3);
  assert.deepEqual(sizeOf(m.canvas), [300, 120]);
  assert.equal(calls, before, "the size function is not called again");
  m.handle();
});

test("a starting value the figure refuses is dropped for the size as for the run, warned of once", async () => {
  const warnings = await captureWarningsAsync(async () => {
    assert.deepEqual(sizeOf((await mounted({ initialParams: { rows: "many", layout: "tall" } })).canvas), [120, 160]);
  });
  assert.equal(warnings.filter((w) => w.includes('initial param "rows"')).length, 1, warnings.join("\n"));
});

test("a size function that returns no size fails the mount with an error naming the figure's size", () => {
  const bad = { ...module, size: () => ({ width: 0, height: 10 }) };
  assert.throws(() => mountFigure(asHTMLElement(new FakeElement("div")), { module: bad, gpu: fakeGpu() }), /the figure's size\(params\), called with the starting params \{"rows":2,"layout":"wide"\}, must be \{ width, height \}/u);
});

test("<DappleFigure> sizes its placeholder from the starting params", () => {
  const html = (props: object): string => renderToString(createElement(DappleFigure, { module, ...props }));
  assert.match(html({}), /aspect-ratio:300 \/ 80/u);
  assert.match(html({ initialParams: { rows: 4, layout: "tall" } }), /aspect-ratio:120 \/ 320/u);
  assert.match(html({ params: { rows: 3, layout: "wide" }, onParamsChange: () => {} }), /aspect-ratio:300 \/ 120/u);
});
