// # Guides compile when a guide card changes
//
// The server compiles on a guide's `file-change`, so a web save or a shell edit
// reaches the agents without a check on each chat message. A guide with a
// mistake in it keeps the text and the rule it had.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { createEventBus } from "../../src/core/event-bus/core.js";
import { refreshGuides, refreshGuidesOnChange } from "../../src/core/refresh-derived-rules.js";
import { consoleLines } from "../helpers/console-lines.js";
import { makeTmpBox } from "../helpers/test-helpers.js";

const GUIDE = "_config/porch.guide.card";
const COMPILED = "_content/docs/generated/porch-guide.md";
const RULE = ".claude/rules/guides-for-porch-job.md";

const guide = (rule: string): string =>
  `---\nversion: 1.0.0\njob-types: [porch-job]\napplies-to: Porch messages\ntriage-rules:\n  - text: ${rule}\n    confidence: high\n---\n`;

const has = async (root: string, rel: string): Promise<boolean> => fs.access(path.join(root, rel)).then(() => true, () => false);

void test("a change to a guide compiles it, and other files do not", async (t) => {
  const box = await makeTmpBox();
  const bus = createEventBus(box.root, { pollInterval: 60_000 });
  const guides = refreshGuidesOnChange(box.root, bus);
  t.teardown(async () => { guides.stop(); bus.close(); await box.cleanup(); });
  const changed = async (rel: string): Promise<void> => {
    bus.emitTransient("file-change", { event: "change", path: rel, timestamp: "2026-12-29T12:00:00.000Z" });
    await guides.whenIdle();
  };

  await box.write(GUIDE, guide("Skip lost cats"));
  await changed("_content/Note.doc.card");
  t.check(await has(box.root, COMPILED), false);

  await changed(GUIDE);
  t.check(await box.read(COMPILED), any(String).includes("Skip lost cats"));

  // Two changes at once still end on the newest text.
  await box.write(GUIDE, guide("Skip found cats"));
  bus.emitTransient("file-change", { event: "change", path: GUIDE, timestamp: "2026-12-29T12:00:01.000Z" });
  await box.write(GUIDE, guide("Skip all cats"));
  await changed(GUIDE);
  t.check(await box.read(COMPILED), any(String).includes("Skip all cats"));

  guides.stop();
  await box.write(GUIDE, guide("Skip dogs"));
  await changed(GUIDE);
  t.check(await box.read(COMPILED), any(String).includes("Skip all cats"));
});

void test("a guide with a mistake keeps its last text and rule, and a deleted one loses its rule", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await box.write(GUIDE, guide("Skip lost cats"));
  await refreshGuides(box.root);

  const errors = consoleLines(t, "error");
  await box.write(GUIDE, "---\njob-types: {not: a list}\n---\n");
  // A second guide for the same job must not rewrite the rule without the first.
  await box.write("_config/shed.guide.card", guide("Keep tools"));
  await refreshGuides(box.root);
  t.check({ text: await box.read(COMPILED), rule: await box.read(RULE), errors: errors() }, {
    text: any(String).includes("Skip lost cats"),
    rule: any(String).includes(GUIDE),
    errors: [any(String).includes(GUIDE)],
  });

  await fs.rm(path.join(box.root, GUIDE));
  await fs.rm(path.join(box.root, "_config/shed.guide.card"));
  await refreshGuides(box.root);
  t.check(await has(box.root, RULE), false);
});
