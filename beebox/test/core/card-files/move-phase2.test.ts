// # Moving attachments with git-annex pointers
//
// Card attachment scopes and standalone files can contain relative symlinks into
// the box's annex object store. Moving them deeper in the tree must preserve the
// link, and retrying a partially completed move must repair it.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import * as fs from "node:fs/promises";
import { inNewDestination, movePhase2CardFiles, movePathPreservingAnnexSymlink } from "../../../src/core/card-files/move-phase2.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";

// The card move and the standalone file move both retain access to their object.
// An unrelated relative symlink keeps its original text.
void test("The card move and the standalone file move both retain access to their object.", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox();
  const object = box.path(".git/annex/objects/aa/bb/SHA256E--asset.bin");
  await fs.mkdir(box.path("_content/inbox/staged/Note.attach"), { recursive: true });
  await fs.mkdir(box.path("_content/inbox"), { recursive: true });
  await fs.mkdir(box.path(".git/annex/objects/aa/bb"), { recursive: true });
  await fs.writeFile(object, "annex bytes");
  await fs.writeFile(box.path("_content/inbox/staged/Note.doc.card"), "card");
  const attach = box.path("_content/inbox/staged/Note.attach");
  await fs.symlink("../../../../.git/annex/objects/aa/bb/SHA256E--asset.bin", `${attach}/asset.bin`);
  await fs.writeFile(`${attach}/neighbor.bin`, "neighbor");
  await fs.symlink("neighbor.bin", `${attach}/neighbor-link.bin`);
  await movePhase2CardFiles(
    box.path("_content/inbox/staged/Note.doc.card"),
    box.path("_content/inbox/triaged/Filed/Note.doc.card"),
  );
  const filedAttach = box.path("_content/inbox/triaged/Filed/Note.attach");
  const filed = await fs.readFile(`${filedAttach}/asset.bin`, "utf8");
  const unrelatedLink = await fs.readlink(`${filedAttach}/neighbor-link.bin`);
  await movePathPreservingAnnexSymlink(attach, filedAttach);
  const filedAfterRetry = await fs.readFile(`${filedAttach}/asset.bin`, "utf8");

  await fs.symlink("../../../.git/annex/objects/aa/bb/SHA256E--asset.bin", box.path("_content/inbox/staged/raw.pdf"));
  await movePhase2CardFiles(
    box.path("_content/inbox/staged/raw.pdf"),
    box.path("_content/inbox/triaged/Filed/raw.pdf"),
  );
  const standalone = await fs.readFile(box.path("_content/inbox/triaged/Filed/raw.pdf"), "utf8");
  await movePathPreservingAnnexSymlink(
    box.path("_content/inbox/staged/raw.pdf"),
    box.path("_content/inbox/triaged/Filed/raw.pdf"),
  );
  const standaloneAfterRetry = await fs.readFile(box.path("_content/inbox/triaged/Filed/raw.pdf"), "utf8");
  t.check({ filed, filedAfterRetry, standalone, standaloneAfterRetry, unrelatedLink }, {
    filed: "annex bytes",
    filedAfterRetry: "annex bytes",
    standalone: "annex bytes",
    standaloneAfterRetry: "annex bytes",
    unrelatedLink: "neighbor.bin",
  });

  // Recovery uses the original source location to interpret unchanged link text
  // after the directory rename already succeeded.

  await fs.mkdir(box.path("_content/inbox/intake/Recover.doc.attach"), { recursive: true });
  await fs.symlink("../../../../.git/annex/objects/aa/bb/SHA256E--asset.bin", box.path("_content/inbox/intake/Recover.doc.attach/asset.bin"));
  const oldScope = box.path("_content/inbox/intake/Recover.doc.attach");
  const newScope = box.path("_content/inbox/triaged/Filed/Recover.doc.attach");
  await fs.mkdir(box.path("_content/inbox/triaged/Filed"), { recursive: true });
  await fs.rename(oldScope, newScope);
  await movePathPreservingAnnexSymlink(oldScope, newScope);
  t.check(await fs.readFile(`${newScope}/asset.bin`, "utf8"), "annex bytes");
});

// Cards without attachments still move normally.
// Both missing paths produce a visible retry failure.
void test("Cards without attachments still move normally.", async (t) => {
  t.teardown(async () => {
    try {
      await plain.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const plain = await makeTmpBox();
  await fs.writeFile(plain.path("_content/inbox/intake/Plain.doc.card"), "card");
  t.check(await movePhase2CardFiles(
    plain.path("_content/inbox/intake/Plain.doc.card"),
    plain.path("_content/inbox/staged/Plain.doc.card"),
  ), [{
    from: plain.path("_content/inbox/intake/Plain.doc.card"),
    to: plain.path("_content/inbox/staged/Plain.doc.card"),
  }]);

  t.check(
    (await movePathPreservingAnnexSymlink(
      plain.path("_content/inbox/missing.pdf"),
      plain.path("_content/inbox/staged/missing.pdf"),
    ).then(() => "unexpected success", (error: Error) => error.name)),
    "AnnexPreservingMoveError",
  );
});

// The attachments' place is taken, so the second rename fails after the first.
void test("A card whose attachments cannot move goes back to them", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await box.write("_content/inbox/Note.doc.card", "card");
  await box.write("_content/inbox/Note.attach/a.txt", "words");
  await box.write("_content/filed/Note.attach/other.txt", "other");
  await t.checkThrows(() => movePhase2CardFiles(box.path("_content/inbox/Note.doc.card"), box.path("_content/filed/Note.doc.card")), "AttachDirRenameError");
  t.check([await box.read("_content/inbox/Note.doc.card"), await box.read("_content/inbox/Note.attach/a.txt")], ["card", "words"]);
  t.check([await fs.readdir(box.path("_content/filed")), await box.read("_content/filed/Note.attach/other.txt")], [["Note.attach"], "other"]);
});

// A failed move leaves no empty directories at its destination.
void test("A failed move removes the directories made for it and no others", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await fs.mkdir(box.path("_content/kept"), { recursive: true });
  await t.checkThrows(() => movePhase2CardFiles(box.path("_content/missing.doc.card"), box.path("_content/kept/new/deep/missing.doc.card")), "AnnexPreservingMoveError");
  t.check(await fs.readdir(box.path("_content/kept")), []);

  // A directory something else put a file in stays.
  await t.checkThrows(() => inNewDestination(box.path("_content/kept/a/b/x"), async () => {
    await fs.writeFile(box.path("_content/kept/a/other"), "other");
    throw new Error("rename failed");
  }), "Error");
  t.check(await fs.readdir(box.path("_content/kept/a")), ["other"]);
});
