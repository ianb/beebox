// # Importers outside a package: `scanOutsideImporters`
//
// A module that another package root or a script tree imports is shared, so
// the units rule must not call it a helper of its in-package importer.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { containing, str, any } from "@ianbicking/tap-check/check";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { unitsRule } from "../../../../../src/dev/layout/check/rules/units.js";
import { scanOutsideImporters, scanPackage } from "../../../../../src/dev/layout/scan/package/scan.js";

const execFileAsync = promisify(execFile);
const repoRoot = await mkdtemp(join(tmpdir(), "layout-outside-"));
async function write(rel: string, content: string) {
  const full = join(repoRoot, rel);
  await mkdir(full.slice(0, full.lastIndexOf("/")), { recursive: true });
  await writeFile(full, content);
}
await execFileAsync("git", ["init", "-q"], { cwd: repoRoot });
await write("pkg/package.json", "{}\n");
await write("pkg/src/shared/bytes.ts", "export const bytes = 1;\n");
await write("pkg/src/shared/other.ts", "export const other = 1;\n");
await write(
  "pkg/src/shared/use.ts",
  "import { bytes } from \"./bytes.js\";\nimport { other } from \"./other.js\";\nexport const use = bytes + other;\n",
);
await write("pkg/src/app.ts", "import { use } from \"./shared/use.js\";\nexport const app = use;\n");
await write("web/package.json", "{}\n");
await write("web/tsconfig.json", JSON.stringify({ compilerOptions: { paths: { "@shared/*": ["../pkg/src/shared/*"] } } }));
await write("web/src/view.ts", "import { bytes } from \"@shared/bytes\";\nexport const view = bytes;\n");
await write("schedules/job.test.ts", "import { other } from \"../pkg/src/shared/other.js\";\nexport const job = other;\n");

const trees = ["pkg", "web", "bin", "schedules", "site"];
const unitPaths = async (): Promise<string[]> => {
  const outsideImporters = await scanOutsideImporters({ repoRoot, trees });
  const layout = await scanPackage({ repoRoot, packageRoot: "pkg", outsideImporters });
  return unitsRule.check(layout).map((finding) => `${finding.rule} ${finding.path}`);
};

void test("Aliased importers in another root count; tests do not", async (t) => {
  const importers = await scanOutsideImporters({ repoRoot, trees });
  t.check([...(importers.get("pkg/src/shared/bytes.ts") ?? [])].toSorted(), ["pkg/src/shared/use.ts", "web/src/view.ts"]);
  t.check([...(importers.get("pkg/src/shared/other.ts") ?? [])], ["pkg/src/shared/use.ts"]);
});

// `bytes.ts` is imported by `web/`, so only `other.ts` is still `use.ts`'s
// helper once a second unit appears; a script then imports `other.ts` too and
// no unit is left.
void test("A module imported from outside its package is not a single-directory helper", async (t) => {
  // Outside importers alone never give a directory a second unit.
  t.check(await unitPaths(), []);
  await write("pkg/src/shared/beside.ts", "export const beside = 1;\n");
  await write("pkg/src/beside-user.ts", "import { beside } from \"./shared/beside.js\";\nexport const user = beside;\n");

  const before = await unitPaths();
  t.check(before, ["unit-directory pkg/src/shared/use.ts"]);
  const outsideImporters = await scanOutsideImporters({ repoRoot, trees });
  const layout = await scanPackage({ repoRoot, packageRoot: "pkg", outsideImporters });
  t.check(
    unitsRule.check(layout)[0]?.message,
    str`use.ts and its helpers other.ts are one unit${any(String)}bytes.ts (imported by web/src/view.ts)${any(String)}`,
  );
  await write("bin/tool.ts", "import { other } from \"../pkg/src/shared/other.js\";\nexport const tool = other;\n");
  t.check(await unitPaths(), []);
});

// A helper used only under one subdirectory is told to move there, unless a
// script also imports it.
void test("A module imported from outside its package is not a move candidate", async (t) => {
  await write("pkg/src/down.ts", "export const down = 1;\n");
  await write("pkg/src/deep/user.ts", "import { down } from \"../down.js\";\nexport const user = down;\n");
  const moveCandidate = "shared-infrastructure pkg/src/down.ts";
  t.check(await unitPaths(), containing([moveCandidate]));

  await write("site/page.ts", "import { down } from \"../pkg/src/down.js\";\nexport const page = down;\n");
  t.check(await unitPaths(), []);
});
