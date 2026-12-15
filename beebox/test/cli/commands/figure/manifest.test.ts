// # bbx figure run and dapple.json
//
// plan:dapple-december-migration, Track 3. `--manifest` writes the manifest's
// generated fields from the figure the run loaded and keeps its authored
// fields; every other run warns when they are stale or the file is missing.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { any } from "@ianbicking/tap-check/check";
import { settleManifest } from "../../../../src/cli/commands/figure/manifest.js";
import { prepareFigureJob, runFigureJob, type FigureRunResult } from "../../../../src/cli/commands/figure/run.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";

const CARD = "_content/figs/Dot.figure.card";
const DIR = "_content/figs/Dot.attach";

const ENTRY = (pointer: string): string => `import type { AcceptsDecl, DrawTools, Msg, RootDrawing } from "@ianb/dapple";
export const size = { width: 20, height: 10 };
export const accepts = { time: "always", pointer: [${pointer}] } as const satisfies AcceptsDecl;
export function init(): number { return 0; }
export function update(model: number, _msg: Msg<typeof accepts>): number { return model; }
export function draw(d: DrawTools<typeof accepts>): RootDrawing { return [d.background("#fff")]; }
export default (dapple: { mountFigure: (m: unknown, o: unknown) => () => void }, { mount, figure }: { mount: unknown; figure: { params: unknown } }) =>
  dapple.mountFigure(mount, { initialParams: figure.params });
`;

const FACTS = { inputVersion: 1, accepts: { time: "always", pointer: ["down"] }, size: { width: 20, height: 10 }, images: [], sound: false, summary: false };

async function run(boxRoot: string, manifest: boolean): Promise<FigureRunResult> {
  const { cardRel, job } = await prepareFigureJob({ boxRoot, card: CARD, ticks: 1, params: {}, ...(manifest ? { manifest } : {}) });
  return runFigureJob({ boxRoot, cardRel, job, timeoutMs: 60_000 });
}

void test("--manifest writes the generated fields; a second one writes nothing; a changed accepts makes an ordinary run warn", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await box.write(CARD, "---\ntype: figure\ntitle: Dot\nruntime: dapple\nentry: attach/figure.ts\n---\nA dot.\n");
  await box.write(`${DIR}/figure.ts`, ENTRY('"down"'));
  const file = path.join(box.root, DIR, "dapple.json");

  t.check((await run(box.root, false)).warnings, [`no dapple.json: run bbx figure run ${CARD} --manifest`]);
  const wrote = await run(box.root, true);
  t.check({ ok: wrote.ok, warnings: wrote.warnings, notes: wrote.notes }, { ok: true, warnings: [], notes: ["memory guard off: no cgroup limit", "wrote dapple.json: its generated fields come from this run"] });
  t.check(JSON.parse(await fs.readFile(file, "utf8")), FACTS);

  const before = (await fs.stat(file)).mtimeMs;
  const again = await run(box.root, true);
  t.check(again.notes, ["memory guard off: no cgroup limit"]);
  t.check((await fs.stat(file)).mtimeMs, before);
  t.check((await run(box.root, false)).warnings, []);

  await box.write(`${DIR}/figure.ts`, ENTRY('"down", "up"'));
  const stale = await run(box.root, false);
  t.check({ ok: stale.ok, warnings: stale.warnings }, { ok: true, warnings: [`stale dapple.json: run bbx figure run ${CARD} --manifest`] });
});

void test("Writing keeps the authored fields and drops dapple's digest; comparing ignores the digest", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const entry = path.join(box.root, DIR, "figure.ts");
  const file = path.join(box.root, DIR, "dapple.json");
  const authored = { title: "Dot", description: "A white field.", presentation: { panel: false } };
  await box.write(`${DIR}/dapple.json`, JSON.stringify({ ...authored, ...FACTS, size: { width: 1, height: 1 }, digest: "0".repeat(64) }));
  t.check(await settleManifest({ entry, cardRel: CARD, facts: FACTS, write: false }), { warning: `stale dapple.json: run bbx figure run ${CARD} --manifest` });
  t.check(await settleManifest({ entry, cardRel: CARD, facts: FACTS, write: true }), { note: "updated dapple.json: its generated fields come from this run" });
  t.check(JSON.parse(await fs.readFile(file, "utf8")), { ...authored, ...FACTS });
  await box.write(`${DIR}/dapple.json`, JSON.stringify({ ...authored, ...FACTS, digest: "0".repeat(64) }));
  t.check(await settleManifest({ entry, cardRel: CARD, facts: FACTS, write: false }), {});
  // No temporary file is left beside it.
  t.check((await fs.readdir(path.join(box.root, DIR))).toSorted(), ["dapple.json"]);
});

void test("An invalid dapple.json stops the run with dapple's message", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await box.write(CARD, "---\ntype: figure\ntitle: Dot\nruntime: dapple\nentry: attach/figure.ts\n---\nA dot.\n");
  await box.write(`${DIR}/figure.ts`, ENTRY('"down"'));
  await box.write(`${DIR}/dapple.json`, JSON.stringify({ title: "Dot", palette: "red" }));
  await t.checkThrows(() => prepareFigureJob({ boxRoot: box.root, card: CARD, params: {} }), "FigureManifestError: dapple: dapple.json: unknown field manifest.palette");
  await box.write(`${DIR}/dapple.json`, "{ not json");
  await t.checkThrows(() => prepareFigureJob({ boxRoot: box.root, card: CARD, params: {} }), "FigureManifestError: dapple.json is not JSON: Expected property name or '}' in JSON at position 2 (line 1 column 3)");
  // Facts that would not make a valid manifest are an error too, and nothing is written.
  await box.write(`${DIR}/dapple.json`, JSON.stringify({ title: "Dot" }));
  t.check(await settleManifest({ entry: path.join(box.root, DIR, "figure.ts"), cardRel: CARD, facts: { ...FACTS, size: "big" }, write: true }), { error: any(String).includes("dapple: dapple.json: ") });
  t.check(JSON.parse(await fs.readFile(path.join(box.root, DIR, "dapple.json"), "utf8")), { title: "Dot" });
});
