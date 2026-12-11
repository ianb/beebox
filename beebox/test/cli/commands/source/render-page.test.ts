// # `bbx source render <url>`: see a script-built page before writing its recipe
//
// plan:web-data-sources, Track F. The agent runs this to learn what
// `ctx.render` will return: the HTML lands in `_tmp/sources/` and the command
// prints where, with the status and the final URL.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { RenderUnavailableError } from "../../../../src/core/sources/define/render.js";
import { runSourceRender } from "../../../../src/cli/commands/source/render-page.js";

async function capture(t: Test, run: (boxRoot: string) => Promise<number>): Promise<{ code: number; out: string[]; err: string[]; boxRoot: string }> {
  const boxRoot = await fs.mkdtemp(path.join(os.tmpdir(), "bbx-render-"));
  t.teardown(() => fs.rm(boxRoot, { recursive: true, force: true }));
  const out: string[] = [];
  const err: string[] = [];
  const log = console.log;
  const error = console.error;
  console.log = (line: string) => void out.push(line);
  console.error = (line: string) => void err.push(line);
  try {
    return { code: await run(boxRoot), out, err, boxRoot };
  } finally {
    console.log = log;
    console.error = error;
  }
}

void test("The rendered page is saved and its place printed", async (t) => {
  const asked: unknown[] = [];
  const result = await capture(t, (boxRoot) => runSourceRender(boxRoot, {
    url: "https://shop.example/classes",
    waitFor: ".class",
    renderer: (url, opts) => {
      asked.push({ url, ...opts });
      return Promise.resolve({ ok: true, url: "https://shop.example/classes/", status: 200, html: "<html>Intro to Welding</html>" });
    },
  }));
  t.check({ code: result.code, out: result.out, err: result.err, asked }, {
    code: 0,
    out: [
      "status: 200",
      "url: https://shop.example/classes/",
      "html: _tmp/sources/shop.example-60d45c9c.html (29 bytes, page scripts removed; JSON and JSON-LD data blocks kept)",
      'In a recipe: declare uses: ["browser"] and call ctx.render(url, { waitFor: "<selector of one record>" }).',
    ],
    err: [],
    asked: [{ url: "https://shop.example/classes", waitFor: ".class" }],
  });
  t.check(await fs.readFile(path.join(result.boxRoot, "_tmp/sources/shop.example-60d45c9c.html"), "utf8"), "<html>Intro to Welding</html>");
});

void test("A page that did not load, a missing selector and no reader each say so", async (t) => {
  const failed = await capture(t, (boxRoot) => runSourceRender(boxRoot, {
    url: "https://shop.example/classes", renderer: () => Promise.resolve({ ok: false, step: "open", detail: "net::ERR_NAME_NOT_RESOLVED" }),
  }));
  t.check({ code: failed.code, err: failed.err }, { code: 1, err: ["The page did not load (open): net::ERR_NAME_NOT_RESOLVED"] });

  const missing = await capture(t, (boxRoot) => runSourceRender(boxRoot, {
    url: "https://shop.example/classes", renderer: () => Promise.resolve({ ok: false, step: "wait-for", detail: '".class" did not appear within 20 s' }),
  }));
  t.check({ code: missing.code, err: missing.err }, { code: 1, err: ['The page loaded, and ".class" did not appear within 20 s'] });

  const none = await capture(t, (boxRoot) => runSourceRender(boxRoot, {
    url: "https://shop.example/classes", renderer: () => Promise.reject(new RenderUnavailableError({ kind: "no-server" })),
  }));
  t.check({ code: none.code, err: none.err }, {
    code: 1, err: ["ctx.render could not use the box's page reader: the box's server is not running (BBX_SERVER_URL and BBX_BOX_NAME are not set)"],
  });

  const junk = await capture(t, (boxRoot) => runSourceRender(boxRoot, { url: "classes page" }));
  t.check({ code: junk.code, err: junk.err }, { code: 2, err: ['bbx source render: "classes page" is not a URL'] });
});
