// A popup's Markdown as DOM (plan:canvas-loop-html-layer, track C): the
// sanitized blocks of scene/html/markdown.ts built with createElement and
// textContent only, never innerHTML. The layer imports this module
// dynamically, the first time a frame holds a popup, so a figure without
// popups never loads the Markdown lexer (in a build that splits chunks).
import { readMarkdown } from "../../scene/html/markdown.js";
import type { Block, Inline, Markdown } from "../../scene/html/markdown.js";

export { readMarkdown };
export type { Markdown };

/** What the builder asks of its popup: a `#msg:` link was followed, and an image's URL. */
export interface MarkdownHost {
  readonly onMsg: (msg: string) => void;
  readonly imageUrl: (name: string) => string | undefined;
}

function el<K extends keyof HTMLElementTagNameMap>(...[tag, children]: [K, (readonly Node[])?]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.append(...(children ?? []));
  return e;
}

const HEADINGS = ["h3", "h3", "h4", "h5", "h6", "h6"] as const;

function inlines(xs: readonly Inline[], host: MarkdownHost): Node[] {
  return xs.map((x): Node => {
    switch (x.t) {
      case "text":
        return document.createTextNode(x.text);
      case "strong":
      case "em":
      case "del":
        return el(x.t === "strong" ? "strong" : x.t === "em" ? "em" : "del", inlines(x.children, host));
      case "code": {
        const c = el("code");
        c.textContent = x.text;
        return c;
      }
      case "br":
        return el("br");
      case "image": {
        const src = host.imageUrl(x.name);
        if (src === undefined) return document.createTextNode(x.alt);
        const img = el("img");
        img.src = src;
        img.alt = x.alt;
        return img;
      }
      case "link": {
        const a = el("a", inlines(x.children, host));
        if (x.kind === "web") {
          a.href = x.href;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          return a;
        }
        const { msg } = x;
        a.href = "#";
        a.className = "cl-msg-link";
        a.addEventListener("click", (e) => {
          e.preventDefault();
          host.onMsg(msg);
        });
        return a;
      }
    }
  });
}

function blocks(bs: readonly Block[], host: MarkdownHost): Node[] {
  return bs.map((b): Node => {
    switch (b.t) {
      case "p":
        return el("p", inlines(b.children, host));
      case "h":
        // A card's headings sit under the page's: h3 for levels 1 and 2, down to h6.
        return el(HEADINGS[b.level - 1] ?? "h6", inlines(b.children, host));
      case "code": {
        const code = el("code");
        code.textContent = b.text;
        return el("pre", [code]);
      }
      case "quote":
        return el("blockquote", blocks(b.children, host));
      case "hr":
        return el("hr");
      case "list": {
        const list = b.ordered ? el("ol") : el("ul");
        if (b.ordered && b.start !== 1 && list instanceof HTMLOListElement) list.start = b.start;
        for (const item of b.items) {
          const li = el("li");
          if (item.checked !== undefined) {
            const box = el("input");
            box.type = "checkbox";
            box.checked = item.checked;
            box.disabled = true;
            li.append(box, " ");
          }
          // A tight item is one paragraph: its words sit in the item itself.
          const only = item.children.length === 1 ? item.children[0] : undefined;
          li.append(...(only?.t === "p" ? inlines(only.children, host) : blocks(item.children, host)));
          list.append(li);
        }
        return list;
      }
      case "table": {
        const row = (cells: readonly (readonly Inline[])[], tag: "th" | "td"): HTMLTableRowElement =>
          el(
            "tr",
            cells.map((c, i) => {
              const cell = el(tag, inlines(c, host));
              const align = b.align[i];
              if (align !== undefined && align !== null) cell.style.textAlign = align;
              return cell;
            }),
          );
        return el("table", [el("thead", [row(b.head, "th")]), el("tbody", b.rows.map((r) => row(r, "td")))]);
      }
    }
  });
}

/** The popup body's content for `md`. */
export function markdownNodes(md: Markdown, host: MarkdownHost): Node[] {
  return blocks(md.blocks, host);
}
