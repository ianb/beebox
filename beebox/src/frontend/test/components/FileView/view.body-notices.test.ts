// A card body stays mounted while an "out of date" or "section not found"
// marker comes and goes above it. A failed re-read (the file briefly missing,
// the box restarting) must not reset the body under the reader. Issue:
// issues/closed/bugs/2026-11-03-card-contents-menu-collapses-and-reappears.md
// First, and bare: React DOM must load after the happy-dom window exists.
import { mount } from "../../helpers/dom-harness.js";
import { createElement as h, useEffect } from "react";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { withBodyNotices } from "../../../src/components/FileView/view.js";
import { isInTrash } from "../../../../shared/trash-path.js";

let mounts = 0;
function Body() {
  useEffect(() => {
    mounts += 1;
  }, []);
  return h("p", { id: "body" }, "The card's text.");
}

function render({ path, stale, sectionMissed }: { path: string; stale: boolean; sectionMissed: boolean }) {
  const failure = stale ? { headline: "Card not found: x.doc.card", detail: "" } : null;
  return h("div", null, withBodyNotices({ inTrash: isInTrash(path), stale: failure, onRefresh: () => {}, sectionMissed, missingView: null }, h(Body)));
}

void test("the body keeps its node while the markers come and go", async (t) => {
  mounts = 0;
  const path = "_content/x.doc.card";
  const view = await mount(render({ path, stale: false, sectionMissed: false }));
  t.teardown(() => view.unmount());
  const body = view.container.querySelector("#body");
  for (const state of [{ stale: true, sectionMissed: false }, { stale: true, sectionMissed: true }, { stale: false, sectionMissed: false }]) {
    await view.rerender(render({ path, ...state }));
    t.check({ state, same: view.container.querySelector("#body") === body, mounts }, { state, same: true, mounts: 1 });
  }
  t.check(view.container.textContent, "The card's text.");
});

// An open card follows its file into the trash and out again. The panel gave no
// sign of it (issue 2026-10-08-open-card-silently-follows-into-trash).
void test("a card is marked while its file is in the trash, however it got there", async (t) => {
  const at = (path: string) => render({ path, stale: false, sectionMissed: false });
  const view = await mount(at("/_bookkeeping/trash/Ledger.doc.card"));
  t.teardown(() => view.unmount());
  const mark = () => view.container.querySelector("[role=status]")?.textContent;
  t.check(mark(), "In the trash");
  await view.rerender(at("_content/lending/Ledger.doc.card"));
  t.check(mark(), undefined);
  await view.rerender(at("_bookkeeping/trash/Ledger.doc.card"));
  t.check(mark(), "In the trash");
  // Another folder of the same name is not the trash.
  await view.rerender(at("_content/_bookkeeping/trash/Ledger.doc.card"));
  t.check(mark(), undefined);
});
