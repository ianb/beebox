// # Production servers regenerate docs before each chat run
//
// `server-production.ts` is the one place that default lives; `app.ts`
// requires every other caller to decide (plan:chat-docs-bootstrap-injection).
// `bbx serve`, `server-main.ts`, and the `beebox/server` export all build
// through it.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { generateDocs } from "../../src/core/docs-gen/generate/core.js";
import { withProductionDefaults } from "../../src/webapp/server-production.js";

void test("An undecided bootstrap becomes the docs generator; other options pass through", async (t) => {
  t.check(withProductionDefaults({ port: 4000 }), { port: 4000, chatBootstrap: generateDocs });
});

void test("An explicit null opts out", async (t) => {
  t.check(withProductionDefaults({ chatBootstrap: null }), { chatBootstrap: null });
});
