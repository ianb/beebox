// `suggestions` on a text param, with HTML `<datalist>` meaning: the panel
// and an over-canvas box offer the list; the value is still any string.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { mountFigure } from "@ianb/dapple/browser";
import type { AcceptsDecl, DrawTools, ParamsDecl } from "@ianb/dapple";
import { checkParam } from "../../../src/browser/param-validate.js";
import { manifestFacts } from "../../../src/headless/manifest.js";
import { toTeaModule } from "../../../src/headless/tea-load.js";
import { ParamControls } from "../../../src/react/SketchFigure/figure/ParamControls.js";
import { FakeElement, asHTMLElement, fakeGpu, settle } from "../../fake-dom.js";

const TONES = ["warm", "cool", "neutral"] as const;
const accepts = { params: { tone: { type: "text", default: "warm", maxLength: 12, suggestions: TONES } } } as const satisfies AcceptsDecl;
const base = { size: { width: 200, height: 100 }, draw: () => null };

test("the declaration keeps its suggestions, in the loaded module and the manifest's generated copy", () => {
  const module = toTeaModule({ ...base, accepts });
  assert.deepEqual(module.params["tone"], { type: "text", default: "warm", maxLength: 12, suggestions: ["warm", "cool", "neutral"] });
  assert.deepEqual(manifestFacts(module).accepts?.params?.["tone"], module.params["tone"]);
});

test("a bad suggestions list names the field, and suggestions with multiline is refused", () => {
  const load = (tone: object): unknown => toTeaModule({ ...base, accepts: { params: { tone: { type: "text", default: "", ...tone } } } });
  assert.throws(() => load({ suggestions: [] }), /params\.tone: "suggestions" must be a non-empty list of strings/u);
  assert.throws(() => load({ suggestions: ["a", 2] }), /params\.tone: "suggestions" must be a non-empty list of strings/u);
  assert.throws(() => load({ suggestions: "warm" }), /params\.tone: "suggestions" must be a non-empty list of strings/u);
  assert.throws(() => load({ suggestions: ["a", "a"] }), /params\.tone: "suggestions" must be distinct/u);
  assert.throws(() => load({ suggestions: ["short", "much too long"], maxLength: 6 }), /params\.tone: the suggestion "much too long" is longer than "maxLength" 6/u);
  assert.throws(() => load({ suggestions: ["a"], multiline: true }), /params\.tone: "suggestions" cannot be combined with "multiline"/u);
  assert.throws(() => toTeaModule({ ...base, accepts: { params: { n: { type: "number", min: 0, max: 1, default: 0, suggestions: ["a"] } } } }), /params\.n/u);
});

test("a value outside the suggestions is accepted; maxLength still bounds it", () => {
  const param = toTeaModule({ ...base, accepts }).params["tone"];
  assert.ok(param !== undefined);
  assert.deepEqual(checkParam(param, "teal"), { ok: true, value: "teal" });
  assert.equal(checkParam(param, "thirteen chars").ok, false);
});

test("the built-in panel gives the text box a datalist of the suggestions", async () => {
  const mount = new FakeElement("div");
  const teardown = mountFigure(asHTMLElement(mount), { module: { ...base, accepts }, gpu: fakeGpu(), initialParams: { tone: "anything" } });
  await settle();
  const input = mount.find((el) => el.tagName === "input" && el.type === "text");
  const list = mount.find((el) => el.tagName === "datalist");
  assert.ok(input !== null && list !== null);
  assert.equal(input.value, "anything", "a host sets a value that is not in the list");
  assert.equal(input.attributes.get("list"), Reflect.get(list, "id"));
  assert.match(String(Reflect.get(list, "id")), /^dapple-suggestions-\d+$/u);
  assert.deepEqual(list.children.map((o) => [o.tagName, o.value]), [["option", "warm"], ["option", "cool"], ["option", "neutral"]]);
  assert.equal(list.parent, input.parent, "the list sits beside its input");
  teardown();
});

test("an over-canvas text box gets its datalist on the stage, removed with it", async () => {
  const mount = new FakeElement("div");
  const module = {
    size: base.size,
    accepts: { params: { tone: { ...accepts.params.tone, panel: false } } },
    draw: (d: DrawTools) => {
      d.control("tone", { x: 20, y: 40, w: 120, h: 24 });
      return null;
    },
  };
  const teardown = mountFigure(asHTMLElement(mount), { module, gpu: fakeGpu() });
  await settle();
  const input = mount.find((el) => el.className.includes("dapple-overlay-input"));
  const list = mount.find((el) => el.tagName === "datalist");
  assert.ok(input !== null && list !== null);
  assert.equal(input.attributes.get("list"), Reflect.get(list, "id"));
  assert.equal(list.parent, input.parent);
  teardown();
  assert.equal(mount.find((el) => el.tagName === "datalist"), null);
});

test("<ParamControls> renders the same datalist; a text param without suggestions has none", () => {
  const html = (decl: ParamsDecl): string =>
    renderToString(createElement(ParamControls, { decl, values: { tone: "warm" }, onParam: () => {}, onPress: () => {} }));
  const with_ = html(accepts.params);
  const id = /<input[^>]* list="([^"]+)"/u.exec(with_)?.[1];
  assert.ok(id !== undefined, with_);
  assert.ok(with_.includes(`<datalist id="${id}"><option value="warm">warm</option><option value="cool">cool</option><option value="neutral">neutral</option></datalist>`), with_);
  const without = html({ tone: { type: "text", default: "warm" } });
  assert.ok(!without.includes("datalist") && !/ list=/u.test(without), without);
});
