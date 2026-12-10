/**
 * The built-in `feed` recipe: one RSS or Atom URL, mapped to `feed-item`
 * records. A source that follows a blog is a card and no code:
 * `recipe: feed`, `params: { url }`. A feed is a window onto recent items, so
 * it returns `recent`: an item that scrolls off is not gone. See
 * plan:web-data-sources (Track D).
 */

import { z } from "zod";
import { errorMessage } from "../../../shared/error-guards.js";
import { err, ok, type Result } from "../../../shared/result.js";
import type { SourceDefinition } from "../define/core.js";
import type { ReadRecord } from "../result.js";

export interface FeedItem {
  /** The item's guid or id, else its link. */
  id: string;
  title: string;
  link?: string;
  /** ISO 8601 when the feed's date parses; else the feed's own text. */
  published?: string;
  summary?: string;
  enclosure?: string;
}

const SUMMARY_MAX = 2000;

const children = (el: Element, name: string): Element[] => [...el.children].filter((child) => child.localName === name);
const text = (el: Element, name: string): string | undefined => {
  const value = children(el, name)[0]?.textContent.trim();
  return value === undefined || value === "" ? undefined : value;
};

function isoDate(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? value : new Date(parsed).toISOString();
}

/** Drop a field whose value is undefined, so a record has no empty keys. */
function compact(item: { [K in keyof FeedItem]: FeedItem[K] | undefined }): FeedItem | null {
  const { id, title } = item;
  if (id === undefined) return null;
  const out: FeedItem = { id, title: title ?? "(untitled)" };
  if (item.link !== undefined) out.link = item.link;
  if (item.published !== undefined) out.published = item.published;
  if (item.summary !== undefined) out.summary = item.summary;
  if (item.enclosure !== undefined) out.enclosure = item.enclosure;
  return out;
}

function rssItem(item: Element, plain: (html: string | undefined) => string | undefined): FeedItem | null {
  const link = text(item, "link");
  return compact({
    id: text(item, "guid") ?? link,
    title: plain(text(item, "title")),
    link,
    published: isoDate(text(item, "pubDate") ?? text(item, "date")),
    summary: plain(text(item, "description") ?? text(item, "encoded")),
    enclosure: children(item, "enclosure")[0]?.getAttribute("url") ?? undefined,
  });
}

function atomEntry(entry: Element, plain: (html: string | undefined) => string | undefined): FeedItem | null {
  const links = children(entry, "link");
  const rel = (wanted: string | null): string | undefined => links.find((link) => link.getAttribute("rel") === wanted)?.getAttribute("href") ?? undefined;
  const link = rel("alternate") ?? rel(null);
  return compact({
    id: text(entry, "id") ?? link,
    title: plain(text(entry, "title")),
    link,
    published: isoDate(text(entry, "published") ?? text(entry, "updated")),
    summary: plain(text(entry, "summary") ?? text(entry, "content")),
    enclosure: rel("enclosure"),
  });
}

/**
 * Parse RSS 2.0, RSS 1.0 or Atom text into items, in the feed's order.
 * The error is a one-line reason: the text is not XML, or is XML that is not
 * a feed (an HTML page served at the feed's URL).
 */
export async function parseFeed(xml: string): Promise<Result<{ items: FeedItem[]; skipped: number }, string>> {
  const { JSDOM } = await import("jsdom");
  let root: Element;
  try {
    root = new JSDOM(xml, { contentType: "text/xml" }).window.document.documentElement;
  } catch (e) {
    return err(`not XML: ${errorMessage(e).split("\n")[0] ?? ""}`);
  }
  /** Feed text fields may hold HTML; a record holds plain text. */
  const plain = (html: string | undefined): string | undefined => {
    if (html === undefined) return undefined;
    const value = (html.includes("<") ? JSDOM.fragment(html).textContent : html).replaceAll(/\s+/g, " ").trim();
    return value === "" ? undefined : value.slice(0, SUMMARY_MAX);
  };
  let parsed: Array<FeedItem | null>;
  if (root.localName === "feed") parsed = children(root, "entry").map((entry) => atomEntry(entry, plain));
  else if (root.localName === "rss") parsed = children(root, "channel").flatMap((channel) => children(channel, "item")).map((item) => rssItem(item, plain));
  else if (root.localName === "RDF") parsed = children(root, "item").map((item) => rssItem(item, plain));
  else return err(`not a feed: the document's root is <${root.localName}>, not <rss> or <feed>`);
  const items = parsed.filter((item) => item !== null);
  return ok({ items, skipped: parsed.length - items.length });
}

function toRecord({ id, published, ...data }: FeedItem): ReadRecord {
  return { id, data: { ...data, ...(published === undefined ? {} : { published }) }, ...(published === undefined ? {} : { at: published }) };
}

const FeedParams = z.strictObject({ url: z.url() });

export const feedRecipe: SourceDefinition<z.infer<typeof FeedParams>> & { name: string } = {
  name: "feed",
  schema: "feed-item",
  returns: "recent",
  params: FeedParams,
  async run(ctx) {
    const fetched = await ctx.fetch(ctx.params.url, { conditional: true, headers: { accept: "application/atom+xml, application/rss+xml, application/xml;q=0.9, */*;q=0.5" } });
    if (!fetched.ok) return ctx.fail(fetched.failure);
    if (fetched.unchanged) return ctx.unchanged();
    const parsed = await parseFeed(fetched.text);
    if (!parsed.ok) return ctx.fail({ kind: "changed", detail: parsed.error });
    if (parsed.value.skipped > 0) ctx.warn("no-identity", `${parsed.value.skipped} item(s) have neither an id nor a link and were skipped`);
    const seen = new Set<string>();
    const records: ReadRecord[] = [];
    for (const item of parsed.value.items) {
      // A feed that repeats an id keeps its first (newest) item.
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      records.push(toRecord(item));
    }
    return ctx.ok(records);
  },
};
