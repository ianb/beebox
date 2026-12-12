/**
 * bbx source render <url>: read one page after its scripts ran, the way
 * `ctx.render` will in a recipe, and save the HTML to a file to study.
 * It uses the box's page reader, not the box browser: no logins, and the
 * person's tab is not touched. See plan:web-data-sources (Track F).
 */

import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { boxRenderer, RenderUnavailableError, type Renderer } from "../../../core/sources/define/render.js";

export interface SourceRenderOptions {
  url: string;
  waitFor?: string | undefined;
  /** The page reader; the box's own unless a test replaces it. */
  renderer?: Renderer;
}

function fileName(url: URL): string {
  const hash = createHash("sha256").update(url.href).digest("hex").slice(0, 8);
  return `${url.host.replace(/[^\w.-]/g, "_")}-${hash}.html`;
}

export async function runSourceRender(boxRoot: string, { url, waitFor, renderer }: SourceRenderOptions): Promise<number> {
  const read = renderer ?? boxRenderer;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch (_e) {
    console.error(`bbx source render: "${url}" is not a URL`);
    return 2;
  }
  let page: Awaited<ReturnType<Renderer>>;
  try {
    page = await read(parsed.href, waitFor === undefined ? {} : { waitFor });
  } catch (e) {
    if (!(e instanceof RenderUnavailableError)) throw e;
    console.error(e.message);
    return 1;
  }
  if (!page.ok) {
    const what = { "wait-for": "The page loaded, and", reader: "The page reader's own browser failed, before it reached the site:", open: "The page did not load:", read: "The page loaded and could not be returned:" }[page.step];
    console.error(`${what} ${page.detail}`);
    return 1;
  }
  const dir = path.join(boxRoot, "_tmp", "sources");
  await fs.mkdir(dir, { recursive: true });
  const rel = path.join("_tmp", "sources", fileName(parsed));
  await fs.writeFile(path.join(boxRoot, rel), page.html);
  console.log(`status: ${page.status === 0 ? "not reported" : String(page.status)}`);
  console.log(`url: ${page.url}`);
  console.log(`html: ${rel} (${String(Buffer.byteLength(page.html))} bytes, page scripts removed; JSON and JSON-LD data blocks kept)`);
  console.log('In a recipe: declare uses: ["browser"] and call ctx.render(url, { waitFor: "<selector of one record>" }).');
  return 0;
}
