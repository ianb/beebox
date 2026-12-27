// # A citation chip is named by the card, not by its file name
//
// A file name is a slug: "Wren's check-up" is stored as `Wrens_check-up`, and an
// email's subject is cut at 40 characters. A chip that read the file name showed
// "Wrens check up" (issue 2026-09-02-apostrophes-lost-in-slugs-and-titles). It
// asks `files.summarize` for the title and shows the file name until it has one.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createTRPCClient } from "@trpc/client";
import { getQueryKey } from "@trpc/react-query";
import { observable } from "@trpc/server/observable";
import type { AppRouter } from "@backend/trpc/routers.js";
import { SeeAlso } from "../../../src/components/Markdown/SeeAlso.js";
import { SourceInline } from "../../../src/components/Markdown/Source.js";
import { MarkdownRenderContext, type MarkdownRender } from "../../../src/lib/markdown-render.js";
import { trpc } from "../../../src/lib/trpc/client.js";

globalThis.React = React;

const thread = "_content/email/thread-Wrens_checkup-0a1b2c3d.email-thread.card";
const render: MarkdownRender = { onNavigate: () => {}, basePath: "_content/Notes.doc.card", boxSlug: "test", onJumpToQuote: undefined, openImageLink: undefined, cardPath: null, sendsFrom: null };

/** The chips' text, with the summaries the server would answer already in the cache, or with no answer yet. */
function chips(title: string | null): string {
  const queryClient = new QueryClient();
  if (title !== null) queryClient.setQueryData(getQueryKey(trpc.files.summarize, { paths: [thread] }, "query"), [{ path: thread, title }]);
  const client = createTRPCClient<AppRouter>({ links: [() => () => observable(() => () => {})] });
  const body = React.createElement(MarkdownRenderContext.Provider, { value: render },
    React.createElement(SourceInline, { sourceRef: `/${thread}` }), React.createElement(SeeAlso, { sourceRef: `/${thread}` }));
  const html = renderToString(React.createElement(trpc.Provider, {
    client, queryClient, children: React.createElement(QueryClientProvider, { client: queryClient }, body),
  }));
  return html.replaceAll(/<[^>]+>/g, "").replaceAll("&#x27;", "'");
}

void test("a chip shows the card's title once it is known", async (t) => {
  t.check(chips("Wren's check-up"), "[→ Wren's check-up][see also: Wren's check-up]");
  t.check(chips(null), "[→ thread Wrens checkup 0a1b2c3d][see also: thread Wrens checkup 0a1b2c3d]");
});
