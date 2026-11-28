// A popup's Markdown (plan:canvas-loop-html-layer, track C), read once with
// the pinned `marked` lexer (its renderer and any `innerHTML` are never used)
// into a small sanitized tree that every reader shares: the browser's DOM
// builder, the headless transcript and the replay check. Allowed: paragraphs,
// headings, emphasis, strong, strikethrough, code, lists (task boxes shown,
// not editable), quotes, tables, rules, line breaks, links and images.
// Anything else, raw HTML included, is kept as its text. A link is either an
// `http:`/`https:` address or a `#msg:` link to the sketch; any other is its
// text. An image must name one of the sketch's declared images; any other is
// its alt text. Each such change is a `problem`, which a headless run warns.
import { Lexer } from "marked";

export type Inline =
  | { readonly t: "text"; readonly text: string }
  | { readonly t: "strong" | "em" | "del"; readonly children: readonly Inline[] }
  | { readonly t: "code"; readonly text: string }
  | { readonly t: "br" }
  | { readonly t: "link"; readonly kind: "web"; readonly href: string; readonly children: readonly Inline[] }
  | { readonly t: "link"; readonly kind: "msg"; readonly msg: string; readonly children: readonly Inline[] }
  | { readonly t: "image"; readonly name: string; readonly alt: string };

export type Align = "left" | "center" | "right" | null;

export type Block =
  | { readonly t: "p"; readonly children: readonly Inline[] }
  | { readonly t: "h"; readonly level: number; readonly children: readonly Inline[] }
  | { readonly t: "code"; readonly text: string }
  | { readonly t: "quote"; readonly children: readonly Block[] }
  | { readonly t: "list"; readonly ordered: boolean; readonly start: number; readonly items: readonly { readonly checked: boolean | undefined; readonly children: readonly Block[] }[] }
  | { readonly t: "table"; readonly align: readonly Align[]; readonly head: readonly (readonly Inline[])[]; readonly rows: readonly (readonly (readonly Inline[])[])[] }
  | { readonly t: "hr" };

/** A popup's Markdown, read: its blocks, and what was changed to keep it safe. */
export interface Markdown {
  readonly blocks: readonly Block[];
  readonly problems: readonly string[];
}

/** The prefix of a link to the sketch. */
export const MSG_PREFIX = "#msg:";

/** `text` as a Markdown code span, so a warning that quotes popup source reads as that source in a transcript, never as markup. */
export function code(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/gu)].map((m) => m[0].length));
  const ticks = "`".repeat(longest + 1);
  return `${ticks} ${text.replaceAll("\n", " ")} ${ticks}`;
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null;
const str = (r: Rec, k: string): string => (typeof r[k] === "string" ? r[k] : "");
const list = (r: Rec, k: string): readonly unknown[] => {
  const v = r[k];
  return Array.isArray(v) ? v : [];
};

class Reader {
  readonly problems: string[] = [];
  readonly #images: ReadonlySet<string>;

  constructor(images: ReadonlySet<string>) {
    this.#images = images;
  }

  #problem(text: string): void {
    if (!this.problems.includes(text)) this.problems.push(text);
  }

  inline(tokens: readonly unknown[]): Inline[] {
    return tokens.flatMap((t): Inline[] => (isRec(t) ? this.#inlineOne(t) : []));
  }

  #text(text: string): Inline[] {
    if (text.includes(MSG_PREFIX)) this.#problem(`${code(MSG_PREFIX)} in text that is not a link: write ${code(`[words](${MSG_PREFIX}name)`)} with no space after the colon`);
    return text === "" ? [] : [{ t: "text", text }];
  }

  #inlineOne(t: Rec): Inline[] {
    const kids = (): Inline[] => this.inline(list(t, "tokens"));
    switch (t["type"]) {
      case "text":
        return Array.isArray(t["tokens"]) ? kids() : this.#text(str(t, "text"));
      case "escape":
        return [{ t: "text", text: str(t, "text") }];
      case "strong":
      case "em":
      case "del":
        return [{ t: t["type"], children: kids() }];
      case "codespan":
        return [{ t: "code", text: str(t, "text") }];
      case "br":
        return [{ t: "br" }];
      case "link":
        return this.#link(str(t, "href"), { children: kids(), raw: str(t, "raw") });
      case "image": {
        const name = str(t, "href");
        const alt = str(t, "text");
        if (this.#images.has(name)) return [{ t: "image", name, alt }];
        this.#problem(`image ${code(name)} is not one of the sketch's declared images; shown as its alt text`);
        return alt === "" ? [] : [{ t: "text", text: alt }];
      }
      case "html":
        this.#problem(`raw HTML is shown as text: ${code(str(t, "raw").slice(0, 40))}`);
        return [{ t: "text", text: str(t, "raw") }];
      default:
        return this.#text(str(t, "raw"));
    }
  }

  #link(href: string, a: { children: Inline[]; raw: string }): Inline[] {
    if (href.startsWith(MSG_PREFIX)) {
      const msg = href.slice(MSG_PREFIX.length);
      if (msg.trim() !== msg || msg === "") this.#problem(`${MSG_PREFIX} link ${code(href)} has spaces around its name or no name`);
      return [{ t: "link", kind: "msg", msg, children: a.children }];
    }
    // Parsed with no base, so only an absolute address passes, and by its exact scheme (a case-folding pattern lets `httpſ:` through).
    const web = URL.canParse(href) ? new URL(href) : undefined;
    if (web !== undefined && (web.protocol === "http:" || web.protocol === "https:")) return [{ t: "link", kind: "web", href: web.href, children: a.children }];
    this.#problem(`link ${code(href)} is not http(s) or ${MSG_PREFIX}; shown as text`);
    return a.children.length > 0 ? a.children : [{ t: "text", text: a.raw }];
  }

  blocks(tokens: readonly unknown[]): Block[] {
    return tokens.flatMap((t): Block[] => (isRec(t) ? this.#block(t) : []));
  }

  #block(t: Rec): Block[] {
    switch (t["type"]) {
      case "space":
      case "def":
        return [];
      case "paragraph":
      case "text":
        return [{ t: "p", children: Array.isArray(t["tokens"]) ? this.inline(list(t, "tokens")) : this.#text(str(t, "text")) }];
      case "heading": {
        const depth = typeof t["depth"] === "number" ? t["depth"] : 1;
        return [{ t: "h", level: Math.min(6, Math.max(1, depth)), children: this.inline(list(t, "tokens")) }];
      }
      case "code":
        return [{ t: "code", text: str(t, "text") }];
      case "blockquote":
        return [{ t: "quote", children: this.blocks(list(t, "tokens")) }];
      case "hr":
        return [{ t: "hr" }];
      case "list":
        return [this.#list(t)];
      case "table":
        return [this.#table(t)];
      case "html":
        this.#problem(`raw HTML is shown as text: ${code(str(t, "raw").slice(0, 40))}`);
        return [{ t: "p", children: [{ t: "text", text: str(t, "raw") }] }];
      default:
        return [{ t: "p", children: this.#text(str(t, "raw")) }];
    }
  }

  #list(t: Rec): Block {
    const start = typeof t["start"] === "number" ? t["start"] : 1;
    const items = list(t, "items").flatMap((item) => {
      if (!isRec(item)) return [];
      const checked = item["task"] === true ? item["checked"] === true : undefined;
      // A task item's checkbox is its own token; the box is drawn from `checked`.
      const body = list(item, "tokens").filter((k) => !(isRec(k) && k["type"] === "checkbox"));
      return [{ checked, children: this.blocks(body) }];
    });
    return { t: "list", ordered: t["ordered"] === true, start, items };
  }

  #table(t: Rec): Block {
    const cell = (c: unknown): Inline[] => (isRec(c) ? this.inline(list(c, "tokens")) : []);
    const align = list(t, "align").map((a): Align => (a === "left" || a === "center" || a === "right" ? a : null));
    const rows = list(t, "rows").map((r) => (Array.isArray(r) ? r.map(cell) : []));
    return { t: "table", align, head: list(t, "header").map(cell), rows };
  }
}

/** `source` read into safe blocks; `images` are the names the sketch declared. */
export function readMarkdown(source: string, images: ReadonlySet<string>): Markdown {
  const reader = new Reader(images);
  const blocks = reader.blocks(new Lexer({ gfm: true }).lex(source));
  return { blocks, problems: reader.problems };
}

/** Sources read at most once each (a popup's Markdown usually stays the same across frames). */
export function markdownReader(images: ReadonlySet<string>): (source: string) => Markdown {
  const cache = new Map<string, Markdown>();
  return (source) => {
    let md = cache.get(source);
    if (md === undefined) {
      md = readMarkdown(source, images);
      // A sketch that builds new Markdown every frame must not grow this without end.
      if (cache.size > 256) cache.clear();
      cache.set(source, md);
    }
    return md;
  };
}

/** Each link in `blocks`, in reading order, with its words. */
export function linksOf(blocks: readonly Block[]): ({ text: string } & ({ kind: "web"; href: string } | { kind: "msg"; msg: string }))[] {
  const out: ({ text: string } & ({ kind: "web"; href: string } | { kind: "msg"; msg: string }))[] = [];
  const inl = (xs: readonly Inline[]): void => {
    for (const x of xs) {
      if (x.t === "link") out.push(x.kind === "web" ? { kind: "web", href: x.href, text: plainInline(x.children) } : { kind: "msg", msg: x.msg, text: plainInline(x.children) });
      else if (x.t === "strong" || x.t === "em" || x.t === "del") inl(x.children);
    }
  };
  walkInlines(blocks, inl);
  return out;
}

function walkInlines(blocks: readonly Block[], visit: (xs: readonly Inline[]) => void): void {
  for (const b of blocks) {
    switch (b.t) {
      case "p":
      case "h":
        visit(b.children);
        break;
      case "quote":
        walkInlines(b.children, visit);
        break;
      case "list":
        for (const item of b.items) walkInlines(item.children, visit);
        break;
      case "table":
        for (const row of [b.head, ...b.rows]) for (const c of row) visit(c);
        break;
      case "code":
      case "hr":
        break;
    }
  }
}

/** The words of an inline run, without marks. */
export function plainInline(xs: readonly Inline[]): string {
  return xs
    .map((x) => {
      switch (x.t) {
        case "text":
        case "code":
          return x.text;
        case "br":
          return " ";
        case "image":
          return `[image ${x.name}]`;
        case "strong":
        case "em":
        case "del":
        case "link":
          return plainInline(x.children);
      }
    })
    .join("");
}

/** The blocks as plain lines of text, one per paragraph, heading, list item, table row or code line. */
export function plainLines(blocks: readonly Block[]): string[] {
  return blocks.flatMap((b): string[] => {
    switch (b.t) {
      case "p":
        return [plainInline(b.children)];
      case "h":
        return [`${"#".repeat(b.level)} ${plainInline(b.children)}`];
      case "code":
        return b.text.split("\n");
      case "quote":
        return plainLines(b.children).map((l) => `> ${l}`);
      case "list":
        return b.items.flatMap((item, i) => {
          const mark = item.checked === undefined ? (b.ordered ? `${b.start + i}.` : "-") : item.checked ? "- [x]" : "- [ ]";
          return plainLines(item.children).map((l, j) => (j === 0 ? `${mark} ${l}` : `  ${l}`));
        });
      case "table":
        return [b.head, ...b.rows].map((row) => `| ${row.map(plainInline).join(" | ")} |`);
      case "hr":
        return ["---"];
    }
  });
}
