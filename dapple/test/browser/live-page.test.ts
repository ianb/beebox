// The live page's handle for page script: the `.dapple-figure` element's `figure`
// and the bubbling `dapple-figure-ready` event that carries it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mountSketch, type EmittedEvent } from "@ianb/dapple/browser";
import { exposeFigure, FIGURE_READY, type PageFigure } from "../../src/browser/live-page.js";
import { FakeElement, asHTMLElement, makeModule, fakeGpu, runFrames, settle } from "../fake-dom.js";

test("page script gets the figure's setParam and trigger from its element, and its calls are recorded as param and trigger events", async () => {
  const body = new FakeElement("body");
  const host = new FakeElement("main");
  body.append(host);
  const { module } = makeModule();
  const events: EmittedEvent[] = [];
  const mounted = mountSketch(asHTMLElement(host), { module, gpu: fakeGpu(), onEvent: (e) => events.push(e) });
  const container = host.children[0];
  assert.ok(container !== undefined && container.className === "dapple-figure");

  const heard: unknown[] = [];
  body.addEventListener(FIGURE_READY, (e) => heard.push(e instanceof CustomEvent ? e.detail : undefined));
  const figure = exposeFigure(asHTMLElement(container), mounted);
  assert.deepEqual(heard, [figure], "the ready event bubbles up the page with the handle as its detail");
  assert.equal(Reflect.get(container, "figure"), figure, "the element holds the same handle");
  assert.deepEqual(Object.keys(figure).toSorted(), ["setParam", "trigger"], "only setParam and trigger: page script cannot dispose the figure");
  assert.ok(Object.isFrozen(figure));

  // A call before the figure runs waits for it, as mountSketch's own handle does.
  const pageFigure: PageFigure = figure;
  pageFigure.setParam("speed", 2);
  await settle();
  runFrames(2);
  pageFigure.trigger("reset");
  runFrames(1);
  await settle();
  const recorded = events.flatMap((e): { type: string; name: string; value?: unknown }[] => (e.type === "param" ? [{ type: e.type, name: e.name, value: e.value }] : e.type === "trigger" ? [{ type: e.type, name: e.name }] : []));
  assert.deepEqual(
    recorded,
    [
      { type: "param", name: "speed", value: 2 },
      { type: "trigger", name: "reset" },
    ],
    "the page's calls land in the recorded events as a panel edit's do, so an events file replays them",
  );
  mounted.dispose();
});
