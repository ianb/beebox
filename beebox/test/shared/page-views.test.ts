// # Which view draws a card, and which others it offers
//
// The page and `bbx view states` share this rule. A trial view is offered and is
// never the default, even when it is the only view of its type.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { pageViewsFor } from "../../src/shared/page-views.js";

void test("the first view by file name that is not a trial is the default", (t) => {
  const compact = { slug: "a-compact", rendersCardTypes: ["board"], trial: true };
  const board = { slug: "board", rendersCardTypes: ["board", "list"], trial: false };
  const wide = { slug: "wide", rendersCardTypes: ["board"], trial: false };
  t.check(pageViewsFor([wide, compact, board], "board"), { preferred: board, others: [compact, wide] });
  t.check(pageViewsFor([wide, compact, board], "list"), { preferred: board, others: [] });
  t.check(pageViewsFor([compact], "board"), { preferred: null, others: [compact] });
  t.check(pageViewsFor([compact], "doc"), { preferred: null, others: [] });
  t.end();
});
