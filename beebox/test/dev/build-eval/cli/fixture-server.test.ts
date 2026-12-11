// The fixture site: files and a query-aware handler, a request log, and the
// mutations a step applies (replace or remove a file, an error status, down,
// back up).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { startFixtureServer } from "../../../../src/dev/build-eval/cli/fixture-server.js";
import { jsonFile } from "../../../../src/dev/build-eval/scenario.js";

async function get(url: string): Promise<string> {
  try {
    const res = await fetch(url);
    return `${res.status} ${(await res.text()).trim()}`;
  } catch (_e) {
    return "no answer";
  }
}

void test("serves, mutates and logs", async (t) => {
  const server = await startFixtureServer(
    {
      files: { "/a.json": jsonFile({ n: 1 }) },
      handle: (request) => (request.path === "/q" ? { status: 200, body: `street=${request.query.get("street") ?? ""}`, contentType: "text/plain" } : null),
    },
    { port: 0 },
  );
  t.teardown(() => server.close());
  const { base } = server;
  const answers: string[] = [];
  answers.push(await get(`${base}/a.json`), await get(`${base}/q?street=Alder%20Street`), await get(`${base}/missing`));
  server.apply({ kind: "set-file", path: "/a.json", file: jsonFile({ n: 2 }) });
  answers.push(await get(`${base}/a.json`));
  server.apply({ kind: "status", status: 500 });
  answers.push(await get(`${base}/a.json`));
  server.apply({ kind: "down" });
  answers.push(await get(`${base}/a.json`));
  server.apply({ kind: "up" });
  server.apply({ kind: "remove-file", path: "/a.json" });
  answers.push(await get(`${base}/a.json`));

  t.check(answers, [
    '200 {\n "n": 1\n}',
    "200 street=Alder Street",
    "404 not found",
    '200 {\n "n": 2\n}',
    '500 {"error":"status 500"}',
    "no answer",
    "404 not found",
  ]);
  t.check(server.requests.map((r) => `${r.url} ${String(r.outcome)}`), [
    "/a.json 200",
    "/q?street=Alder%20Street 200",
    "/missing 404",
    "/a.json 200",
    "/a.json 500",
    "/a.json dropped",
    "/a.json 404",
  ]);
});
