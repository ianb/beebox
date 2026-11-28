// # Per-tab export: only a Markdown body counts
//
// The per-tab export endpoint is undocumented and answers a rate limit with
// a 429 HTML page (measured 2026-11-26, plan:gdoc-tabs). Only a 2xx response
// whose content type is Markdown is ever taken as a tab's content.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { isMarkdownExport } from "../../../src/services/google-drive/doc-tab-export.js";

void test("Only a 2xx Markdown response is an export", async (t) => {
  t.check([
    isMarkdownExport({ status: 200, contentType: "text/x-markdown; charset=utf-8" }),
    isMarkdownExport({ status: 200, contentType: "text/markdown" }),
    isMarkdownExport({ status: 429, contentType: "text/html; charset=utf-8" }),
    isMarkdownExport({ status: 200, contentType: "text/html; charset=utf-8" }),
    isMarkdownExport({ status: 200, contentType: null }),
  ], [true, true, false, false, false]);
});
