// # Migration: retire the browser-task card type
//
// `retire-browser-task-2026-12` turns every `*.browser-task.card` into a
// `*.doc.card` with the same directory and stem (plan:web-data-sources, Track H).
// The prompt stays the body, every field goes into a closing YAML section, the
// attach folder stays where it is, and every mention of the card's filename
// follows the rename. It removes the stock drain procedure, keeps and reports an
// edited one, and fails closed on a field it does not map.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { readFile } from "node:fs/promises";
import { planRetireBrowserTask } from "../../../src/scripts/migrate/retire-browser-task/plan.js";
import { runRetireBrowserTask } from "../../../src/scripts/migrate/retire-browser-task/run.js";
import { DRAIN_PROCEDURE_PATH } from "../../../src/scripts/migrate/retire-browser-task/stock-procedure.js";
import { sha256Hex } from "../../../src/lib/content-hash.js";
import { fileExists } from "../../../src/lib/file-exists.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";

const TASK = `---
title: Pottery shows
closed: true
start:
  href: https://example.com/feed
watermark: "2026-09-01"
limit:
  posts: 40
  since: 2026-01-01
last-upload: 2026-09-12T10:00:00.000Z
rescan-after: P14D
subject:
  ref: /_content/people/Odette.person.card
runs:
  - batch: 20260912-100000-ab12
    at: 2026-09-12T10:05:00.000Z
    scanned: 40
    kept: 12
    filed: 10
    skipped: 2
    reason: reached-limit
    stoppedAt: https://example.com/feed/post-40
    note: two shares skipped
---
Look at the pottery page for show announcements.

## What does not count

Ads.
`;

const TASK_DOC = `---
title: Pottery shows
---
Look at the pottery page for show announcements.

## What does not count

Ads.

## Retired browser-task fields

This card was a \`browser-task\` card, a type that no longer exists. These were its fields. The attach folder beside this card still holds \`schema.json\` and the \`inbox/\` batches.

\`\`\`yaml
closed: true
start:
  href: https://example.com/feed
watermark: 2026-09-01
limit:
  posts: 40
  since: 2026-01-01
last-upload: 2026-09-12T10:00:00.000Z
rescan-after: P14D
subject:
  ref: /_content/people/Odette.person.card
runs:
  - batch: 20260912-100000-ab12
    at: 2026-09-12T10:05:00.000Z
    scanned: 40
    kept: 12
    filed: 10
    skipped: 2
    reason: reached-limit
    stoppedAt: https://example.com/feed/post-40
    note: two shares skipped
\`\`\``;

const STOCK_DRAIN = "---\nname: browser-task-drain\n---\nA stock drain, as this test's fixture.\n";
const STOCK_HASHES = [sha256Hex(STOCK_DRAIN)];
const REFERRER = "---\ntitle: Notes\n---\nSee [the task](/_content/tasks/Pottery.browser-task.card) and `_content/tasks/Pottery.browser-task.card`. Not `**/*.browser-task.card`, and not Other.browser-task.card.\n";

/** A box holding a populated task, a card that references it, and a pending batch. */
async function seedBox() {
  const box = await makeTmpBox({ git: true });
  await box.write("_content/tasks/Pottery.browser-task.card", TASK);
  await box.write("_content/tasks/Pottery.attach/schema.json", "{\"type\":\"object\"}\n");
  await box.write("_content/tasks/Pottery.attach/inbox/20260913-090000-cd34/records.json", "{\"records\":[]}\n");
  await box.write("_content/notes/Notes.doc.card", REFERRER);
  return box;
}

// ## A populated task becomes a doc
//
// The doc keeps the stem, so the attach folder with its schema and the pending
// inbox batch stay where they are. The referrer's mentions of the card file
// follow the rename, while a glob and a name that is not a task stay.
void test("A populated task becomes a doc beside its untouched attach folder.", async (t) => {
  const box = await seedBox();
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  await box.write(DRAIN_PROCEDURE_PATH, STOCK_DRAIN);

  const dry = await runRetireBrowserTask({ boxRoot: box.root, mode: "plan", stockHashes: STOCK_HASHES });
  t.check([dry.code, await fileExists(box.path("_content/tasks/Pottery.doc.card"))], [0, false]);

  const run = await runRetireBrowserTask({ boxRoot: box.root, mode: "apply", stockHashes: STOCK_HASHES });
  t.check([run.code, run.lines], [
    0,
    [
      "doc _content/tasks/Pottery.doc.card",
      "referrer _content/notes/Notes.doc.card",
      "delete _content/tasks/Pottery.browser-task.card",
      "retire-browser-task: task cards 1, referrers 1.",
      "delete _config/procedures/browser-task-drain.procedure.card",
    ],
  ]);

  await t.checkText(await box.read("_content/tasks/Pottery.doc.card"), TASK_DOC);
  t.check(await fileExists(box.path("_content/tasks/Pottery.browser-task.card")), false);
  t.check(await box.read("_content/tasks/Pottery.attach/schema.json"), "{\"type\":\"object\"}\n");
  t.check(await box.read("_content/tasks/Pottery.attach/inbox/20260913-090000-cd34/records.json"), "{\"records\":[]}\n");
  t.check(await box.read("_content/notes/Notes.doc.card"), REFERRER.replaceAll("Pottery.browser-task.card", "Pottery.doc.card").replace("**/*.doc.card", "**/*.browser-task.card"));

  // The stock drain procedure is gone, and a rerun finds nothing to do.

  t.check(await fileExists(box.path(DRAIN_PROCEDURE_PATH)), false);
  const again = await runRetireBrowserTask({ boxRoot: box.root, mode: "apply", stockHashes: STOCK_HASHES });
  t.check([again.code, again.lines], [0, ["retire-browser-task: task cards 0, referrers 0."]]);
  const verified = await runRetireBrowserTask({ boxRoot: box.root, mode: "verify", stockHashes: STOCK_HASHES });
  t.check([verified.code, verified.lines], [0, ["retire-browser-task: verify clean."]]);
});

// ## An edited drain procedure is reported, not deleted
//
// The conversion still runs. The run exits 2 and names the procedure last, so
// the sweep's repair agent or the boxholder decides.
void test("An edited drain procedure is kept and reported with exit 2.", async (t) => {
  const box = await seedBox();
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const edited = `${STOCK_DRAIN}An edit by the boxholder.\n`;
  await box.write(DRAIN_PROCEDURE_PATH, edited);

  const run = await runRetireBrowserTask({ boxRoot: box.root, mode: "apply", stockHashes: STOCK_HASHES });
  t.check([run.code, run.lines.slice(-2)], [
    2,
    [
      "leftover: _config/procedures/browser-task-drain.procedure.card was edited, so it was kept; it drained browser-task cards, which are now doc cards: delete it or rewrite it",
      "retire-browser-task: converted; 1 leftover(s) need a decision.",
    ],
  ]);
  t.check([await readFile(box.path(DRAIN_PROCEDURE_PATH), "utf8"), await fileExists(box.path("_content/tasks/Pottery.doc.card"))], [edited, true]);

  // Until the procedure is dealt with, a rerun reports it again.

  const again = await runRetireBrowserTask({ boxRoot: box.root, mode: "apply", stockHashes: STOCK_HASHES });
  t.check(again.code, 2);
});

// ## Box code and fields that name task cards are leftovers
void test("Box code and card fields that still name task cards exit 2 after converting.", async (t) => {
  const box = await seedBox();
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  await box.write("src/views/tasks.tsx", "export const dependencies = [\"_content/**/*.browser-task.card\"];\n");
  await box.write("_content/Look.mockup.card", "---\nrules:\n  - match: \"**/*.browser-task.card\"\n---\n");

  const run = await runRetireBrowserTask({ boxRoot: box.root, mode: "apply", stockHashes: STOCK_HASHES });
  t.check([run.code, run.lines.slice(-3)], [
    2,
    [
      "leftover: src/views/tasks.tsx is box code that names browser-task cards; change it to doc cards",
      "leftover: _content/Look.mockup.card names browser-task cards or the drain procedure in a field; change it to doc cards",
      "retire-browser-task: converted; 2 leftover(s) need a decision.",
    ],
  ]);
});

// ## A field the migration does not map fails the whole run
void test("A field the migration does not map fails the run and writes nothing.", async (t) => {
  const box = await seedBox();
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  await box.write("_content/tasks/Other.browser-task.card", "---\ntitle: Other\nstart:\n  href: https://example.com/\npriority: high\n---\nPrompt.\n");

  const run = await runRetireBrowserTask({ boxRoot: box.root, mode: "apply", stockHashes: STOCK_HASHES });
  t.check([run.code, run.lines, await fileExists(box.path("_content/tasks/Pottery.doc.card"))], [
    1,
    [
      "failed: _content/tasks/Other.browser-task.card: fields this migration does not map: priority",
      "retire-browser-task: 1 failure(s); nothing written.",
    ],
    false,
  ]);
});

// ## Titles, minimal cards, and an interrupted run
void test("A card without a title is titled from its filename, and a doc already written is accepted.", async (t) => {
  const bare = "---\nstart:\n  href: https://example.com/\n---\n";
  const planned = planRetireBrowserTask({ texts: new Map([["t/Pottery_shows.browser-task.card", bare]]) });
  t.check(planned.writes.map((w) => w.after), [
    "---\ntitle: Pottery shows\n---\n## Retired browser-task fields\n\nThis card was a `browser-task` card, a type that no longer exists. These were its fields. The attach folder beside this card still holds `schema.json` and the `inbox/` batches.\n\n```yaml\nstart:\n  href: https://example.com/\n```\n",
  ]);

  // The doc an earlier, interrupted run wrote makes the rerun delete the card and write nothing.
  const first = planned.writes[0]?.after ?? "";
  const resumed = planRetireBrowserTask({ texts: new Map([["t/Pottery_shows.browser-task.card", bare], ["t/Pottery_shows.doc.card", first]]) });
  t.check([resumed.failures, resumed.writes, resumed.deletes], [[], [], ["t/Pottery_shows.browser-task.card"]]);

  // A different doc at the target is not this migration's work.
  const clash = planRetireBrowserTask({ texts: new Map([["t/Pottery_shows.browser-task.card", bare], ["t/Pottery_shows.doc.card", "---\ntitle: Else\n---\n"]]) });
  t.check(clash.failures, ["t/Pottery_shows.browser-task.card: t/Pottery_shows.doc.card already exists with different content"]);
});

