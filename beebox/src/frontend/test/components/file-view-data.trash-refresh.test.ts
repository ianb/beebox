// The box does not watch its trash folder, so a file open from there gets no
// change event of its own. Moved back out, it kept its "In the trash" mark
// (issue 2026-10-08-open-card-silently-follows-into-trash): the only event is
// at the place it went.
// First, and bare: React DOM must load after the happy-dom window exists.
import { mount } from "../helpers/dom-harness.js";
import { createElement as h, type ReactNode } from "react";
import * as reactQuery from "@tanstack/react-query";
import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import type * as FileViewData from "../../src/components/file-view-data.js";
import type { UseLiveRefreshOptions } from "../../src/hooks/useLiveRefresh.js";

/** Whether a file open at `path` re-reads when some other file changes. */
async function rereadsOnOtherChange(t: Test, path: string): Promise<boolean | undefined> {
  let live: UseLiveRefreshOptions | undefined;
  const noop = { invalidate: () => Promise.resolve() };
  const { useFileData } = await t.mockImport<typeof FileViewData>("../../src/components/file-view-data.ts", {
    "@tanstack/react-query": reactQuery,
    "../../src/hooks/useLiveRefresh.ts": { useLiveRefresh: (opts: UseLiveRefreshOptions) => { live = opts; return { connected: true }; } },
    "../../src/lib/trpc/client.ts": { trpcClient: {}, trpc: {
      card: { get: { useQuery: () => ({ data: undefined, error: null, isLoading: true, isLoadingError: false, isRefetchError: false }) } },
      files: { movedTo: { useQuery: () => ({ data: undefined, isSuccess: false, isFetching: false }) } },
      useUtils: () => ({ card: { get: noop }, files: { movedTo: noop } }),
    } },
  });
  function Host(): ReactNode {
    useFileData(path);
    return null;
  }
  const client = new reactQuery.QueryClient();
  const view = await mount(h(reactQuery.QueryClientProvider, { client }, h(Host)));
  t.teardown(async () => { await view.unmount(); client.clear(); });
  return live?.when({ event: "file-change", data: { event: "rename", path: "_content/lending/Ledger.doc.card", timestamp: "2026-12-26T00:00:00Z" } });
}

void test("a file open from the trash re-reads on any change; another file only on its own", async (t) => {
  t.check(await rereadsOnOtherChange(t, "_bookkeeping/trash/Ledger.doc.card"), true);
  t.check(await rereadsOnOtherChange(t, "_content/lending/Notes.doc.card"), false);
});
