// # annex-config-2026-11
//
// A box whose git-annex config predates `.bin` in `ASSET_EXTENSIONS` holds a
// Gmail attachment staged as raw bytes, and the commit guard refuses every
// whole-index commit. The migration repairs the config and restages the file as
// an annex pointer without changing what is staged. See
// `src/scripts/migrate/annex-config/run.ts` and plan:attach-guard-bin-text.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { makeTmpBox, type TmpBox } from "../../helpers/test-helpers.js";
import { findStagedUnlistedBinaries } from "../../../src/core/annex/staged-unlisted.js";
import { MANIFEST_PATH, MIGRATIONS } from "../../../src/core/migrations.js";
import { sweepMigrations } from "../../../src/core/migration-sweep.js";
import { runAnnexConfig } from "../../../src/scripts/migrate/annex-config/run.js";

const NAME = "annex-config-2026-11";
const ATTACHMENT = "inbox.attach/msg-1.attach/attachments/photo.bin";
const SMALL = "inbox.attach/msg-1.attach/attachments/small.bin";

function git(box: TmpBox, ...args: string[]): string {
  return execFileSync("git", args, { cwd: box.root, encoding: "utf8" }).trim();
}

/** Bytes git calls binary (a NUL early on), over the guard's 1 MB limit. */
function photoBytes(seed: number): Buffer {
  const bytes = Buffer.alloc(2 * 1024 * 1024, seed);
  bytes[4] = 0;
  return bytes;
}

/**
 * A box as production had it: annex config rendered before `.bin` was an asset,
 * an attachment staged as raw bytes under it, and an unrelated card edit staged.
 */
async function blockedBox(): Promise<TmpBox> {
  const box = await makeTmpBox({ git: true });
  const lines = MIGRATIONS.filter((m) => m.name !== NAME).map((m) => JSON.stringify({ name: m.name, "applied-at": "2026-01-01T00:00:00.000Z" }));
  await box.write(MANIFEST_PATH, lines.join("\n") + "\n");
  await box.write("notes.card", "---\ntitle: Notes\n---\nfirst\n");
  box.commitAll("seed");
  git(box, "annex", "config", "--set", "annex.largefiles", "include=*.[jJ][pP][gG]");
  const attributes = git(box, "rev-parse", "--git-path", "info/attributes");
  await writeFile(`${box.root}/${attributes}`, "*.[jJ][pP][gG] filter=annex\n");
  await box.write(ATTACHMENT, photoBytes(9));
  await box.write("notes.card", "---\ntitle: Notes\n---\nsecond\n");
  git(box, "add", "--", ATTACHMENT, "notes.card");
  return box;
}

// The blocked state, then the migration run through the real sweep: the
// attachment becomes a pointer whose annex object holds the staged bytes, and the
// card edit stays staged. The sweep commits every path that changed during the
// migration, so the migration commit carries the manifest and the attachment's
// pointer; the guard has nothing left to refuse.
void test("The migration unblocks a box with a raw .bin staged", async (t) => {
  const box = await blockedBox();
  t.teardown(() => box.cleanup());
  const rawOid = git(box, "rev-parse", `:0:${ATTACHMENT}`);
  t.check((await findStagedUnlistedBinaries(box.root)).map((f) => [f.relPath, f.allowlisted]), [[ATTACHMENT, true]]);
  // A raw `.bin` under the guard's 1 MB limit is not refused, so it would
  // commit as raw bytes; the migration restages it too:
  const small = Buffer.alloc(200 * 1024, 3);
  small[0] = 0;
  await box.write(SMALL, small);
  git(box, "add", "--", SMALL);

  let lines: string[] = [];
  const result = await sweepMigrations({
    boxRoot: box.root,
    repair: false,
    runScript: async () => {
      const run = await runAnnexConfig({ boxRoot: box.root, mode: "apply" });
      lines = run.lines;
      return run.code;
    },
  });
  t.check(result.status, "applied");
  t.check(lines, [
    "annex-config: repaired largefiles: refreshed a stale annex.largefiles",
    "annex-config: repaired attributes: rescoped .git/info/attributes to the asset extensions",
    `annex-config: restaged ${ATTACHMENT} as an annex pointer`,
    `annex-config: restaged ${SMALL} as an annex pointer`,
  ]);
  t.check(git(box, "show", "--format=", "--name-only", "HEAD"), `${MANIFEST_PATH}\n${ATTACHMENT}\n${SMALL}`);
  t.check(git(box, "show", `HEAD:${SMALL}`).replace(/--[\da-f]{64}/, "--<sha256>"), "/annex/objects/SHA256E-s204800--<sha256>.bin");
  t.check(git(box, "diff", "--cached", "--name-only"), "notes.card");
  t.check(git(box, "show", ":0:notes.card"), "---\ntitle: Notes\n---\nsecond");

  const pointer = git(box, "show", `HEAD:${ATTACHMENT}`);
  t.check(pointer.replace(/--[\da-f]{64}/, "--<sha256>"), "/annex/objects/SHA256E-s2097152--<sha256>.bin");
  const key = pointer.slice(pointer.lastIndexOf("/") + 1);
  const object = git(box, "annex", "contentlocation", key);
  t.check(git(box, "hash-object", "--no-filters", "--", object), rawOid);
  t.check(await findStagedUnlistedBinaries(box.root), []);

  // A second run finds nothing to do:
  t.check(await runAnnexConfig({ boxRoot: box.root, mode: "apply" }), { code: 0, lines: ["annex-config: already current."] });
});

// A file changed on disk after it was staged is left alone: restaging from disk
// would stage an edit nobody staged. Both versions survive and the migration
// stays pending until a person picks one.
void test("A file changed on disk after it was staged is left alone", async (t) => {
  const box = await blockedBox();
  t.teardown(() => box.cleanup());
  const rawOid = git(box, "rev-parse", `:0:${ATTACHMENT}`);
  await box.write(ATTACHMENT, photoBytes(5));
  const run = await runAnnexConfig({ boxRoot: box.root, mode: "apply" });
  t.check(run, {
    code: 1,
    lines: [
      "annex-config: repaired largefiles: refreshed a stale annex.largefiles",
      "annex-config: repaired attributes: rescoped .git/info/attributes to the asset extensions",
      `annex-config: ${ATTACHMENT}: the file on disk differs from its staged bytes; left both as they are. Stage the version to keep, then rerun.`,
      "annex-config: verify failed: 1 staged asset file(s) still hold raw bytes.",
    ],
  });
  t.check(git(box, "rev-parse", `:0:${ATTACHMENT}`), rawOid);
  t.check((await readFile(box.path(ATTACHMENT)))[0], 5);
});

// A local `annex.largefiles` in git config overrides the box's rule, so a
// repaired git-annex branch value would not take effect. The migration refuses:
void test("A local annex.largefiles in git config overrides the box's rule", async (t) => {
  const box = await blockedBox();
  t.teardown(() => box.cleanup());
  git(box, "config", "annex.largefiles", "nothing");
  const run = await runAnnexConfig({ boxRoot: box.root, mode: "apply" });
  t.check(run.code, 1);
  t.check(run.lines.at(-1), "annex-config: git config sets annex.largefiles (nothing), which overrides the box's asset rule. Remove it: git config --unset annex.largefiles");
});
