// The live page's handle for page script: the `.dapple-figure` element's `dappleHandle`
// and the bubbling `dapple-handle-ready` event that carries it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mountFigure, type EmittedEvent } from "@ianb/dapple/browser";
import { exposeFigure, HANDLE_READY, type PageFigure } from "../../src/browser/live-page.js";
import { FakeElement, asHTMLElement, makeModule, fakeGpu, runFrames, settle } from "../fake-dom.js";

test("page script gets the figure's setParam and press from its element, and its calls are recorded as param and button events", async () => {
  const body = new FakeElement("body");
  const host = new FakeElement("main");
  body.append(host);
  const { module } = makeModule();
  const events: EmittedEvent[] = [];
  const mounted = mountFigure(asHTMLElement(host), { module, gpu: fakeGpu(), onEvent: (e) => events.push(e) });
  const container = host.children[0];
  assert.ok(container !== undefined && container.className === "dapple-figure");

  const heard: unknown[] = [];
  assert.equal(HANDLE_READY, "dapple-handle-ready");
  body.addEventListener(HANDLE_READY, (e) => heard.push(e instanceof CustomEvent ? e.detail : undefined));
  const figure = exposeFigure(asHTMLElement(container), mounted);
  assert.deepEqual(heard, [figure], "the ready event bubbles up the page with the handle as its detail");
  assert.equal(Reflect.has(container, "figure"), false);
  assert.equal(Reflect.get(container, "dappleHandle"), figure, "the element holds the same handle");
  assert.deepEqual(Object.keys(figure).toSorted(), ["press", "setParam"], "only setParam and press: page script cannot dispose the figure");
  assert.ok(Object.isFrozen(figure));

  // A call before the figure runs waits for it, as mountFigure's own handle does.
  const pageFigure: PageFigure = figure;
  pageFigure.setParam("speed", 2);
  await settle();
  runFrames(2);
  pageFigure.press("reset");
  runFrames(1);
  await settle();
  const recorded = events.flatMap((e): { type: string; name: string; value?: unknown }[] => (e.type === "param" ? [{ type: e.type, name: e.name, value: e.value }] : e.type === "button" ? [{ type: e.type, name: e.name }] : []));
  assert.deepEqual(
    recorded,
    [
      { type: "param", name: "speed", value: 2 },
      { type: "button", name: "reset" },
    ],
    "the page's calls land in the recorded events as a panel edit's do, so an inputs file replays them",
  );
  mounted.dispose();
});
