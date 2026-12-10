// Bundles the browser playground into ONE self-contained HTML file — every
// module inlined, zero runtime imports, no external requests (it is published
// behind a strict CSP). bundle.ts bundles src/browser/app/playground.ts (runtime +
// every example) to an ES module and wraps it in a dark, minimal HTML shell
// with this file's inline CSS. The output is the TRACKED dev/dapple-examples.html,
// served at /<worktree>/dev/dapple-examples.html. Regenerate after
// changing an example with `pnpm run build:playground`.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { exitWithHelp } from "../headless/help.js";
import { bundleEntry, htmlPage } from "./bundle.js";

const HERE = import.meta.dirname;
const ENTRY = resolve(HERE, "app/playground.ts");
// An output file argument overrides the monorepo default (a standalone checkout has no ../dev).
exitWithHelp("usage: pnpm run build:playground [file.html]\n\nBuild the examples playground: every example in src/examples/ on one self-contained page. Inside the Bee Box monorepo the default file is its dev/dapple-examples.html.");
const OUT_FILE = process.argv[2] === undefined ? resolve(HERE, "../../../dev/dapple-examples.html") : resolve(process.argv[2]);

const CSS = `
:root { color-scheme: dark; }
* { box-sizing: border-box; }
body {
  margin: 0;
  background: #0b0e17;
  color: #e2e8f0;
  font: 14px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
}
.playground { max-width: 1100px; margin: 0 auto; padding: 16px; }
.topbar { display: flex; align-items: baseline; gap: 20px; flex-wrap: wrap; margin-bottom: 16px; }
.title { font-size: 18px; font-weight: 600; margin: 0; color: #f8fafc; }
.tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.tab {
  background: #161b2b; color: #cbd5e1; border: 1px solid #26304a;
  border-radius: 6px; padding: 6px 12px; cursor: pointer; font: inherit;
}
.tab:hover { border-color: #3b4a70; }
.tab.active { background: #2563eb; border-color: #2563eb; color: #fff; }
.stage { display: flex; gap: 20px; align-items: flex-start; flex-wrap: wrap; }
.canvas-col { display: flex; flex-direction: column; gap: 10px; }
.canvas-wrap {
  background: #05070d; border: 1px solid #26304a; border-radius: 8px;
  padding: 10px; display: inline-flex;
}
.sketch-canvas { display: block; image-rendering: pixelated; outline: none; cursor: default; }
.toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.frame-readout { font-variant-numeric: tabular-nums; color: #94a3b8; min-width: 84px; }
.ctl-btn {
  background: #1e2740; color: #e2e8f0; border: 1px solid #35406a;
  border-radius: 6px; padding: 5px 12px; cursor: pointer; font: inherit;
}
.ctl-btn:hover { background: #27314f; }
.ctl-btn.wide { width: 100%; margin-bottom: 8px; }
.toolbar-field { display: inline-flex; align-items: center; gap: 6px; color: #94a3b8; }
.seed-input { width: 72px; background: #10141f; color: #e2e8f0; border: 1px solid #35406a; border-radius: 5px; padding: 4px 6px; font: inherit; }
.side { flex: 1 1 300px; min-width: 280px; display: flex; flex-direction: column; gap: 16px; }
.panel { background: #10141f; border: 1px solid #202a44; border-radius: 8px; padding: 12px 14px; }
.panel-title { font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; margin: 0 0 10px; }
.params { display: flex; flex-direction: column; gap: 10px; }
.param-row { display: grid; grid-template-columns: 96px 1fr; align-items: center; gap: 10px; }
.param-name { color: #cbd5e1; font-size: 13px; overflow-wrap: anywhere; }
.range-holder { display: flex; align-items: center; gap: 8px; }
.range-holder input { flex: 1; }
.param-value { min-width: 40px; text-align: right; font-variant-numeric: tabular-nums; color: #93c5fd; }
.trigger-row { display: flex; flex-wrap: wrap; gap: 8px; }
.trigger-btn { background: #3b2a5a; color: #e9d5ff; border: 1px solid #5b3fa0; border-radius: 6px; padding: 5px 12px; cursor: pointer; font: inherit; }
.trigger-btn:hover { background: #4a357099; }
select, input[type="range"] { accent-color: #2563eb; }
.text { width: 100%; box-sizing: border-box; background: #10141f; color: #e2e8f0; border: 1px solid #35406a; border-radius: 5px; padding: 4px 6px; font: inherit; }
textarea.text { min-height: 3.5em; resize: vertical; }
select { background: #10141f; color: #e2e8f0; border: 1px solid #35406a; border-radius: 5px; padding: 4px; font: inherit; }
.choices { display: flex; flex-wrap: wrap; gap: 4px; }
.choice { position: relative; padding: 3px 10px; border: 1px solid #35406a; border-radius: 5px; background: #1e2740; color: #e2e8f0; font-size: 13px; cursor: pointer; user-select: none; }
.choice:hover { background: #27314f; }
.choice:has(input:checked) { background: #3b4a8a; border-color: #6366f1; }
.choice:has(input:focus-visible) { outline: 2px solid #93c5fd; outline-offset: 1px; }
.choice input { position: absolute; opacity: 0; width: 0; height: 0; margin: 0; }
.muted { color: #64748b; font-style: italic; margin: 0; }
.events-area { width: 100%; background: #05070d; color: #cbd5e1; border: 1px solid #26304a; border-radius: 6px; font: 12px/1.4 ui-monospace, monospace; margin-top: 8px; resize: vertical; }
summary { cursor: pointer; color: #93c5fd; }
.about-point { margin: 0 0 8px; color: #cbd5e1; font-size: 13px; line-height: 1.5; }
.about-code { background: #05070d; border: 1px solid #202a44; border-radius: 6px; padding: 8px; margin: 8px 0 0; max-height: 360px; overflow: auto; font: 12px/1.45 ui-monospace, monospace; color: #cbd5e1; white-space: pre; }
.log { background: #05070d; border: 1px solid #202a44; border-radius: 6px; padding: 8px; margin: 0; max-height: 160px; overflow: auto; font: 12px/1.45 ui-monospace, monospace; color: #9fb3c8; white-space: pre-wrap; }
`;

async function main(): Promise<void> {
  // The figure stylesheet carries the key states (ring, chip) the playground's canvas shows.
  const css = `${CSS}\n${readFileSync(resolve(HERE, "figure.css"), "utf8")}`;
  // Each example's source, for the page's "What it shows" panel (app/about-example.ts).
  const examples = resolve(HERE, "../examples");
  const sources = Object.fromEntries(readdirSync(examples).filter((f) => f.endsWith("-tea.ts")).map((f) => [f.replace(/-tea\.ts$/u, ""), readFileSync(join(examples, f), "utf8")]));
  const embedded = `<script type="application/json" id="example-sources">${JSON.stringify(sources).replaceAll("<", "\\u003c")}</script>`;
  const html = htmlPage({ title: "Dapple examples", css, js: await bundleEntry(ENTRY) }).replace("</body>", `${embedded}\n</body>`);
  mkdirSync(dirname(OUT_FILE), { recursive: true });
  writeFileSync(OUT_FILE, html);
  const kib = (Buffer.byteLength(html) / 1024).toFixed(1);
  console.log(`${OUT_FILE} — ${kib} KiB`);
}

await main();
