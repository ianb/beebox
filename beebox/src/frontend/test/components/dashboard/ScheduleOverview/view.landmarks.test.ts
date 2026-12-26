// The dashboard's Schedules card names one region "Schedules", not two: the
// table's scroll region carries the name (axe `landmark-unique`).

// First, and bare: React DOM must load after the happy-dom window exists.
import { mount } from "../../../helpers/dom-harness.js";
import { createElement as h } from "react";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createTRPCClient } from "@trpc/client";
import { observable } from "@trpc/server/observable";
import type { AppRouter } from "@backend/trpc/routers.js";
import { trpc, type RouterOutput } from "../../../../src/lib/trpc/client.js";
import { ScheduleOverview } from "../../../../src/components/dashboard/ScheduleOverview/view.js";

type Schedule = RouterOutput["scheduler"]["schedules"]["schedules"][number];

const schedule: Schedule = {
  name: "tidy", schedule: "0 9 * * *", scheduleType: "cron", cadence: "daily",
  enabled: true, once: false, lastRun: null, lastResult: null, lastError: null,
  lastDeferReason: null, lastSummary: null, runStrip: [], onWakeup: false, runs: "", runCount: 0,
};

/** The names of the landmark regions: a labelled `section`, or `role="region"`. */
function regionNames(container: HTMLElement): string[] {
  return [...container.querySelectorAll('[role="region"], section[aria-label], section[aria-labelledby]')].map((el) => {
    const id = el.getAttribute("aria-labelledby");
    return el.getAttribute("aria-label") ?? (id === null ? "" : document.getElementById(id)?.textContent ?? "");
  });
}

void test("one region is named Schedules", async (t) => {
  const client = createTRPCClient<AppRouter>({ links: [() => () => observable(() => () => {})] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  const view = await mount(h(trpc.Provider, { client, queryClient,
    children: h(QueryClientProvider, { client: queryClient, children: h(ScheduleOverview, { schedules: [schedule], recentTicks: [] }) }) }));
  t.check(regionNames(view.container), ["Schedules"]);
  await view.unmount();
});
