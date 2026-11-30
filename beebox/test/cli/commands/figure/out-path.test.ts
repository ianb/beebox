// # `bbx figure run --out`: which folders it accepts
//
// plan:figure-run-compare, Track 2. `--out` names a new box-relative folder
// below `_tmp/` with no reserved area name in it.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, not } from "@ianbicking/tap-check/check";
import { existsSync, promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { outPathProblem, publishOut, reserveOut } from "../../../../src/cli/commands/figure/out-path.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";

void test("outPathProblem accepts a new folder below _tmp/ and names what is wrong with any other path", async (t) => {
  t.check(outPathProblem("_tmp/cmp/legend-before"), null);
  t.check(outPathProblem("_tmp/x/"), null);
  t.check(outPathProblem("./_tmp/a/../b"), null);
  t.check(outPathProblem("/abs/_tmp/x"), "--out /abs/_tmp/x: give a box-relative path under _tmp/, such as _tmp/cmp/legend-before");
  t.check(outPathProblem("../other/_tmp/x"), "--out ../other/_tmp/x: not inside this box");
  t.check(outPathProblem("_content/x"), "--out _content/x: must be under _tmp/, such as _tmp/cmp/legend-before");
  t.check(outPathProblem("_tmp/../_content/x"), "--out _tmp/../_content/x: must be under _tmp/, such as _tmp/cmp/legend-before");
  t.check(outPathProblem("_tmp"), "--out _tmp: name a new folder under _tmp/, not _tmp itself");
  t.check(outPathProblem("_tmp/"), "--out _tmp/: name a new folder under _tmp/, not _tmp itself");
  t.check(outPathProblem("_tmp/figure-run/content/figs/Dot/out/before"), "--out _tmp/figure-run/content/figs/Dot/out/before: _tmp/figure-run/ holds the default runs, which replace their folders; name a folder elsewhere under _tmp/");
  t.check(outPathProblem("_tmp/cmp/.figure-staging-0a1b2c3d/x"), "--out _tmp/cmp/.figure-staging-0a1b2c3d/x: .figure-staging-… folders are other runs' staging; name another folder");
  t.check(outPathProblem("_tmp/FIGURE-RUN/x"), any(String).includes("_tmp/figure-run/ holds the default runs"));
  // bbx figure diff replaces _tmp/figure-diff/ whole, so a kept run there would be deleted by the next diff.
  t.check(outPathProblem("_tmp/Figure-Diff/baseline"), "--out _tmp/Figure-Diff/baseline: _tmp/figure-diff/ holds bbx figure diff's views, which each diff replaces; name a folder elsewhere under _tmp/");
  t.check(outPathProblem("_tmp/cmp/.FIGURE-STAGING-0A1B2C3D/x"), any(String).includes("folders are other runs' staging"));
  t.check(outPathProblem("_tmp/a/_config/b"), '--out _tmp/a/_config/b: "_config" is a reserved box-area name; drop it from the path');
});

/** A reservation's own paths, box-relative, and whether each exists. */
async function reserved(boxRoot: string, out: string): Promise<{ target: string; staging: string }> {
  const r = await reserveOut(boxRoot, out);
  if ("problem" in r) throw new Error(r.problem);
  return r;
}

void test("Cleaning up a run that wrote nothing removes only its own folders, not another run's reservation beside it", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const a = await reserved(box.root, "_tmp/cmp/a");
  const b = await reserved(box.root, "_tmp/cmp/b");
  t.check(a.staging, not(b.staging));
  t.check(await publishOut(box.root, a), {});
  t.check([existsSync(a.target), existsSync(a.staging), existsSync(b.target), existsSync(b.staging)], [false, false, true, true]);
});

void test("A long folder name gets a short staging name, and a run that wrote nothing removes both", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const long = "x".repeat(220);
  const r = await reserved(box.root, `_tmp/cmp/${long}`);
  t.check(path.basename(r.staging), any(String).matches(/^\.figure-staging-[0-9a-f]{8}$/u));
  await fs.mkdir(path.join(r.staging, "out"));
  await fs.writeFile(path.join(r.staging, "out", "frame-0001.png"), "partial");
  t.check(await publishOut(box.root, r), { note: `partial output discarded: the run wrote no transcript, so _tmp/cmp/${long} was not created` });
  t.check(await fs.readdir(path.join(box.root, "_tmp", "cmp")), []);
});

void test("A _tmp that links outside the box, or to the box root, is refused before any folder is made through it", async (t) => {
  const box = await makeTmpBox();
  const away = await fs.mkdtemp(path.join(os.tmpdir(), "away-"));
  t.teardown(() => box.cleanup());
  t.teardown(() => fs.rm(away, { recursive: true, force: true }));
  await fs.rm(path.join(box.root, "_tmp"), { recursive: true, force: true });
  await fs.symlink(away, path.join(box.root, "_tmp"));
  t.check(await reserveOut(box.root, "_tmp/cmp/a"), { problem: "--out _tmp/cmp/a: the box's _tmp is not a folder inside this box; ask the boxholder" });
  t.check(await fs.readdir(away), []);
  await fs.unlink(path.join(box.root, "_tmp"));
  await fs.symlink(".", path.join(box.root, "_tmp"));
  t.check(await reserveOut(box.root, "_tmp/cmp/a"), { problem: "--out _tmp/cmp/a: the box's _tmp is not a folder inside this box; ask the boxholder" });
  t.check(existsSync(path.join(box.root, "cmp")), false);
});
