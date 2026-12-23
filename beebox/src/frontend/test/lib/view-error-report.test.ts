// # Which page errors are reported as a view's, and how often
//
// A window error is a view's only when its stack has a frame in that view's
// module. React's development build raises a render error twice; it counts once.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { createViewErrorReporter, viewInStack, type ViewErrorInput } from "../../src/lib/view-error-report.js";

const MODULE = "https://box.example.com/b/api/views/recipe/module.js?v=17";

function errorWithStack(message: string, stack: string): Error {
  const error = new TypeError(message);
  error.stack = stack;
  return error;
}

void test("the innermost view frame names the view", (t) => {
  t.check(viewInStack(`TypeError: x\n    at onClick (${MODULE}:4:20)`), { slug: "recipe", version: "17" });
  t.check(viewInStack("onClick@https://box.example.com/assets/index.js:1:2"), null);
  t.end();
});

void test("reports are attributed, sent once per error, and capped", (t) => {
  const sent: ViewErrorInput[] = [];
  const reporter = createViewErrorReporter((report) => sent.push(report));

  const stack = `TypeError: no\n    at Recipe (${MODULE}:4:20)`;
  const error = errorWithStack("no", stack);
  reporter.reportFromWindow(error, "uncaught");
  reporter.report(error, { slug: "recipe", version: "17", kind: "render", componentStack: "\n    at Recipe" });
  // The app's own errors and rejections without a stack are not a view's.
  reporter.reportFromWindow(errorWithStack("app", "at x (https://box.example.com/assets/index.js:1:2)"), "uncaught");
  reporter.reportFromWindow("plain string", "rejection");
  t.check(sent, [{ slug: "recipe", version: "17", kind: "uncaught", message: "TypeError: no", stack: `${stack}\n` }]);

  for (let i = 0; i < 50; i += 1) reporter.reportFromWindow(errorWithStack(String(i), stack), "uncaught");
  t.check(sent.map((report) => report.message), ["TypeError: no", ...Array.from({ length: 19 }, (_, i) => `TypeError: ${String(i)}`)]);
  // A new load of the view starts again.
  reporter.report("thrown string", { slug: "recipe", version: "18", kind: "render", componentStack: "" });
  t.check(sent.at(-1), { slug: "recipe", version: "18", kind: "render", message: "thrown string", stack: "\n" });
  t.end();
});
