// # Fixture cases: the time a recipe sees, and fingerprints that must not move
//
// `bbx source test` runs a recipe against recorded responses. A case's
// `expect.json` can state the time the recipe is given as `ctx.now`, so a
// recipe that asks the site for "events after today" asks for the same URL
// on any day. It can also name another case whose fingerprints it must
// match: the way to show that page noise (a view counter) is not a change.
// See `docs/box/sources.md`, "Writing a recipe".

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { runSourceCreate } from "../../../../src/cli/commands/source/create.js";
import { runSourceTest } from "../../../../src/cli/commands/source/test.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";
import { writeRecordSchema } from "../../../helpers/source-fixtures.js";

const RECIPE = `// Classes after today; the fingerprint leaves the view counter out.
import { createHash } from "node:crypto";
import { defineSource } from "beebox/sources";
import { z } from "beebox/schema";

export const description = "Upcoming classes";
export const usage = "Run by bbx source run";

defineSource({
  schema: "class",
  returns: "full-set",
  params: z.object({ url: z.string() }),
  async run(ctx) {
    const res = await ctx.fetch(ctx.params.url + "?after=" + ctx.now.slice(0, 10));
    if (!res.ok) return ctx.fail(res.failure);
    const classes = z.array(z.object({ id: z.string(), title: z.string(), views: z.number() })).parse(res.json());
    return ctx.ok(classes.map((c) => ({ id: c.id, data: { title: c.title }, fingerprint: createHash("sha256").update(c.title).digest("hex").slice(0, 8) })));
  },
});
`;

const URL_ = "https://studio.example/classes.json";

void test("a case states the recipe's time, and can require another case's fingerprints", async (t) => {
  const box = await makeTmpBox({ deps: true });
  t.teardown(() => box.cleanup());
  await writeRecordSchema(box.root, { name: "class", schema: { type: "object", required: ["title"], properties: { title: { type: "string" } } } });
  const trickDir = path.join(box.root, "src", "tricks", "scripts", "classes");
  await fs.mkdir(trickDir, { recursive: true });
  await fs.writeFile(path.join(trickDir, "index.ts"), RECIPE);
  t.check(await runSourceCreate(box.root, { name: "classes", options: { recipe: "classes", param: [`url=${URL_}`], every: "1d", retainAge: "90d" } }), 0);

  const writeCase = async (name: string, { classes, expect }: { classes: { id: string; title: string; views: number }[]; expect: Record<string, unknown> }) => {
    const dir = path.join(trickDir, "fixtures", name);
    await fs.mkdir(dir, { recursive: true });
    // Recorded for one day only: the case passes on any day because it states `now`.
    await fs.writeFile(path.join(dir, "responses.json"), JSON.stringify({ [`${URL_}?after=2026-03-01`]: { body: JSON.stringify(classes) } }));
    await fs.writeFile(path.join(dir, "expect.json"), JSON.stringify({ kind: "ok", ids: classes.map((c) => c.id), now: "2026-03-01T08:00:00.000Z", ...expect }));
  };
  await writeCase("a-first-read", { classes: [{ id: "wheel", title: "Wheel throwing", views: 10 }], expect: {} });
  // The counter moved and nothing else: the fingerprint is the same.
  await writeCase("b-counter-moved", { classes: [{ id: "wheel", title: "Wheel throwing", views: 11 }], expect: { sameFingerprintsAs: "a-first-read" } });
  // The title changed: a case that claims this is noise fails, and says which record.
  await writeCase("c-title-changed", { classes: [{ id: "wheel", title: "Wheel throwing II", views: 10 }], expect: { sameFingerprintsAs: "a-first-read" } });
  // No id in common: nothing was compared, which is not a pass.
  await writeCase("d-other-class", { classes: [{ id: "glaze", title: "Glazing", views: 1 }], expect: { sameFingerprintsAs: "a-first-read" } });

  // A case cannot vouch for itself, and a failure has no records to compare: neither passes silently.
  await writeCase("e-names-itself", { classes: [{ id: "wheel", title: "Wheel throwing", views: 10 }], expect: { sameFingerprintsAs: "e-names-itself" } });

  const lines: string[] = [];
  const { log } = console;
  console.log = (...args) => { lines.push(args.join(" ")); };
  try {
    t.check(await runSourceTest(box.root, { name: "classes" }), 1);
  } finally {
    console.log = log;
  }
  t.check(lines, [
    "pass a-first-read",
    "pass b-counter-moved",
    'FAIL c-title-changed: record wheel has fingerprint 48040bd7, and 5c8d805f in "a-first-read"',
    'FAIL d-other-class: no record id is in both this case and "a-first-read", so no fingerprint was compared',
    "FAIL e-names-itself: sameFingerprintsAs names this case itself",
  ]);
});
