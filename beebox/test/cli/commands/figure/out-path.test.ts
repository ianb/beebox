// # `bbx figure run --out`: which folders it accepts
//
// plan:figure-run-compare, Track 2. `--out` names a new box-relative folder
// below `_tmp/` with no reserved area name in it.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { outPathProblem } from "../../../../src/cli/commands/figure/out-path.js";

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
  t.check(outPathProblem("_tmp/a/_config/b"), '--out _tmp/a/_config/b: "_config" is a reserved box-area name; drop it from the path');
});
