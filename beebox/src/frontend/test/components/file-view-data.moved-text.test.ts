// An open text file whose file the box moved: the view learns the new path, so
// its tab can follow, as an open card's does. Before, the tab kept its old
// path under "Not up to date. Failed to load: 404 Not Found" (journey
// K-dentist, 2026-12-23, row 3).
// First, and bare: React DOM must load after the happy-dom window exists.
import { mount } from "../helpers/dom-harness.js";
import { createElement as h, type ReactNode } from "react";
import * as reactQuery from "@tanstack/react-query";
import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { eventually } from "@ianbicking/tap-check/check";
import type * as FileViewData from "../../src/components/file-view-data.js";
import * as transient from "../../src/lib/trpc/transient.js";

const OLD = "_content/inbox/Visit.attach/body.txt";
const NEW = "_content/people/Visit.attach/body.txt";

async function setup(t: Test, { status, recoverMoved }: { status: number; recoverMoved: boolean }) {
  const asked: string[] = [];
  const noop = { invalidate: () => Promise.resolve() };
  const { useFileData } = await t.mockImport<typeof FileViewData>("../../src/components/file-view-data.ts", {
    // The same instance the provider below comes from: its context is per module.
    "@tanstack/react-query": reactQuery,
    "../../src/hooks/useLiveRefresh.ts": { useLiveRefresh: () => ({ connected: true }) },
    "../../src/lib/trpc/transient.ts": { ...transient, fetchFromBox: () => Promise.resolve(new Response("", { status, statusText: "Failed" })) },
    "../../src/lib/trpc/client.ts": { trpcClient: {}, trpc: {
      card: { get: { useQuery: () => ({ data: undefined, error: null, isLoading: false, isLoadingError: false, isRefetchError: false }) } },
      files: { movedTo: { useQuery: (input: { path: string }, { enabled }: { enabled: boolean }) => {
        if (enabled) asked.push(input.path);
        return { data: enabled ? { path: NEW } : undefined, isSuccess: enabled, isFetching: false };
      } } },
      useUtils: () => ({ card: { get: noop }, files: { movedTo: noop } }),
    } },
  });
  let latest: FileViewData.LoadResult | null = null;
  function Host(): ReactNode {
    latest = useFileData(OLD, { recoverMoved });
    return null;
  }
  const client = new reactQuery.QueryClient();
  const view = await mount(h(reactQuery.QueryClientProvider, { client }, h(Host)));
  t.teardown(async () => { await view.unmount(); client.clear(); });
  const read = (): FileViewData.LoadResult | null => latest;
  await eventually(async () => { await view.act(() => {}); return read()?.error != null; }, { label: "the load fails" });
  return { recovery: read()?.recovery, asked: asked.length > 0 };
}

void test("a 404 on a text file in a view that can follow gives the new path", async (t) => {
  t.check(await setup(t, { status: 404, recoverMoved: true }), { recovery: { kind: "moved", path: NEW }, asked: true });
});

void test("other failures, and views that cannot follow, do not ask", async (t) => {
  t.check(await setup(t, { status: 403, recoverMoved: true }), { recovery: null, asked: false });
  t.check(await setup(t, { status: 404, recoverMoved: false }), { recovery: null, asked: false });
});
