// # The built-in feed recipe
//
// `recipe: feed` (`src/core/sources/recipes/feed.ts`) reads one RSS or Atom
// URL into `feed-item` records. Identity is the item's guid or id, else its
// link. A page that is not a feed is the site changing, not an empty feed.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import * as fs from "node:fs/promises";
import type { Transport } from "../../../../src/core/sources/define/fetch.js";
import { loadRecordSchema } from "../../../../src/core/sources/record-schemas.js";
import type { RecipeRequest } from "../../../../src/core/sources/recipe.js";
import { builtinRecipe } from "../../../../src/core/sources/recipes.js";
import { parseFeed } from "../../../../src/core/sources/recipes/feed.js";
import { RunResultSchema } from "../../../../src/core/sources/result.js";

const fixture = (name: string) => fs.readFile(new URL(`../../../fixtures/sources/feed/${name}`, import.meta.url), "utf8");
const URL_ = "https://garden.example/feed.xml";

const request = (http: RecipeRequest["http"]): RecipeRequest => ({ boxRoot: "/nowhere", source: "Garden", recipe: "feed", params: { url: URL_ }, known: {}, http, now: "2026-03-01T08:00:00.000Z", filesDir: "/nowhere/files" });

/** Run the feed recipe against one canned response. */
async function run(response: () => Response, http?: RecipeRequest["http"]) {
  const sent: Array<Record<string, string>> = [];
  const transport: Transport = (_url, init) => {
    sent.push(init.headers);
    return Promise.resolve(response());
  };
  const feed = builtinRecipe("feed");
  if (feed === undefined) throw new Error("no feed recipe");
  const out = await feed.run({ request: request(http ?? {}), transport });
  return { ...out, result: RunResultSchema.parse(out.result), sent };
}

void test("RSS 2.0: guid or link is the id, HTML becomes text, an item with no identity is skipped", async (t) => {
  t.check(await parseFeed(await fixture("rss.xml")), {
    ok: true,
    value: {
      skipped: 1,
      items: [
        {
          id: "post-41",
          title: "Saving tomato seed",
          link: "https://garden.example/posts/tomato-seed",
          published: "2026-03-03T09:30:00.000Z",
          summary: "Ferment the pulp for three days, then rinse.",
          enclosure: "https://garden.example/audio/41.mp3",
        },
        { id: "https://garden.example/posts/frost", title: "Frost dates & row covers", link: "https://garden.example/posts/frost", published: "2026-03-01T08:00:00.000Z" },
      ],
    },
  });
});

void test("Atom: id, the alternate link, published before updated", async (t) => {
  t.check(await parseFeed(await fixture("atom.xml")), {
    ok: true,
    value: {
      skipped: 0,
      items: [
        {
          id: "urn:thornfield:item:9001",
          title: "The Orchard Keeper's Almanac",
          link: "https://library.example/items/9001",
          published: "2026-03-02T12:00:00.000Z",
          summary: "A month-by-month guide.",
          enclosure: "https://library.example/covers/9001.jpg",
        },
        { id: "urn:thornfield:item:9002", title: "Bridges of the Lowlands", link: "https://library.example/items/9002", published: "2026-03-01T10:00:00.000Z" },
      ],
    },
  });
});

void test("an empty feed is zero items; HTML and broken XML are not feeds", async (t) => {
  t.check(await parseFeed(await fixture("empty.xml")), { ok: true, value: { items: [], skipped: 0 } });
  t.check(await parseFeed(await fixture("page.html")), { ok: false, error: "not a feed: the document's root is <html>, not <rss> or <feed>" });
  t.check(await parseFeed("<p>An unclosed tag<br></p>"), { ok: false, error: any(String).startsWith("not XML: ") });
});

void test("the recipe returns records that match the feed-item schema, and remembers the validators", async (t) => {
  const rss = await fixture("rss.xml");
  const out = await run(() => new Response(rss, { headers: { etag: '"v1"' } }));
  t.check(out.defaults, { schema: "feed-item", returns: "recent" });
  t.check(out.http, { [URL_]: { etag: '"v1"', lastModified: undefined } });
  if (out.result.kind !== "ok") throw new Error("expected ok");
  t.check(out.result.records.map((r) => [r.id, "at" in r ? r.at : null]), [
    ["post-41", "2026-03-03T09:30:00.000Z"],
    ["https://garden.example/posts/frost", "2026-03-01T08:00:00.000Z"],
  ]);
  t.check(out.result.warnings, [{ code: "no-identity", message: "1 item(s) have neither an id nor a link and were skipped" }]);
  const schema = await loadRecordSchema("/nowhere", "feed-item");
  t.check(out.result.records.flatMap((r) => ("data" in r ? schema.validate(r.data) : [])), []);
});

void test("a 304 is unchanged; a 410 is gone; an HTML page is changed; a 503 is unreachable", async (t) => {
  const conditional = await run(() => new Response(null, { status: 304 }), { [URL_]: { etag: '"v1"' } });
  t.check(conditional.sent[0]?.["if-none-match"], '"v1"');
  t.check(conditional.result, { kind: "ok", records: [], coverage: "complete", warnings: [], unchanged: true });
  t.check((await run(() => new Response("", { status: 410 }))).result, { kind: "gone", detail: "HTTP 410 from garden.example" });
  const page = await fixture("page.html");
  t.check((await run(() => new Response(page))).result, { kind: "changed", detail: "not a feed: the document's root is <html>, not <rss> or <feed>" });
  t.check((await run(() => new Response("", { status: 503 }))).result, { kind: "unreachable", detail: "HTTP 503 from garden.example" });
});
