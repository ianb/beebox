// # `bbx figure diff`: two kept runs compared by snapshot label
//
// plan:figure-run-compare, Phase 2. Snapshots match by exact label from each
// run's run.json; a label on two images in one run, an unlabeled capture and
// the last-image fallback are not matched. "Pixel-identical" means every
// channel is equal; any other pair gets diff views.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { existsSync, promises as fs } from "node:fs";
import * as path from "node:path";
import { Canvas } from "@napi-rs/canvas";
import { DIFF_DIR, figureDiff, labelFiles } from "../../../../src/cli/commands/figure/diff.js";
import { RUN_RECORD, type RunRecord } from "../../../../src/cli/commands/figure/run-record.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";

const run = (captures: RunRecord["captures"], a?: { failed: true }): RunRecord => ({ format: 1, entry: "_content/figs/Dot.attach/figure.ts", framesRun: 60, ok: a?.failed !== true, captures });

void test("labelFiles maps each label to its one image; a label on two images, unlabeled captures and the fallback are left out", async (t) => {
  const record = run([
    { frame: 4, labels: ["start"], file: "frame-0004.png", fallback: false },
    // An unchanged frame reuses the earlier PNG: two labels on one image both match.
    { frame: 6, labels: ["still start"], file: "frame-0004.png", fallback: false },
    // One label on two frames is ambiguous even when the second frame reused the first one's PNG.
    { frame: 7, labels: ["again"], file: "frame-0007.png", fallback: false },
    { frame: 7, labels: ["again"], file: "frame-0007.png", fallback: false },
    { frame: 8, labels: ["twice"], file: "frame-0008.png", fallback: false },
    { frame: 9, labels: ["twice"], file: "frame-0009.png", fallback: false },
    { frame: 10, labels: [], file: "frame-0010.png", fallback: false },
    { frame: 59, labels: [], file: "frame-0059.png", fallback: true },
  ]);
  const { files, ambiguous } = labelFiles(record);
  t.check(Object.fromEntries(files), { start: "frame-0004.png", "still start": "frame-0004.png" });
  t.check(ambiguous, ["again", "twice"]);
});

/** A 4×2 PNG filled with `color`, one pixel optionally set to `dot`. */
async function png(file: string, a: { color: string; dot: string | undefined }): Promise<void> {
  const { color, dot } = a;
  const c = new Canvas(4, 2);
  const ctx = c.getContext("2d");
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 4, 2);
  if (dot !== undefined) {
    ctx.fillStyle = dot;
    ctx.fillRect(1, 1, 1, 1);
  }
  await fs.writeFile(file, await c.encode("png"));
}

async function folder(box: string, a: { rel: string; record: RunRecord; images: Record<string, [string, string?]> }): Promise<void> {
  const { record, images } = a;
  const dir = path.join(box, a.rel);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, RUN_RECORD), JSON.stringify(record));
  await fs.writeFile(path.join(dir, "transcript.md"), "");
  for (const [file, [color, dot]] of Object.entries(images)) await png(path.join(dir, file), { color, dot });
}

// The "before" run's names are an old engine's (frame-0004.png), the "after" run's the current one's (tick-0004.png):
// both records are format 1, so a run made before dapple's tick vocabulary compares with one made after it.
void test("figureDiff: identical pairs, changed pairs with their views, and what was not compared", async (t) => {
  const tmp = await makeTmpBox();
  t.teardown(() => tmp.cleanup());
  const box = tmp.root;
  await folder(box, { rel: "_tmp/cmp/before", record: run([
    { frame: 4, labels: ["legend"], file: "frame-0004.png", fallback: false },
    { frame: 8, labels: ["zoomed"], file: "frame-0008.png", fallback: false },
    { frame: 9, labels: ["faint"], file: "frame-0009.png", fallback: false },
    { frame: 12, labels: ["gone"], file: "frame-0012.png", fallback: false },
  ]), images: { "frame-0004.png": ["#336699"], "frame-0008.png": ["#336699"], "frame-0009.png": ["#336699"], "frame-0012.png": ["#000000"] } });
  await folder(box, { rel: "_tmp/cmp/after", record: run([
    { frame: 4, labels: ["legend"], file: "tick-0004.png", fallback: false },
    { frame: 8, labels: ["zoomed"], file: "tick-0008.png", fallback: false },
    { frame: 9, labels: ["faint"], file: "tick-0009.png", fallback: false },
    { frame: 14, labels: ["new"], file: "tick-0014.png", fallback: false },
  ]), images: { "tick-0004.png": ["#336699"], "tick-0008.png": ["#336699", "#ff0000"], "tick-0009.png": ["#336699", "#33669c"], "tick-0014.png": ["#000000"] } });
  const result = await figureDiff({ boxRoot: box, before: "_tmp/cmp/before", after: "_tmp/cmp/after" });
  t.check(result, {
    pairs: [
      { label: "legend", kind: "identical" },
      { label: "zoomed", kind: "changed", line: "1 px changed (12.5%), changed area x=1 y=1 1×1, mean channel delta 25.50", views: "_tmp/figure-diff/zoomed", aboveThreshold: 1 },
      // A change of 3 in one channel is under the diff's threshold of 8, and still not "identical".
      { label: "faint", kind: "changed", line: "0 px changed (0.0%), no pixel above the threshold, but not pixel-identical, mean channel delta 0.38", views: "_tmp/figure-diff/faint", aboveThreshold: 0 },
    ],
    unmatched: ['"gone": only in _tmp/cmp/before', '"new": only in _tmp/cmp/after'],
  });
  t.check(existsSync(path.join(box, DIFF_DIR, "zoomed", "side-by-side.png")), true);
  t.check(existsSync(path.join(box, DIFF_DIR, "legend")), false);
  // The views were staged and published whole: no staging folder is left in _tmp/.
  t.check((await fs.readdir(path.join(box, "_tmp"))).toSorted(), [".gitkeep", "cmp", "figure-diff"]);
});

void test("figureDiff refuses a failed run, a folder with no run.json, and a folder inside _tmp/figure-diff/", async (t) => {
  const tmp = await makeTmpBox();
  t.teardown(() => tmp.cleanup());
  const box = tmp.root;
  await folder(box, { rel: "_tmp/cmp/ok", record: run([]), images: {} });
  await folder(box, { rel: "_tmp/cmp/failed", record: run([], { failed: true }), images: {} });
  await fs.mkdir(path.join(box, "_tmp/cmp/plain"), { recursive: true });
  await folder(box, { rel: "_tmp/cmp/partial", record: run([{ frame: 4, labels: ["legend"], file: "frame-0004.png", fallback: false }]), images: {} });
  await t.checkThrows(() => figureDiff({ boxRoot: box, before: "_tmp/cmp/failed", after: "_tmp/cmp/ok" }), "FigureRunError: _tmp/cmp/failed: that run failed; compare two runs that finished without errors");
  await t.checkThrows(() => figureDiff({ boxRoot: box, before: "_tmp/cmp/ok", after: "_tmp/cmp/plain" }), "FigureRunError: _tmp/cmp/plain: no run.json: not the output of a finished bbx figure run (or one from before run.json); run it again with --out");
  await t.checkThrows(() => figureDiff({ boxRoot: box, before: "_tmp/figure-diff/x", after: "_tmp/cmp/ok" }), "FigureRunError: _tmp/figure-diff/x: inside _tmp/figure-diff/, which each diff replaces; compare two bbx figure run --out folders");
  // A record whose image is gone is a partial run, refused before anything is replaced.
  await t.checkThrows(() => figureDiff({ boxRoot: box, before: "_tmp/cmp/partial", after: "_tmp/cmp/ok" }), "FigureRunError: _tmp/cmp/partial: incomplete, missing frame-0004.png; run it again with --out");
  await t.checkThrows(() => figureDiff({ boxRoot: box, before: "../elsewhere", after: "_tmp/cmp/ok" }), "FigureRunError: ../elsewhere: not a folder inside the box");
  // Two runs with no label in common: nothing compared, which the command reports as incomplete.
  t.check(await figureDiff({ boxRoot: box, before: "_tmp/cmp/ok", after: "_tmp/cmp/ok" }), { pairs: [], unmatched: [] });
});
