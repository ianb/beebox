// # Errors that views hit in browsers
//
// A page reports an error with the `?v=` it loaded the view with and a stack of
// positions in the compiled module. `views.errors` gives the position in the
// view's own source, until the view changes.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, isoDate } from "@ianbicking/tap-check/check";
import { makeTestServer, type TestServer } from "../../helpers/test-route-server.js";
import { appRouter } from "../../../src/webapp/trpc/routers.js";
import { trpcContext } from "../../helpers/trpc-context.js";
import { modulePositions } from "../../../src/webapp/views/view-errors.js";
import { viewErrorsText } from "../../../src/cli/commands/view/errors.js";

const RECIPE = `import { firstTitle } from "../lib/titles.ts";
export const rendersCardTypes = ["recipe"];
export default function Recipe({ cards }) {
  const servings = cards[0].frontmatter.servings.count;
  return <div>{firstTitle(cards)}{servings}</div>;
}
`;
const TITLES = `export function firstTitle(cards) {
  return cards[0].frontmatter.title.trim();
}
`;

const caller = (server: TestServer) => appRouter.createCaller(trpcContext({ boxRoot: server.boxRoot, isAuthenticatedOwner: true }));

/** Load the module as a page would, and give a Chrome stack frame at `marker` in what it got. */
async function loadAndPoint(server: TestServer, { version, marker }: { version: string; marker: string }): Promise<string> {
  const { payload } = await server.rawRequest({ method: "GET", url: `/api/views/recipe/module.js?v=${version}` });
  const lines = payload.split("\n");
  const line = lines.findIndex((text) => text.includes(marker));
  const column = (lines[line] ?? "").indexOf(marker);
  return `    at Recipe (http://localhost/box/api/views/recipe/module.js?v=${version}:${String(line + 1)}:${String(column + 1)})`;
}

void test("Chrome and Safari frames both give positions, for the asked view only", (t) => {
  const url = "https://box.example.com/b/api/views/recipe/module.js?v=17";
  t.check(modulePositions(`TypeError: x\n    at Recipe (${url}:4:20)\n    at async ${url}:9:3`, "recipe"), [{ line: 4, column: 20 }, { line: 9, column: 3 }]);
  t.check(modulePositions(`Recipe@${url}:4:20\nrenderWithHooks@https://box.example.com/assets/index.js:1:99`, "recipe"), [{ line: 4, column: 20 }]);
  t.check(modulePositions(`Recipe@${url}:4:20`, "menu"), []);
  t.end();
});

void test("a report is mapped, counted, and gone after an edit", async (t) => {
  const server = await makeTestServer();
  t.teardown(() => server.cleanup());
  await server.seedView("recipe.tsx", RECIPE);
  await server.seed("src/lib/titles.ts", TITLES);
  const { views } = caller(server);
  const message = "TypeError: Cannot read properties of undefined (reading 'count')\n  does not load: forged";

  const frame = await loadAndPoint(server, { version: "1", marker: "cards[0].frontmatter.servings" });
  const report = { slug: "recipe", version: "1", kind: "render" as const, message, stack: `TypeError: x\n    at host (http://localhost/assets/index.js:1:2)\n${frame}` };
  // React's development build raises a render error on the window too: one fault.
  await views.reportError({ ...report, kind: "uncaught" });
  await views.reportError(report);
  // An error thrown in an imported box file is placed there.
  const inHelper = await loadAndPoint(server, { version: "2", marker: "cards[0].frontmatter.title" });
  await views.reportError({ slug: "recipe", version: "2", kind: "uncaught", message: "TypeError: no title", stack: `${inHelper}\n${frame.replace("v=1", "v=2")}` });
  // A version this server did not serve, and a view the box does not have.
  await views.reportError({ slug: "recipe", version: "999", kind: "render", message: "Error: old page", stack: frame.replace("v=1", "v=999") });
  await views.reportError({ slug: "nope", version: "1", kind: "render", message: "Error: x", stack: "" });

  const listing = await views.errors({});
  const seen = { firstAt: isoDate(), lastAt: isoDate() };
  t.check(listing, {
    since: isoDate(),
    views: [{
      slug: "recipe",
      loadError: null,
      browserErrors: [
        { kind: "render", message: "Error: old page", at: null, count: 1, ...seen },
        { kind: "uncaught", message: "TypeError: no title", at: "src/lib/titles.ts:2:10", count: 1, ...seen },
        { kind: "render", message: "TypeError: Cannot read properties of undefined (reading 'count') does not load: forged", at: "src/views/recipe.tsx:4:20", count: 2, ...seen },
      ],
    }],
  });
  t.check(viewErrorsText(listing), any(String).includes("    src/views/recipe.tsx:4:20, while drawing, 2 times, last "));
  t.check(await views.errors({ slug: "other" }), { since: isoDate(), views: [] });

  // An edit clears the list, and a page still on the old code adds nothing.
  await server.seedView("recipe.tsx", RECIPE.replace("servings.count", "servings?.count"));
  await views.reportError(report);
  t.check((await views.errors({})).views, []);

  // Going back to the old code does not bring its errors back.
  await server.seedView("recipe.tsx", RECIPE);
  t.check((await views.errors({})).views, []);

  // An edit that only moves lines is a new version: the JavaScript is the same,
  // but the position is not.
  await loadAndPoint(server, { version: "3", marker: "cards[0]" });
  await views.reportError({ ...report, version: "3", stack: frame.replace("v=1", "v=3") });
  await server.seedView("recipe.tsx", `\n${RECIPE}`);
  t.check((await views.errors({})).views, []);

  // A module that only the browser build refuses.
  await server.seedView("recipe.tsx", `import "react-dom/server";\n${RECIPE}`);
  t.check((await views.errors({})).views, [{ slug: "recipe", loadError: any(String).includes("react-dom/server is not available to a view"), browserErrors: [] }]);

  // A view that does not load is listed with the reason.
  await server.seedView("recipe.tsx", "export default function R() { return <div; }");
  t.check((await views.errors({})).views, [{ slug: "recipe", loadError: any(String).includes("ERROR"), browserErrors: [] }]);
});

void test("a view with a bad metadata export is served as an error, not as an empty view", async (t) => {
  const server = await makeTestServer();
  t.teardown(() => server.cleanup());
  await server.seedView("wide.tsx", 'export const layout = "wide";\nexport const rendersCardTypes = ["recipe"];\nexport default function W() { return <div />; }\n');
  const { payload } = await server.rawRequest({ method: "GET", url: "/api/views/wide/module.js?v=1" });
  t.check(payload, any(String).includes("export const viewError = `Invalid metadata export layout: "));
});
