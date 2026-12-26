// A tab that loads quickly shows no "Loading…" flash; a slow one says it is
// loading. The region is busy from the start, for the screenshot command.
// First, and bare: React DOM must load after the happy-dom window exists.
import { mount } from "../../helpers/dom-harness.js";
import { createElement as h } from "react";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { eventually } from "@ianbicking/tap-check/check";
import { PendingFileView } from "../../../src/components/FileView/PendingFileView.js";
import { boxRecovery } from "../../../src/lib/trpc/box-recovery.js";

void test("the loading text is hidden at first and shows when the load is slow", async (t) => {
  const view = await mount(h(PendingFileView, { label: "Loading…" }));
  t.teardown(() => view.unmount());
  const read = () => {
    const region = view.container.querySelector('[role="status"]');
    return { hidden: region?.classList.contains("invisible"), busy: region?.getAttribute("aria-busy"), text: region?.textContent };
  };
  t.check(read(), { hidden: true, busy: "true", text: "Loading…" });
  await eventually(async () => { await view.act(() => {}); return read().hidden === false; }, { label: "the loading text shows" });
});

// While the box restarts, a load waits for it and then goes by itself. The view
// says so: "Loading…" for minutes reads as a hang.
void test("while the box is not answering, the view says so", async (t) => {
  const view = await mount(h(PendingFileView, { label: "Loading…" }));
  t.teardown(() => view.unmount());
  let stopWaiting = (): void => {};
  t.teardown(() => stopWaiting());
  await view.act(() => { stopWaiting = boxRecovery.wait({ delayMs: 60_000, releasable: true }, () => {}); });
  t.check(view.container.querySelector('[role="status"]')?.textContent, "The box is not answering. It may be restarting. This opens when the box is back.");
});
