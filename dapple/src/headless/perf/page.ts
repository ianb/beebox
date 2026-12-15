// The perf page for one figure: type-checked as `cli page` checks it, bundled
// with its identifiers kept (so attributions name functions), the probe's
// config set before anything else in the bundle runs, and served from a local
// HTTP server on a port the system picks, so a run needs no dev router.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { bundleEntry, htmlPage } from "../../browser/bundle.js";
import { checkSketchTypes, formatSketchTypeError } from "../sketch-types.js";
import { CliError } from "../errors.js";

const BROWSER = resolve(import.meta.dirname, "../../browser");

const CSS = `
html, body { margin: 0; background: #fff; }

`;

/** The page's HTML: `sketch` mounted by perf-page.ts with these options. */
export async function perfPageHtml(a: { sketch: string; costWarnings: boolean; panel: boolean; marks: boolean; today: string | undefined; clock?: { instant: string; zone: string } | undefined; renderer: "gpu" | "svg" }): Promise<string> {
  const sketch = resolve(a.sketch);
  const errors = await checkSketchTypes([sketch], { dom: true });
  if (errors.length > 0) throw new CliError({ detail: `the figure does not type-check:\n${errors.map((e) => formatSketchTypeError(e, process.cwd())).join("\n")}` });
  const temp = mkdtempSync(join(tmpdir(), "dapple-perf-page-"));
  try {
    const entry = join(temp, "entry.ts");
    const options = JSON.stringify({ costWarnings: a.costWarnings, panel: a.panel, today: a.today, clock: a.clock, renderer: a.renderer });
    writeFileSync(entry, [`import { perfPage } from ${JSON.stringify(join(BROWSER, "perf-page.ts"))};`, `import * as sketch from ${JSON.stringify(sketch)};`, `perfPage(sketch, ${options});`, ""].join("\n"));
    // The probe reads its config as the bundle starts (perf-probe.ts): it goes first.
    const config = `globalThis.__dapplePerf = ${JSON.stringify({ marks: a.marks })};\n`;
    const css = `${CSS}\n${readFileSync(join(BROWSER, "figure.css"), "utf8")}`;
    return htmlPage({ title: "dapple perf", css, js: config + (await bundleEntry(entry, { names: true })) });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

/** Serve `html` at `/` on 127.0.0.1; resolves with its URL and a close. */
export async function serve(html: string): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer((req, res) => {
    if (req.url !== "/" && req.url?.startsWith("/?") !== true) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(html);
  });
  await new Promise<void>((listening, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", listening);
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new CliError({ detail: "the perf page server has no port" });
  return { url: `http://127.0.0.1:${String(address.port)}/`, close: () => new Promise((r) => server.close(() => r())) };
}
