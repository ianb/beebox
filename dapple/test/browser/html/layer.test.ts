// The HTML layer in a DOM (plan:dapple-html-layer, track D), with
// linkedom: one element per key, kept across frames and removed when its key
// does not return; a press, a `#msg:` link and Esc reach the runtime as `html`
// messages; Markdown is built without innerHTML, raw HTML as text; a Markdown
// module that arrives after its popup changed is dropped.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import type { HtmlMsg } from "../../../src/core/tea.js";
import { HtmlLayer } from "../../../src/browser/html/layer.js";
import type { HtmlPlaced } from "../../../src/scene/html/nodes.js";
import { escapeMarkdown } from "../../../src/scene/html/escape.js";

const { window, document } = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(globalThis, { window, document, Node: window.Node, HTMLElement: window.HTMLElement, Element: window.Element });

/** Let the layer's dynamic import of the Markdown module settle. */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
}

function setup(): { layer: HtmlLayer; sent: HtmlMsg[]; root: HTMLElement } {
  const root = document.createElement("div");
  const canvas = document.createElement("canvas");
  root.append(canvas);
  document.body.append(root);
  const layer = new HtmlLayer(canvas, { size: { width: 200, height: 100 }, images: undefined });
  const sent: HtmlMsg[] = [];
  layer.bind({ html: (m) => sent.push(m), enableSound: () => {} });
  return { layer, sent, root };
}

const popup = (markdown: string): HtmlPlaced => ({ spec: { kind: "popup", key: "card", markdown, side: "top", maxWidth: 200, close: true }, anchor: [50, 50] });
const buttons: HtmlPlaced = { spec: { kind: "buttons", key: "zoom", corner: "top-right", direction: "row", items: [{ key: "in", label: "+", pressed: undefined, disabled: false }, { key: "glow", label: "Glow", pressed: true, disabled: false }] }, anchor: [190, 8] };

test("a key's element is kept across frames and goes when the key does not return", async () => {
  const { layer, root } = setup();
  layer.sync([popup("hello"), buttons]);
  const first = root.querySelector(".dapple-popup");
  layer.sync([popup("hello"), buttons]);
  assert.equal(root.querySelector(".dapple-popup"), first, "the same element: its focus and scroll survive");
  layer.sync([buttons]);
  assert.equal(root.querySelector(".dapple-popup"), null);
  assert.ok(root.querySelector(".dapple-html") !== null, "the layer sits after the canvas");
  layer.remove();
  assert.equal(root.querySelector(".dapple-html"), null);
});

test("presses, #msg: links, the close button and Esc reach the runtime as html messages", async () => {
  const { layer, sent, root } = setup();
  layer.sync([popup("go to [the park](#msg:park) or [site](https://example.org)"), buttons]);
  await settle();
  const [plus, glow] = [...root.querySelectorAll(".dapple-button")];
  assert.equal(glow?.getAttribute("aria-pressed"), "true", "a toggle shows its state");
  assert.equal(plus?.getAttribute("aria-pressed"), null, "a plain button has none");
  plus?.dispatchEvent(new window.Event("click"));
  root.querySelector(".dapple-msg-link")?.dispatchEvent(new window.Event("click"));
  const web = root.querySelector('a[target="_blank"]');
  assert.equal(web?.getAttribute("href"), "https://example.org/");
  assert.equal(web?.getAttribute("rel"), "noopener noreferrer");
  root.querySelector(".dapple-popup-close")?.dispatchEvent(new window.Event("click"));
  const esc = new window.Event("keydown");
  Object.defineProperty(esc, "key", { value: "Escape" });
  root.querySelector(".dapple-popup")?.dispatchEvent(esc);
  assert.deepEqual(sent, [
    { type: "html", event: "press", key: "in" },
    { type: "html", event: "link", key: "card", msg: "park" },
    { type: "html", event: "close", key: "card" },
    { type: "html", event: "close", key: "card" },
  ]);
});

test("raw HTML in the Markdown is text, never markup", async () => {
  const { layer, root } = setup();
  layer.sync([popup("hi <img src=x onerror=alert(1)> **bold**")]);
  await settle();
  const body = root.querySelector(".dapple-popup-body");
  assert.equal(body?.querySelector("img"), null, "no element made from the raw tag");
  assert.ok(body?.textContent?.includes("<img src=x onerror=alert(1)>"));
  assert.equal(body?.querySelector("strong")?.textContent, "bold");
});

test("a Markdown module that arrives after the popup changed builds the newer text only", async () => {
  const { layer, root } = setup();
  layer.sync([popup("first")]);
  layer.sync([popup("second")]);
  await settle();
  assert.equal(root.querySelector(".dapple-popup-body")?.textContent, "second");
});

test("elements follow draw order, so Tab order and paint order match the drawing", () => {
  const { layer, root } = setup();
  layer.sync([buttons]);
  layer.sync([popup("hello"), buttons]);
  const kids = [...(root.querySelector(".dapple-html")?.children ?? [])].map((el) => el.className);
  assert.deepEqual(kids, ["dapple-popup", "dapple-buttons"]);
});

test("closeTop closes the closable popup drawn last that shows, as its close button does", () => {
  const { layer, sent } = setup();
  const card = (key: string, a: { close: boolean; anchor?: [number, number] }): HtmlPlaced => ({ spec: { kind: "popup", key, markdown: key, side: "top", maxWidth: 200, close: a.close }, anchor: a.anchor ?? [50, 50] });
  assert.equal(layer.closeTop(), false, "no popup: nothing to close");
  // Drawn last: "note" (no close), then "away" (closable, but its point is off the canvas), so "b" is the top one that can close.
  layer.sync([card("a", { close: true }), card("b", { close: true }), buttons, card("note", { close: false }), card("away", { close: true, anchor: [500, 50] })]);
  assert.equal(layer.closeTop(), true);
  assert.deepEqual(sent, [{ type: "html", event: "close", key: "b" }]);
  layer.sync([card("a", { close: true }), buttons, card("note", { close: false })]);
  assert.equal(layer.closeTop(), true);
  layer.sync([buttons, card("note", { close: false })]);
  assert.equal(layer.closeTop(), false, "only a card with no close is left");
  assert.deepEqual(sent.map((m) => m.key), ["b", "a"]);
});

test("a card takes focus from a press, and a pointer click on its words gives focus back to an engaged canvas", () => {
  const { layer, root } = setup();
  const canvas = root.querySelector("canvas");
  assert.ok(canvas !== null);
  canvas.setAttribute("tabindex", "0");
  layer.sync([popup("words and [a link](https://example.org)")]);
  const card = root.querySelector(".dapple-popup");
  assert.equal(card?.getAttribute("tabindex"), "-1", "a press on the words keeps focus in the figure");
  let focused = 0;
  canvas.focus = (): void => void (focused += 1);
  let collapsed = true;
  Object.assign(document, { getSelection: () => ({ isCollapsed: collapsed }) });
  const click = (target: Element | null | undefined, detail: number): void => {
    const ev = new window.Event("click", { bubbles: true });
    Object.defineProperty(ev, "detail", { value: detail });
    target?.dispatchEvent(ev);
  };
  click(root.querySelector(".dapple-popup-body"), 1);
  assert.equal(focused, 1, "a click on the words");
  click(root.querySelector(".dapple-popup-body"), 0);
  click(root.querySelector(".dapple-popup-close"), 1);
  collapsed = false;
  click(root.querySelector(".dapple-popup-body"), 1);
  assert.equal(focused, 1, "not a keyboard click, the close button, or the end of a selection");
  layer.remove();
});

test("escaped outside text shows as itself in the card", async () => {
  const { layer, root } = setup();
  const name = "*Bar* _x_ [y](z) `c` <b>t</b> | # 1. &amp;";
  layer.sync([popup(`# ${escapeMarkdown(name)}\n\n- ${escapeMarkdown("- dash")}`)]);
  await settle();
  const body = root.querySelector(".dapple-popup-body");
  assert.equal(body?.querySelector("h3")?.textContent, name, "a heading of the name");
  assert.equal(body?.querySelector("li")?.textContent, "- dash");
  assert.deepEqual([...(body?.querySelectorAll("em, strong, a, code, b") ?? [])], [], "no markup made from the text");
});

test("a figure with no HTML nodes gets no layer in the page", () => {
  const { layer, root } = setup();
  layer.sync([]);
  assert.equal(root.querySelector(".dapple-html"), null);
});
