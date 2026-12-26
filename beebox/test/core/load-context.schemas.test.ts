// # Box-Local Schemas: loading, hot-reload, and template scoping
//
// Boxes define their own card types under `src/schemas/*.ts` at the package
// root. Each file default-exports a frontmatter `cardSchema()`. `loadBoxSchemas`
// discovers them and they become first-class in the same parse/validate path as
// built-in ones. This file exercises card load/validate, hot-reload after
// invalidation, and owner-scoped templates; `test/schemas.native-resolution.test.ts`
// covers native resolution and stray-file detection.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, containing, str } from "@ianbicking/tap-check/check";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { z } from "zod";
import { makeTmpBox, type TmpBox } from "../helpers/test-helpers.js";
import { consoleLines } from "../helpers/console-lines.js";
import { loadBoxSchemas, createCardSchemaMap, invalidateBoxSchemas } from "../../src/schemas.js";
import { listSchemaLoadFailures } from "../../src/schema-load-status.js";
import { getTemplate } from "../../src/templates-registry.js";
import { buildLoadContext } from "../../src/core/load-context.js";
import { loadCardFromText, type LoadCardContext } from "../../src/core/card-io.js";

// shapeVersion 3: schemas live in `<box.root>/src/schemas/` and resolve
// `beebox/*` natively (deps:true symlinks node_modules/beebox at the engine).
async function makeSchemaBox() {
  return makeTmpBox({ deps: true });
}
async function writeSchema({ box, name, content }: { box: TmpBox; name: string; content: string }) {
  const p = path.join(box.root, "src/schemas", name);
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, content);
  return p;
}

// The field names a card schema's frontmatter object declares.
function fieldNames(schema: z.ZodType | undefined): string[] | undefined {
  return schema instanceof z.ZodObject ? Object.keys(schema.shape) : undefined;
}

// The registered trip template without its zod args schema, whose internals are not part of the contract.
function tripTemplate() {
  const registered = getTemplate("trip-template");
  return registered && { name: registered.name, description: registered.description, cardTypes: registered.cardTypes };
}

// Returns the error class name when a card fails to load, or "no-error".
async function loadErrorName({ content, source, ctx }: { content: string; source: string; ctx: LoadCardContext }) {
  try {
    await loadCardFromText({ content, source, ctx });
    return "no-error";
  } catch (e) {
    return e instanceof Error ? e.constructor.name : String(e);
  }
}

// A frontmatter card type: config in YAML + a markdown body. Box-local
// frontmatter schemas import the card primitives via the public
// `beebox/cards` specifier (resolved natively from the package root).
const WIDGET_SCHEMA = `import { body, cardSchema } from "beebox/cards";
import { z } from "beebox/schema";

export default cardSchema("widget", {
  fields: {
    status: z.enum(["new", "done"]).default("new"),
    size: z.number(),
    body: body(z.string()),
  },
  instructions: "# Widget Cards\\n\\nA box-local frontmatter card type.",
});
`;

const WIDGET_CARD = `---
size: 3
---
Hello widget body.
`;

// Same widget type, with an extra "color" field — used to prove an edit is
// picked up after invalidation.
const WIDGET_SCHEMA_V2 = WIDGET_SCHEMA.replace(
  "size: z.number(),",
  "size: z.number(), color: z.string().optional(),",
);

// A syntactically broken schema (truncated mid-call) — used to prove
// keep-last-good: a bad save must not blank a working type.
const WIDGET_SCHEMA_BROKEN = `import { cardSchema } from "beebox/cards";
export default cardSchema(`;

// A box-local schema that also exports a `template` (for `bbx create`), plus a
// variant without one — used to prove owner-scoped template (de)registration.
const TRIP_WITH_TEMPLATE = `import { cardSchema } from "beebox/cards";
import { z } from "beebox/schema";

export const template = {
  name: "trip-template",
  description: "A trip",
  argsSchema: z.object({ dest: z.string() }),
  generate: (args) => "---\\ndest: " + args.dest + "\\n---\\n",
  cardTypes: ["trip"],
};

export default cardSchema("trip", { fields: { dest: z.string() } });
`;

const TRIP_NO_TEMPLATE = `import { cardSchema } from "beebox/cards";
import { z } from "beebox/schema";

export default cardSchema("trip", { fields: { dest: z.string() } });
`;

// ## Loading discovers box frontmatter schemas
void test("Loading discovers box frontmatter schemas", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeSchemaBox();
  await writeSchema({ box: box, name: "widget.ts", content: WIDGET_SCHEMA });

  const loaded = await loadBoxSchemas(box.root);
  t.check(loaded.cardSchemas.map((s) => s.type), ["widget"]);

  // ## Box frontmatter cards load and validate
  //
  // `buildLoadContext` merges box frontmatter schemas into the same map built-in cards use, so a
  // `widget` card parses as the new format with its YAML fields and markdown body:

  const ctx = await buildLoadContext(box.root);
  const card = await loadCardFromText({ content: WIDGET_CARD, source: "My.widget.card", ctx });
  t.check({ kind: card.kind, type: card.schema.type, fields: card.fields }, {
    kind: "frontmatter",
    type: "widget",
    fields: { type: "widget", status: "new", size: 3, body: "Hello widget body.\n" },
  });

  // Validation rejects a malformed card — `size` must be a number:

  const bad = "---\nsize: not-a-number\n---\n";
  t.check(await loadErrorName({ content: bad, source: "X.widget.card", ctx: ctx }), "CardIOError");

  // ## The box type is a first-class entry in the card-schema map
  //
  // `createCardSchemaMap(boxRoot)` includes box frontmatter types alongside the built-ins:

  const map = await createCardSchemaMap(box.root);
  t.check([...map.keys()], containing(["widget"]));
});

// ## Edits hot-reload after invalidation (content-hash cache-bust)
//
// A long-lived server caches the assembled schema set (and Node permanently caches
// `import()` by URL), so an on-disk edit is invisible until `invalidateBoxSchemas`
// drops the cache. The next load content-hash-busts the changed file and sees it.
void test("A long-lived server caches the assembled schema set (and Node permanently cac...", async (t) => {
  t.teardown(async () => {
    try {
      await rbox.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const rbox = await makeSchemaBox();
  const wpath = await writeSchema({ box: rbox, name: "widget.ts", content: WIDGET_SCHEMA });
  const v1 = await loadBoxSchemas(rbox.root);
  t.check(fieldNames(v1.cardSchemas[0]?.frontmatterSchema), [
    "type",
    "title",
    "status",
    "size",
    "contains",
    "contains-evidence",
    "todos",
    "symbol",
    "prominence",
    "theme",
  ]);

  await fs.writeFile(wpath, WIDGET_SCHEMA_V2);

  // Without invalidation: the cached set is returned — edit not yet visible.
  const stale = await loadBoxSchemas(rbox.root);
  t.check(fieldNames(stale.cardSchemas[0]?.frontmatterSchema), [
    "type",
    "title",
    "status",
    "size",
    "contains",
    "contains-evidence",
    "todos",
    "symbol",
    "prominence",
    "theme",
  ]);

  // After invalidation: the changed file is re-imported, edit visible.
  invalidateBoxSchemas(rbox.root);
  const fresh = await loadBoxSchemas(rbox.root);
  t.check(fieldNames(fresh.cardSchemas[0]?.frontmatterSchema), [
    "type",
    "title",
    "status",
    "size",
    "color",
    "contains",
    "contains-evidence",
    "todos",
    "symbol",
    "prominence",
    "theme",
  ]);

  // ## Keep-last-good: a broken save doesn't blank a working type
  //
  // If a re-import fails (an incomplete mid-edit save), the loader keeps the file's
  // last good schema rather than dropping the type. A real deletion does drop it.

  await fs.writeFile(wpath, WIDGET_SCHEMA_BROKEN);
  invalidateBoxSchemas(rbox.root);
  const warnings = consoleLines(t, "warn");
  const kept = await loadBoxSchemas(rbox.root);
  // The server log names the schema file and the compile error:
  t.check(warnings(), [str`Warning: failed to load box schema widget.ts: Transform failed with 1 error:
${any(String)}:2:26: ERROR: Unexpected end of file`]);
  t.check(kept.cardSchemas.map(s => s.type), ["widget"]);

  await fs.rm(wpath);
  invalidateBoxSchemas(rbox.root);
  const dropped = await loadBoxSchemas(rbox.root);
  t.check(dropped.cardSchemas.map(s => s.type), []);
});

// ## Templates are owner-scoped across boxes
//
// The template registry is process-global, but registrations are tagged by box.
// Two boxes can register the same-named template; one box dropping its copy on
// reload must not remove the other's, and only when the last owner drops it does
// the name disappear.
void test("The template registry is process-global, but registrations are tagged by box.", async (t) => {
  t.teardown(async () => {
    try {
      await boxA.cleanup();
      await boxB.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const boxA = await makeSchemaBox();
  const boxB = await makeSchemaBox();
  await writeSchema({ box: boxA, name: "trip.ts", content: TRIP_WITH_TEMPLATE });
  await writeSchema({ box: boxB, name: "trip.ts", content: TRIP_WITH_TEMPLATE });
  await loadBoxSchemas(boxA.root);
  await loadBoxSchemas(boxB.root);
  t.check(tripTemplate(), { name: "trip-template", description: "A trip", cardTypes: ["trip"] });

  // boxA drops its template (reload without it); boxB still owns it.
  await writeSchema({ box: boxA, name: "trip.ts", content: TRIP_NO_TEMPLATE });
  invalidateBoxSchemas(boxA.root);
  await loadBoxSchemas(boxA.root);
  t.check(tripTemplate(), { name: "trip-template", description: "A trip", cardTypes: ["trip"] });

  // boxB drops it too — now the name is gone.
  await writeSchema({ box: boxB, name: "trip.ts", content: TRIP_NO_TEMPLATE });
  invalidateBoxSchemas(boxB.root);
  await loadBoxSchemas(boxB.root);
  t.check(tripTemplate(), undefined);

  // Deleting a box's last schema file (so the dir scan is empty) must drop its
  // templates too, not just its card types:

  await writeSchema({ box: boxA, name: "trip.ts", content: TRIP_WITH_TEMPLATE });
  invalidateBoxSchemas(boxA.root);
  await loadBoxSchemas(boxA.root);
  t.check(tripTemplate(), { name: "trip-template", description: "A trip", cardTypes: ["trip"] });

  await fs.rm(path.join(boxA.root, "src/schemas", "trip.ts"));
  invalidateBoxSchemas(boxA.root);
  const after = await loadBoxSchemas(boxA.root);
  t.check([after.cardSchemas.map(s => s.type), tripTemplate()], [[], undefined]);
});

// ## A schemas directory that cannot be read keeps what was loaded
//
// Only a missing directory means the box has no schemas. A file in the
// directory's place makes the listing fail (ENOTDIR), as a permission or disk
// error would. The failure is on record until the directory can be read again.
void test("A schemas directory that cannot be read keeps the loaded schemas and templates", async (t) => {
  const box = await makeSchemaBox();
  t.teardown(() => box.cleanup());
  await writeSchema({ box, name: "trip.ts", content: TRIP_WITH_TEMPLATE });
  const state = async () => {
    invalidateBoxSchemas(box.root);
    const types = (await loadBoxSchemas(box.root)).cardSchemas.map((s) => s.type);
    return { types, template: tripTemplate()?.name, failed: listSchemaLoadFailures(box.root).map((f) => f.file) };
  };
  const loaded = { types: ["trip"], template: "trip-template", failed: [] };
  t.check(await state(), loaded);

  const dir = path.join(box.root, "src/schemas");
  await fs.rename(dir, `${dir}-aside`);
  await fs.writeFile(dir, "");
  const warnings = consoleLines(t, "warn");
  const result = await state();
  t.check({ result, warnings: warnings() }, { result: { ...loaded, failed: ["src/schemas"] }, warnings: [str`Warning: could not read box schemas dir ${any(String)}; keeping the box schemas already loaded`] });

  await fs.rm(dir);
  await fs.rename(`${dir}-aside`, dir);
  t.check(await state(), loaded);
});
