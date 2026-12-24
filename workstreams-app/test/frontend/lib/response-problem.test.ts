// # What a failure says (src/frontend/lib/response-problem.ts)
//
// The exhibits API refuses with `{ message, detail }` — the detail is the CLI's
// own sentence — or `{ error }`. Both are shown as they are; anything else is
// reported by status rather than as a blank.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { responseProblem } from "../../../src/frontend/lib/response-problem.js";

void test("A refusal is shown in its own words, anything else by status", async (t) => {
  t.check(
    [
      responseProblem({ status: 409, body: { message: "Could not bring the session forward.", detail: "no tab is open" } }),
      responseProblem({ status: 404, body: { error: "No exhibit at demo/nothing in the store." } }),
      responseProblem({ status: 502, body: "<html>bad gateway</html>" }),
      responseProblem({ status: 404, body: null }),
    ],
    [
    "Could not bring the session forward. no tab is open",
    "No exhibit at demo/nothing in the store.",
    "The exhibits server answered HTTP 502.",
    "The exhibits server answered HTTP 404.",
  ],
  );
});
