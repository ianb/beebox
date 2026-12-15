// `cli raster <file.svg>…`: draw SVG files in headless Chrome, each as a PNG
// beside it (`tick-0030.svg` → `tick-0030.svg.png`) at the SVG's own width
// and height times `ratio` (a run's `--ratio`), transparent where nothing is
// drawn, so `cli diff` can compare a run's GPU frame with its `--svg` frame. Chrome draws in software (`--disable-gpu`), so the GPU stays free for
// the one heavy GPU process a machine runs at a time (AGENTS.md).
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { CliError } from "../headless/errors.js";
import { launchChrome } from "../headless/perf/chrome.js";
import type { Browser } from "../headless/perf/chrome.js";
import type { Page } from "../headless/perf/cdp.js";

/** How long one Chrome step (loading a large SVG included) may take before it counts as stuck. */
const STEP_MS = 30_000;

/** `p`'s value, or a CliError saying `message` after `ms`. */
async function within<T>(...[p, ms, message]: [p: Promise<T>, ms: number, message: string]): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new CliError({ detail: message })), ms)))]);
  } finally {
    clearTimeout(timer);
  }
}

/** The root's `width` and `height` attributes, in pixels. */
function sizeOf(file: string): { width: number; height: number } {
  const head = readFileSync(file, "utf8").slice(0, 2000);
  const root = /<svg\b[^>]*>/.exec(head)?.[0] ?? "";
  const width = Number(/\swidth="([\d.]+)"/.exec(root)?.[1]);
  const height = Number(/\sheight="([\d.]+)"/.exec(root)?.[1]);
  if (!(width > 0 && height > 0)) throw new CliError({ detail: `${file}: its <svg> needs numeric width and height attributes` });
  return { width: Math.ceil(width), height: Math.ceil(height) };
}

/**
 * The page script that draws the open SVG document into a canvas `ratio` times its size and returns it as a PNG data
 * URL. Drawn as an image, not captured from the screen: Chrome's headless frames now and then stop coming, and a
 * screenshot (or requestAnimationFrame) then never answers; drawing an image needs no frame.
 */
const drawScript = (...[width, height, ratio]: [width: number, height: number, ratio: number]): string => `(async () => {
  const text = new XMLSerializer().serializeToString(document.documentElement);
  const url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
  c.width = ${Math.round(width * ratio)};
  c.height = ${Math.round(height * ratio)};
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(url);
  return c.toDataURL("image/png");
})()`;

/** One file drawn in `page`: the PNG beside it. Every step has a time limit, so a lost DevTools reply is an error, not a hang. */
async function drawOne(...[page, file, ratio]: [page: Page, file: string, ratio: number]): Promise<{ file: string; ms: number }> {
  const { width, height } = sizeOf(file);
  const step = <T>(label: string, p: Promise<T>): Promise<T> => within(p, STEP_MS, `${file}: Chrome did not answer ${label} within ${STEP_MS / 1000} s`);
  const t0 = performance.now();
  // Heard before navigating, so a fast load is not missed (a script run mid-navigation can lose its document).
  let off = (): void => {};
  const loaded = new Promise<void>((resolve) => {
    off = page.cdp.on({ method: "Page.loadEventFired", session: page.session }, () => resolve());
  });
  try {
    await step("the navigation", page.send("Page.navigate", { url: pathToFileURL(file).href }));
    await step("the load", loaded);
  } finally {
    off();
  }
  const url = await step("the drawing", page.evaluate(drawScript(width, height, ratio)));
  const data = typeof url === "string" ? /^data:image\/png;base64,(.*)$/.exec(url)?.[1] : undefined;
  if (data === undefined) throw new CliError({ detail: `${file}: Chrome gave no PNG` });
  const png = `${file}.png`;
  writeFileSync(png, Buffer.from(data, "base64"));
  return { file: png, ms: performance.now() - t0 };
}

/** A headless Chrome drawing in software, its page's events on. (A canvas is transparent where nothing is drawn, as a GPU frame is.) */
async function openBrowser(): Promise<Browser> {
  const browser = await launchChrome({ headed: false, args: ["--disable-gpu"] });
  try {
    await within(browser.page.send("Page.enable"), STEP_MS, "Chrome did not answer Page.enable");
    return browser;
  } catch (error) {
    await browser.close();
    throw error;
  }
}

/**
 * Draw each file; returns the PNGs written, with how long each took to load and draw. Chrome now and then stops
 * answering DevTools: a file whose step runs out of time is tried once more in a new Chrome.
 */
export async function rasterSvgs(...[files, ratio]: [files: readonly string[], ratio: number]): Promise<{ file: string; ms: number }[]> {
  const out: { file: string; ms: number }[] = [];
  let browser: Browser | undefined;
  try {
    for (const file of files) {
      for (let attempt = 0; ; attempt++) {
        browser ??= await openBrowser();
        try {
          out.push(await drawOne(browser.page, file, ratio));
          break;
        } catch (error) {
          await browser.close();
          browser = undefined;
          if (attempt > 0 || !(error instanceof CliError)) throw error;
        }
      }
    }
  } finally {
    await browser?.close();
  }
  return out;
}
