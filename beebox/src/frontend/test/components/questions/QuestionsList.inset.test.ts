// The Questions list sits inset from the card edge, on the card title's
// padding, so its text does not run to the edge or under the Properties tab.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createTRPCClient } from "@trpc/client";
import { observable } from "@trpc/server/observable";
import type { AppRouter } from "@backend/trpc/routers.js";
import { trpc } from "../../../src/lib/trpc/client.js";
import { QuestionsList } from "../../../src/components/questions/QuestionsList.js";

globalThis.React = React;

void test("The loading state is inset like the card title", async (t) => {
  const root = createRootRoute({ staticData: { title: null }, component: () => React.createElement(QuestionsList) });
  const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ["/"] }) });
  await router.load();
  const queryClient = new QueryClient();
  const client = createTRPCClient<AppRouter>({ links: [() => () => observable(() => () => {})] });
  const html = renderToString(React.createElement(trpc.Provider, {
    client, queryClient,
    children: React.createElement(QueryClientProvider, { client: queryClient, children: React.createElement(RouterProvider, { router }) }),
  }));
  t.check(/^<div class="([^"]*)"/.exec(html)?.[1] ?? null, "px-[var(--bbx-content-padding,1rem)] py-3");
});
