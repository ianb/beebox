// # Figure stills cache: fingerprints, set paths, the module export, staged publishing
//
// plan:canvas-loop-tiles, Track 3. A set of still images lives at
// `_tmp/figure-stills/<fingerprint>/`, the fingerprint a hash of the bytes the
// compile read and canvas-loop's build identity. A set is published whole by
// one rename and never replaced.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import { existsSync, promises as fs } from "node:fs";
import * as path from "node:path";
import { STILL_BUILD } from "@ianbicking/canvas-loop";
import { ensureStillsCache, publishStills, readPublishedStills, stillPaths, stillsExportFor, stillsExportSource, stillsFingerprint, stillsSetPath } from "../../src/core/figure-stills-cache.js";
import { readFigureStillPaths } from "../../src/shared/figure-stills.js";
import { makeTmpBox } from "../helpers/test-helpers.js";

const SOURCES = [
  { id: "_content/figs/Map.attach/map-tea.ts", sha256: "a".repeat(64) },
  { id: "_content/figs/Map.attach/ground.png", sha256: "b".repeat(64) },
  { id: "canvas-loop:src/exports/random.ts", sha256: "c".repeat(64) },
];

void test("The fingerprint is the same for the same sources in any order, and changes with a hash, an id or the build identity", async (t) => {
  const fp = stillsFingerprint(SOURCES);
  t.check(fp, any(String).matches(/^[0-9a-f]{64}$/u));
  t.check(stillsFingerprint(SOURCES.toReversed()), fp);
  t.check(stillsFingerprint(SOURCES, STILL_BUILD), fp);
  const [first, ...rest] = SOURCES;
  if (first === undefined) throw new Error("no sources");
  const differ = [
    stillsFingerprint([{ ...first, sha256: "d".repeat(64) }, ...rest]),
    stillsFingerprint([{ ...first, id: "_content/figs/Other.attach/map-tea.ts" }, ...rest]),
    stillsFingerprint(SOURCES, STILL_BUILD + 1),
    stillsFingerprint(rest),
  ];
  t.check(differ.map((d) => d === fp), [false, false, false, false]);
});

void test("A set path takes only a 64-digit lower-case hex fingerprint", async (t) => {
  t.check(stillsSetPath("f".repeat(64)), `_tmp/figure-stills/${"f".repeat(64)}`);
  for (const bad of ["../x", "F".repeat(64), "f".repeat(63), `${"f".repeat(64)}/..`, ""]) {
    t.checkThrows(() => stillsSetPath(bad), "StillsCacheError: figure stills: not a fingerprint: «*»");
  }
});

void test("The module export lists the built stills by box path, under the string name bbx:stills", async (t) => {
  const fp = "e".repeat(64);
  const paths = stillPaths(fp, { format: 1, stills: { ground: { built: true, width: 4, height: 4, scale: 2, file: "ground.webp" }, veil: { built: false, why: "transparent" } } });
  t.check(paths, { ground: `_tmp/figure-stills/${fp}/ground.webp` });
  const tail = stillsExportSource("export const x = 1;", { fingerprint: fp, paths });
  const mod: Record<string, unknown> = await import(`data:text/javascript,${encodeURIComponent(`export const x = 1;${tail}`)}`);
  t.check(readFigureStillPaths(mod["bbx:stills"]), paths);
  // A compiled module that already uses the local name gets nothing, never a module that fails to parse.
  t.check(stillsExportSource(`const __bbxStills_${fp.slice(0, 12)} = 1;`, { fingerprint: fp, paths }), "");
});

void test("The route appends nothing without a published set, and the export once one is published", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const fp = stillsFingerprint(SOURCES);
  t.check(await stillsExportFor({ boxRoot: box.root, output: "", sources: SOURCES }), "");
  t.check(await readPublishedStills(box.root, fp), null);
  await box.write(`${stillsSetPath(fp)}/manifest.json`, JSON.stringify({ format: 1, stills: { ground: { built: true, width: 4, height: 4, scale: 2, file: "ground.webp" } } }));
  t.check(await stillsExportFor({ boxRoot: box.root, output: "", sources: SOURCES }), any(String).includes(`{"ground":"_tmp/figure-stills/${fp}/ground.webp"}`).includes('as "bbx:stills"'));
  // A manifest that does not hold is logged and the figure draws live.
  await box.write(`${stillsSetPath(fp)}/manifest.json`, "{");
  const warned: string[] = [];
  const warn = console.warn;
  console.warn = (line: string) => warned.push(line);
  t.teardown(() => (console.warn = warn));
  t.check(await stillsExportFor({ boxRoot: box.root, output: "", sources: SOURCES }), "");
  t.check(warned, [any(String).includes("manifest.json is not JSON").includes("draws its stills live")]);
});

void test("Publishing renames a whole staging directory into place; a second build of the same fingerprint is discarded", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const cache = await ensureStillsCache(box.root);
  const fp = "1".repeat(64);
  const stage = async (marker: string): Promise<string> => {
    const dir = path.join(cache, `staging-${marker}`);
    await fs.mkdir(dir);
    await fs.writeFile(path.join(dir, "manifest.json"), marker);
    return dir;
  };
  const a = await stage("a");
  const b = await stage("b");
  t.check(await publishStills({ boxRoot: box.root, fingerprint: fp, staging: a }), { published: true });
  t.check(await publishStills({ boxRoot: box.root, fingerprint: fp, staging: b }), { published: false });
  t.check(await fs.readFile(path.join(box.root, stillsSetPath(fp), "manifest.json"), "utf8"), "a");
  t.check(await fs.readdir(cache), [fp]);
  // Racing renames: exactly one wins, the published set is one of the two whole, and no staging is left.
  const fp2 = "2".repeat(64);
  const outcomes = await Promise.all([publishStills({ boxRoot: box.root, fingerprint: fp2, staging: await stage("c") }), publishStills({ boxRoot: box.root, fingerprint: fp2, staging: await stage("d") })]);
  t.check(outcomes.map((o) => o.published).toSorted(), [false, true]);
  t.check(await fs.readFile(path.join(box.root, stillsSetPath(fp2), "manifest.json"), "utf8"), any(String).matches(/^[cd]$/u));
  t.check((await fs.readdir(cache)).toSorted(), [fp, fp2]);
});

void test("The cache refuses a figure-stills directory that is a symlink", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const outside = await makeTmpBox();
  t.teardown(() => outside.cleanup());
  await fs.mkdir(path.join(box.root, "_tmp"), { recursive: true });
  await fs.symlink(outside.root, path.join(box.root, "_tmp", "figure-stills"));
  await t.checkThrows(() => ensureStillsCache(box.root), "StillsCacheError: figure stills: _tmp/figure-stills leads outside this box or is a symlink; remove it and build again");
  t.check(existsSync(path.join(outside.root, "1".repeat(64))), false);
});
