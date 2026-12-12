// # `ctx.render`: a script-built page, as a recipe sees it
//
// plan:web-data-sources, Track F. A recipe handles a rendered page exactly as
// it handles a fetched one: the same outcome shape and the same failure
// kinds. A recipe that calls it declares `uses: ["browser"]`.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { z } from "zod";
import { runDefinition } from "../../../../src/core/sources/define/core.js";
import type { Transport } from "../../../../src/core/sources/define/fetch.js";
import { fixtureRenderer, makeRender, type Renderer } from "../../../../src/core/sources/define/render.js";

const HTML = '<!DOCTYPE html><html><body><article class="class"><h2>Intro to Welding</h2></article></body></html>';

function outcome(o: Awaited<ReturnType<ReturnType<typeof makeRender>>>): unknown {
  return o.ok ? { ok: true, status: o.status, url: o.url, text: o.text, unchanged: o.unchanged } : o;
}

void test("A page the reader read is a fetch outcome with the HTML as its text", async (t) => {
  const asked: unknown[] = [];
  const renderer: Renderer = (url, opts) => {
    asked.push({ url, ...opts });
    return Promise.resolve({ ok: true, url: "https://shop.example/classes/", status: 200, html: HTML });
  };
  t.check(outcome(await makeRender(renderer)("https://shop.example/classes", { waitFor: ".class" })), {
    ok: true, status: 200, url: "https://shop.example/classes/", text: HTML, unchanged: false,
  });
  t.check(asked, [{ url: "https://shop.example/classes", waitFor: ".class" }]);
});

void test("Reader failures and HTTP statuses become the run failure kinds", async (t) => {
  const render = (answer: Awaited<ReturnType<Renderer>>, accept?: number[]) =>
    makeRender(() => Promise.resolve(answer))("https://shop.example/classes", accept === undefined ? {} : { accept }).then(outcome);
  t.check(await render({ ok: false, step: "wait-for", detail: '".class" did not appear within 20 s' }), {
    ok: false, failure: { kind: "changed", detail: 'shop.example: ".class" did not appear within 20 s' },
  });
  t.check(await render({ ok: false, step: "open", detail: "net::ERR_NAME_NOT_RESOLVED" }), {
    ok: false, failure: { kind: "unreachable", detail: "shop.example: net::ERR_NAME_NOT_RESOLVED" },
  });
  // The reader's own browser failed. It is not recorded as the site being unreachable.
  // No failure kind names a site for it: the trick fails, and the next scheduled run tries again.
  await t.checkThrows(
    () => render({ ok: false, step: "reader", detail: "Chrome exited early" }),
    "RenderUnavailableError: ctx.render could not use the box's page reader: the reader's browser failed before it reached the site: Chrome exited early",
  );
  t.check(await render({ ok: true, url: "https://shop.example/classes", status: 404, html: HTML }), {
    ok: false, failure: { kind: "gone", detail: "HTTP 404 from shop.example" },
  });
  t.check(await render({ ok: true, url: "https://shop.example/classes", status: 403, html: HTML }), {
    ok: false, failure: { kind: "blocked", detail: "HTTP 403 from shop.example" },
  });
  t.check(await render({ ok: true, url: "https://shop.example/classes", status: 404, html: HTML }, [404]), {
    ok: true, status: 404, url: "https://shop.example/classes", text: HTML, unchanged: false,
  });
  // The browser reported no status: the page is taken as read.
  t.check(await render({ ok: true, url: "https://shop.example/classes", status: 0, html: HTML }), {
    ok: true, status: 200, url: "https://shop.example/classes", text: HTML, unchanged: false,
  });
});

const request = { boxRoot: "/nowhere", source: "Classes", recipe: "classes", params: {}, known: {}, http: {}, now: "2026-03-01T08:00:00.000Z", filesDir: "/nowhere/files" };
const noNetwork: Transport = () => Promise.reject(new Error("no network in this test"));

void test("A recipe that declares the browser reads a rendered page", async (t) => {
  const run = await runDefinition(
    {
      uses: ["browser"],
      params: z.object({}),
      async run(ctx) {
        const res = await ctx.render("https://shop.example/classes", { waitFor: ".class" });
        if (!res.ok) return ctx.fail(res.failure);
        return ctx.ok([{ id: "welding", data: { found: res.text.includes("Intro to Welding") } }]);
      },
    },
    { request, transport: noNetwork, renderer: () => Promise.resolve({ ok: true, url: "https://shop.example/classes", status: 200, html: HTML }) },
  );
  t.check(run, {
    defaults: { uses: ["browser"] },
    result: { kind: "ok", records: [{ id: "welding", data: { found: true } }], coverage: "complete", warnings: [] },
    http: {},
  });
});

void test("A recipe that calls render without declaring the browser is told what to add", async (t) => {
  const run = (): Promise<unknown> => runDefinition(
    { params: z.object({}), run: async (ctx) => ctx.ok([{ id: "x", data: (await ctx.render("https://shop.example/classes")).ok }]) },
    { request, transport: noNetwork, renderer: () => Promise.reject(new Error("not reached")) },
  );
  await t.checkThrows(run, 'RenderNotDeclaredError: ctx.render needs uses: ["browser"] in the defineSource call, beside params and run');
});

// Under `bbx source test` the recorded response for the URL is the page after its scripts ran.
void test("A fixture case answers a render from its recorded responses", async (t) => {
  const transport: Transport = (url) =>
    url === "https://shop.example/classes" ? Promise.resolve(new Response(HTML, { status: 200 })) : Promise.reject(new Error(`no recorded response for ${url}`));
  const renderer = fixtureRenderer(transport);
  t.check(await renderer("https://shop.example/classes", {}), { ok: true, url: "https://shop.example/classes", status: 200, html: HTML });
  t.check(await renderer("https://shop.example/other", {}), { ok: false, step: "open", detail: "no recorded response for https://shop.example/other" });
});
