// # Unlisted binaries in attach scopes
//
// `ASSET_EXTENSIONS` is an allowlist, and an allowlist's failure mode is
// omission — a new binary type lands in an attach scope, matches nothing, and its
// bytes go into git history. That is how 41 MB `page.frozen` snapshots got
// committed before 2026-07-19. This scan makes the next omission loud. See
// `src/core/annex/unlisted-binaries.ts`.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { unordered } from "@ianbicking/tap-check/check";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { makeTmpBox } from "../../helpers/test-helpers.js";
import { consoleLines } from "../../helpers/console-lines.js";
import {
  findUnlistedBinaries,
  describeUnlistedBinaries,
  UNLISTED_BINARY_LIMIT_BYTES,
} from "../../../src/core/annex/unlisted-binaries.js";

/** Write a file of `size` bytes into a scope, creating the scope. */
async function put({ root, relPath, size }: { root: string; relPath: string; size: number }): Promise<void> {
  const abs = path.join(root, relPath);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  // A NUL byte in the first 8000 makes it binary to git and to the guard's text sniff.
  const bytes = Buffer.alloc(size, 7);
  bytes[100] = 0;
  await fs.writeFile(abs, bytes);
}

const BIG = UNLISTED_BINARY_LIMIT_BYTES + 1;

// A large unlisted file is reported. This is the `.frozen` case: nothing about
// `.parquet` is in the allowlist, so `git add` would commit its bytes directly.
void test("A large unlisted file is reported.", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox();
  await put({ root: box.root, relPath: "notes.attach/export.parquet", size: BIG });
  const found = await findUnlistedBinaries(box.root);
  t.check(found, [{ relPath: "notes.attach/export.parquet", size: BIG, extension: "parquet" }]);

  // Listed asset types are not reported at any size — they will be annexed, which
  // is the whole point:

  await put({ root: box.root, relPath: "notes.attach/photo.jpg", size: BIG });
  await put({ root: box.root, relPath: "notes.attach/scan.pdf", size: BIG });
  t.check(await findUnlistedBinaries(box.root), [{ relPath: "notes.attach/export.parquet", size: BIG, extension: "parquet" }]);

  // Small unlisted files are ignored. Attach scopes legitimately hold committed
  // text — cards, manifests, email bodies, `.csv` exports — and flagging those
  // would train everyone to ignore the check:

  await put({ root: box.root, relPath: "notes.attach/accounts.csv", size: 58 * 1024 });
  await put({ root: box.root, relPath: "notes.attach/msg-001.body.txt", size: 2000 });
  t.check(await findUnlistedBinaries(box.root), [{ relPath: "notes.attach/export.parquet", size: BIG, extension: "parquet" }]);

  // Control files are skipped regardless of size — a card or manifest belongs in
  // git no matter how large it grows:

  await put({ root: box.root, relPath: "notes.attach/photo-001.image.card", size: BIG });
  await put({ root: box.root, relPath: "notes.attach/manifest.json", size: BIG });
  t.check(await findUnlistedBinaries(box.root), [{ relPath: "notes.attach/export.parquet", size: BIG, extension: "parquet" }]);

  // The report names both remedies, since which one is right is a judgment the
  // reader has to make:

  const report = describeUnlistedBinaries(await findUnlistedBinaries(box.root));
  t.checkText(
    report,
    `1 large file(s) in attach scopes have an extension git-annex is not
configured to annex, so their bytes would be committed into git history:
  notes.attach/export.parquet (1024 KB, .parquet)

Either add the extension to ASSET_EXTENSIONS (src/lib/asset-extensions.ts) so it
is annexed, or confirm the file belongs in git. This is the check that would have
caught 41 MB .frozen pages before they entered history.`,
  );

  // Assets in a plain **subdirectory** of a scope are found too. An email's
  // `attachments/` folder is the common shape, and a direct-children-only scan
  // would let exactly those through:

  await put({ root: box.root, relPath: "mail.attach/attachments/archive.parquet", size: BIG });
  t.check(
    await findUnlistedBinaries(box.root),
    unordered([
      { relPath: "mail.attach/attachments/archive.parquet", size: BIG, extension: "parquet" },
      { relPath: "notes.attach/export.parquet", size: BIG, extension: "parquet" },
    ]),
  );
});

// Large text is not reported: it stays in git, where it deltas, compresses, and
// stays readable to `git grep`. Text means git's own rule, no NUL byte in the
// first 8000 bytes (`src/core/annex/text-sniff.ts`), so a binary file with a
// text name is still reported (plan:attach-guard-bin-text):
void test("Large text is not reported: it stays in git", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox();
  await fs.mkdir(box.path("scan.attach"), { recursive: true });
  await fs.writeFile(box.path("scan.attach/text-layer.txt"), "line of recognised text\n".repeat(50_000));
  await fs.writeFile(box.path("scan.attach/transcript"), "no extension at all\n".repeat(60_000));
  await put({ root: box.root, relPath: "scan.attach/mislabeled.txt", size: BIG });
  t.check(await findUnlistedBinaries(box.root), [{ relPath: "scan.attach/mislabeled.txt", size: BIG, extension: "txt" }]);
});

// An unreadable scope is an **error**, not an empty result. This guard blocks
// commits, so a scan that silently skips what it cannot read would let the
// already-staged blob through while reporting success:
void test("An unreadable scope is an error, not an empty result.", async (t) => {
  const box2 = await makeTmpBox();
  await put({ root: box2.root, relPath: "locked.attach/big.parquet", size: BIG });
  await fs.chmod(box2.path("locked.attach"), 0o000);
  const warnings = consoleLines(t, "warn");
  const outcome = await findUnlistedBinaries(box2.root).then(
    () => "reported clean",
    (e: unknown) => (e instanceof Error ? e.name : "non-error"),
  );
  await fs.chmod(box2.path("locked.attach"), 0o755);
  t.check(outcome, "UnlistedScanIncompleteError");
  // The scope walk logs the directory it could not read, before the scan fails:
  t.check(warnings(), [
    `Could not read ${box2.path("locked.attach")} while finding attach scopes, skipping: Error: EACCES: permission denied, scandir '${box2.path("locked.attach")}'`,
  ]);

  await box2.cleanup();
});

// A box with no attach scopes at all scans clean rather than erroring:
void test("A box with no attach scopes at all scans clean rather than erroring:", async (t) => {
  const empty = await makeTmpBox();
  t.check(await findUnlistedBinaries(empty.root), []);

  await empty.cleanup();
});

// Files git ignores are not reported: git never commits them, so their bytes
// cannot reach history. A publication card's buildable project keeps
// `node_modules/` and a `dist/` build inside its attach scope, and the box
// `.gitignore` covers both. The same large file in `static/`, which is committed,
// is still reported:
void test("Files git ignores are not reported:", async (t) => {
  const pub = await makeTmpBox();
  await put({ root: pub.root, relPath: "_content/trips/Site.attach/project/node_modules/pkg/bundle.wasm-blob", size: BIG });
  await put({ root: pub.root, relPath: "_content/trips/Site.attach/project/dist/app.bundle", size: BIG });
  await put({ root: pub.root, relPath: "_content/trips/Site.attach/static/app.bundle", size: BIG });
  t.check(await findUnlistedBinaries(pub.root), [
    { relPath: "_content/trips/Site.attach/static/app.bundle", size: BIG, extension: "bundle" },
  ]);

  await pub.cleanup();
});

// Outside a git repository nothing is ignored, so every candidate is kept:
void test("Outside a git repository nothing is ignored, so every candidate is kept:", async (t) => {
  const bare = await makeTmpBox({ git: "none" });
  await put({ root: bare.root, relPath: "Site.attach/project/dist/app.bundle", size: BIG });
  t.check(await findUnlistedBinaries(bare.root), [
    { relPath: "Site.attach/project/dist/app.bundle", size: BIG, extension: "bundle" },
  ]);

  await bare.cleanup();
});
