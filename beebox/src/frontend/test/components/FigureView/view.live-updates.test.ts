// An open figure follows edits to everything it is made of: the card's own
// `data`, and any file its entry can import from the card's attach scope.
// Before, only the entry file counted, so a figure embedded in an open card
// kept its old contents while the same card opened again showed the new ones
// (issues/closed/bugs/2026-11-13-embedded-card-does-not-show-its-updates.md).
// First, and bare: React DOM must load after the happy-dom window exists.
import { mount } from "../../helpers/dom-harness.js";
import { createElement as h } from "react";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { eventually } from "@ianbicking/tap-check/check";
import type * as FigureViewModule from "../../../src/components/FigureView/view.js";
import * as api from "../../../src/api.js";
import type { RealtimeEvent } from "../../../src/hooks/useBusSubscription.js";
import type { UseLiveRefreshOptions } from "../../../src/hooks/useLiveRefresh.js";

// The compiled entry, as a data: URL. FigureView appends `/figure/module.js?…`
// to the API base; the trailing `//` makes that a comment in the module.
const MODULE = "data:text/javascript,export default (lib, { mount, figure }) => { if (figure.data.bars === 0) throw new Error('no bars'); mount.textContent = 'bars: ' + figure.data.bars; };//";

void test("a figure follows edits to its card's data and to its attached files", async (t) => {
  let live: UseLiveRefreshOptions | null = null;
  const { FigureView } = await t.mockImport<typeof FigureViewModule>("../../../src/components/FigureView/view.tsx", {
    "../../../src/api.ts": { ...api, getApiBase: () => MODULE },
    "../../../src/components/Markdown/body.tsx": { Markdown: () => null },
    "../../../src/hooks/useLiveRefresh.ts": { useLiveRefresh: (opts: UseLiveRefreshOptions) => { live = opts; return { connected: true }; } },
  });
  const figure = (bars: number) => h(FigureView, {
    data: { path: "_content/figures/Bars.figure.card", type: "figure", frontmatter: { runtime: "d3", entry: "attach/sketch.ts", data: { bars } } },
    mode: "embed",
    onNavigate: () => {},
  });
  const view = await mount(figure(3));
  t.teardown(() => view.unmount());
  const shows = (text: string) => eventually(async () => { await view.act(() => {}); return view.container.textContent === text; }, { label: text });
  await shows("bars: 3");

  await view.rerender(figure(5));
  await shows("bars: 5");

  // Data the sketch throws on shows an error; correcting the data clears it.
  await view.rerender(figure(0));
  await eventually(async () => { await view.act(() => {}); return view.container.textContent?.includes("no bars") === true; }, { label: "the error shows" });
  await view.rerender(figure(7));
  await shows("bars: 7");

  const reloads = (path: string): boolean | undefined => {
    const event: RealtimeEvent = { event: "file-change", data: { event: "change", path } };
    return live?.when(event);
  };
  t.check({
    entry: reloads("_content/figures/Bars.attach/sketch.ts"),
    helper: reloads("_content/figures/Bars.attach/lib/scale.ts"),
    otherFigure: reloads("_content/figures/Bars2.attach/sketch.ts"),
  }, { entry: true, helper: true, otherFigure: false });
});
