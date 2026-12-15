// `cli checkpoints <dir> [--out page.html]`: one self-contained page that steps
// through saved checkpoints: each run's image, note, time, which source files
// changed (lines added/removed), and the source as it stood.
import { readIndex } from "../animation/index.js";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Canvas, loadImage } from "@napi-rs/canvas";
import type { CheckpointMeta } from "./save.js";
import { IMAGE_FILE_PATTERN } from "../../core/helper-modules.js";

interface Step {
  readonly seq: number;
  readonly at: string;
  readonly note: string;
  readonly errors: readonly string[];
  readonly image: string | undefined;
  readonly changes: readonly { file: string; added: number; removed: number }[];
  readonly sources: Record<string, string>;
}

/** Lines added and removed between two texts (longest common subsequence of lines). */
export function lineChanges(before: string, after: string): { added: number; removed: number } {
  const a = before.split("\n");
  const b = after.split("\n");
  let prev = new Uint32Array(b.length + 1);
  for (const lineA of a) {
    const row = new Uint32Array(b.length + 1);
    for (const [j, lineB] of b.entries()) row[j + 1] = lineA === lineB ? (prev[j] ?? 0) + 1 : Math.max(prev[j + 1] ?? 0, row[j] ?? 0);
    prev = row;
  }
  const common = prev[b.length] ?? 0;
  return { added: b.length - common, removed: a.length - common };
}

// eslint-disable-next-line security/detect-non-literal-regexp -- built from helper-modules.ts's fixed list, not from input
const IMAGE_FILE = new RegExp(IMAGE_FILE_PATTERN);

function readSources(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!existsSync(dir)) return out;
  // Image files are kept so the checkpoint runs again; the page shows text sources only.
  for (const name of readdirSync(dir).toSorted().filter((n) => !IMAGE_FILE.test(n))) out[name] = readFileSync(join(dir, name), "utf8");
  return out;
}

/** The image to show for a run: its last full snapshot (not a zoom), as an inline JPEG (a PNG per step makes the page huge). */
async function mainSnapshot(snapshotsDir: string): Promise<string | undefined> {
  if (!existsSync(snapshotsDir)) return undefined;
  const snapshots = readdirSync(snapshotsDir)
    .filter((n) => /^(?:tick-\d+|input-\d+(?:-[\da-z-]+)?)\.png$/.test(n))
    .toSorted();
  const last = readIndex(snapshotsDir)?.captures.at(-1)?.file ?? snapshots.at(-1);
  if (last === undefined) return undefined;
  const image = await loadImage(join(snapshotsDir, last));
  const canvas = new Canvas(image.width, image.height);
  canvas.getContext("2d").drawImage(image, 0, 0);
  return `data:image/jpeg;base64,${(await canvas.encode("jpeg", 88)).toString("base64")}`;
}

async function loadSteps(dir: string): Promise<Step[]> {
  const steps: Step[] = [];
  let previous: Record<string, string> = {};
  for (const name of readdirSync(dir).filter((n) => /^\d{4}$/.test(n)).toSorted()) {
    const at = join(dir, name);
    const meta: CheckpointMeta = JSON.parse(readFileSync(join(at, "meta.json"), "utf8"));
    const sources = readSources(join(at, "sources"));
    const files = [...new Set([...Object.keys(previous), ...Object.keys(sources)])].toSorted();
    const changes = files
      .map((file) => ({ file, ...lineChanges(previous[file] ?? "", sources[file] ?? "") }))
      .filter((c) => c.added + c.removed > 0);
    steps.push({ seq: meta.seq, at: meta.at, note: meta.note ?? "", errors: meta.errors, image: await mainSnapshot(join(at, "snapshots")), changes, sources });
    previous = sources;
  }
  return steps;
}

const PAGE_SCRIPT = `
const steps = JSON.parse(document.getElementById("data").textContent);
const range = document.getElementById("step");
const esc = (t) => t.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
function show(i) {
  const s = steps[i];
  document.getElementById("img").src = s.image ?? "";
  document.getElementById("head").textContent = "Checkpoint " + s.seq + " of " + steps.length + " — " + new Date(s.at).toLocaleString();
  document.getElementById("note").textContent = s.note || "(no note)";
  document.getElementById("errors").textContent = s.errors.join("\\n");
  document.getElementById("changes").innerHTML = s.changes.map((c) => "<li>" + esc(c.file) + " <span class=add>+" + c.added + "</span> <span class=del>−" + c.removed + "</span></li>").join("") || "<li>no source change</li>";
  document.getElementById("sources").innerHTML = Object.entries(s.sources).map(([f, t]) => "<details><summary>" + esc(f) + "</summary><pre>" + esc(t) + "</pre></details>").join("");
}
range.max = String(steps.length - 1);
range.addEventListener("input", () => show(Number(range.value)));
document.addEventListener("keydown", (e) => {
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") { range.value = String(Number(range.value) + (e.key === "ArrowRight" ? 1 : -1)); show(Number(range.value)); }
});
// Play steps through the renders on a timer (looping), like a flipbook.
const play = document.getElementById("play");
let timer;
function stop() { clearInterval(timer); timer = undefined; play.textContent = "Play"; }
play.addEventListener("click", () => {
  if (timer !== undefined) { stop(); return; }
  play.textContent = "Pause";
  if (Number(range.value) >= steps.length - 1) { range.value = "0"; show(0); }
  timer = setInterval(() => {
    const next = (Number(range.value) + 1) % steps.length;
    range.value = String(next);
    show(next);
  }, Number(document.getElementById("speed").value));
});
range.addEventListener("pointerdown", stop);
range.value = String(steps.length - 1);
show(steps.length - 1);
`;

/** The checkpoint page for `dir`, as one HTML string (images inlined). */
export async function checkpointPage(dir: string, title: string): Promise<string> {
  const data = JSON.stringify(await loadSteps(dir)).replaceAll("</", "<\\/");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title.replaceAll("<", "&lt;")}</title>
<style>
body { margin: 0; background: #f7f5ef; color: #1e293b; font: 15px/1.5 ui-sans-serif, system-ui, sans-serif; padding-bottom: 48px; }
main { max-width: 1100px; margin: 0 auto; padding: 20px 16px; }
.controls { display: flex; gap: 12px; align-items: center; }
.controls button { font: inherit; padding: 4px 14px; border-radius: 6px; border: 1px solid #c7d2fe; background: #eef2ff; cursor: pointer; }
#step { flex: 1; }
img { max-width: 100%; max-height: 72vh; border-radius: 6px; display: block; margin: 10px 0; }
#note { font-size: 17px; }
#errors { color: #b91c1c; white-space: pre-wrap; }
.add { color: #047857; } .del { color: #b91c1c; }
pre { background: #1b1f2a; color: #e2e8f0; padding: 12px; border-radius: 6px; overflow-x: auto; font: 12px/1.45 ui-monospace, monospace; max-height: 560px; }
</style></head>
<body><main>
<h1>${title.replaceAll("<", "&lt;")}</h1>
<p>Each checkpoint is one render the agent stopped to look at. Press Play, or drag the slider (← → also step).</p>
<div class="controls"><button id="play">Play</button>
<label>speed <select id="speed"><option value="2000">slow</option><option value="1100" selected>medium</option><option value="500">fast</option></select></label>
<input type="range" id="step" min="0" step="1" /></div>
<img id="img" alt="the rendered image at this checkpoint" />
<h2 id="head"></h2><p id="note"></p><p id="errors"></p>
<h3>Changed since the previous checkpoint</h3><ul id="changes"></ul>
<h3>Source at this checkpoint</h3><div id="sources"></div>
</main>
<script type="application/json" id="data">${data}</script>
<script>${PAGE_SCRIPT}</script>
</body></html>
`;
}
