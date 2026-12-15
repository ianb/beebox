// # Figure API
//
// The figure API compiles a figure card's `entry` source — a TypeScript file in
// the card's attach scope — into a runnable ES module. The frontend resolves the
// card's `entry` against the card path and passes the resolved box-relative path
// as `?path=`.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { makeTestServer, type TestServer } from "../../helpers/test-route-server.js";
import { writeFile, utimes, symlink, rm } from "node:fs/promises";
import { join, relative } from "node:path";
import { realpathSync } from "node:fs";
import { figureStarterSketch } from "../../../src/templates/builtins/starters.js";

// A p5 figure sketch: native-style, imports nothing (the harness provides p5),
// default-exports the (lib, mount, figure) => teardown factory.
const P5_SKETCH = `
export default function (p5, mount, figure) {
  const instance = new p5((p) => {
    p.setup = () => p.createCanvas(figure.params.size ?? 300, 300);
    p.draw = () => p.background(figure.data.bg ?? 200);
  }, mount);
  return () => instance.remove();
}
`;

// A dapple figure entry: TEA named exports + the default figure factory.
// The dapple import is TYPE-ONLY — the package resolves nowhere inside a
// box, and esbuild erases type-only imports without attempting resolution.
const DAPPLE_SKETCH = `
import type { AcceptsDecl } from "@ianb/dapple";

export const accepts = { time: "always", params: { speed: { type: "number", min: 0, max: 5, default: 1 } } };
export function init() { return { angle: 0 }; }
export function update(model, msg, u) {
  return msg.type === "tick" ? { angle: model.angle + 0.03 * u.params.speed } : model;
}
export function draw(d, model, p) {
  return [d.background("#0b0e17"), d.circle(200 + 90 * Math.cos(model.angle), 150 + 90 * Math.sin(model.angle), 12, { fill: "#7dd3fc" })];
}

export default (dapple, { mount, figure }) => dapple.mountFigure(mount, { initialParams: figure.params });
`;

// The same import as a VALUE import — the instructive failure case.
const VALUE_IMPORT_SKETCH = `
import { mountFigure } from "@ianb/dapple/browser";
export default () => { mountFigure; };
`;

// Seed a figure card with one sketch in its attach scope (a card's attach scope
// drops the type: `Demo.figure.card` owns `Demo.attach/`).
interface Sketch {
  name: string;
  source: string;
}

async function seedSketch(ctx: TestServer, { name, source }: Sketch) {
  await ctx.seed(`_content/inbox/${name}.figure.card`, "");
  await ctx.seed(`_content/inbox/${name}.attach/sketch.ts`, source);
}

// GET the compiled module for a box-relative source path (the raw payload).
function moduleFor(ctx: TestServer, rel: string) {
  return ctx.rawRequest({ method: "GET", url: `/api/figure/module.js?path=${rel}` });
}

// The status, type and body of a raw response.
function page(res: { statusCode: number; headers: Record<string, unknown>; payload: string }) {
  return { statusCode: res.statusCode, contentType: res.headers["content-type"], payload: res.payload };
}

// esbuild heads its output with the source path relative to the working directory,
// resolved through symlinks (the temp box lives under `/var`, really `/private/var`).
function sourcePath(ctx: TestServer, rel: string) {
  return relative(process.cwd(), join(realpathSync(ctx.boxRoot), rel));
}

async function compile(ctx: TestServer, sketch: Sketch) {
  const { name } = sketch;
  await seedSketch(ctx, sketch);
  return moduleFor(ctx, `_content/inbox/${name}.attach/sketch.ts`);
}

// ## Compiling a sketch
//
// A valid sketch in an attach scope compiles to a JavaScript module (not JSON),
// so we read the raw payload. The output is real JavaScript — the sketch body
// survives compilation — and is served as a module, not an error:
void test("A valid sketch in an attach scope compiles to a JavaScript module (not JSON),...", async (t) => {
  t.teardown(async () => {
    try {
      await ctx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const ctx = await makeTestServer();
  const res = await compile(ctx, { name: "Demo", source: P5_SKETCH });
  t.check(page(res), {
    statusCode: 200,
    contentType: "application/javascript",
    payload: `// ${sourcePath(ctx, "_content/inbox/Demo.attach/sketch.ts")}
function sketch_default(p5, mount, figure) {
  const instance = new p5((p) => {
    p.setup = () => p.createCanvas(figure.params.size ?? 300, 300);
    p.draw = () => p.background(figure.data.bg ?? 200);
  }, mount);
  return () => instance.remove();
}
export {
  sketch_default as default
};
`,
  });

  // A dapple entry type-imports `@ianb/dapple`, which is not
  // resolvable from a box directory. esbuild erases type-only imports at parse
  // without resolving them, so the compile succeeds and the output carries no bare
  // dapple specifier:

  const orbit = await compile(ctx, { name: "Orbit", source: DAPPLE_SKETCH });
  t.check(page(orbit), {
    statusCode: 200,
    contentType: "application/javascript",
    payload: `// ${sourcePath(ctx, "_content/inbox/Orbit.attach/sketch.ts")}
var accepts = { time: "always", params: { speed: { type: "number", min: 0, max: 5, default: 1 } } };
function init() {
  return { angle: 0 };
}
function update(model, msg, u) {
  return msg.type === "tick" ? { angle: model.angle + 0.03 * u.params.speed } : model;
}
function draw(d, model, p) {
  return [d.background("#0b0e17"), d.circle(200 + 90 * Math.cos(model.angle), 150 + 90 * Math.sin(model.angle), 12, { fill: "#7dd3fc" })];
}
var sketch_default = (dapple, { mount, figure }) => dapple.mountFigure(mount, { initialParams: figure.params });
export {
  accepts,
  sketch_default as default,
  draw,
  init,
  update
};
`,
  });

  // The instructions say `import type` ONLY. A sketch that value-imports the
  // package instead hits esbuild's resolve error (the package genuinely isn't
  // resolvable from a box), which arrives through the `figureError` channel and
  // names the module:

  const wrong = await compile(ctx, { name: "Wrong", source: VALUE_IMPORT_SKETCH });
  t.check(page(wrong), {
    statusCode: 200,
    contentType: "application/javascript",
    payload: `export const figureError = "Build failed with 1 error:\\n${sourcePath(ctx, "_content/inbox/Wrong.attach/sketch.ts")}:2:28: ERROR: Could not resolve \\"@ianb/dapple/browser\\"";
`,
  });

  // dapple's helper subpaths are the exception: the figure bundler maps
  // them (src/webapp/views/compiler/dapple-helpers.ts), so a figure may
  // import them as values and gets their code bundled in, no bare import left:

  const helpers = await compile(ctx, {
    name: "Helpers",
    source: `import { wave } from "@ianb/dapple/motion";
import { hash } from "@ianb/dapple/random";
import { oklch } from "@ianb/dapple/color";
export const shown = [wave(0.5, 2), hash(1), oklch([0.5, 0.1, 30])];
`,
  });
  const body = page(helpers).payload;
  t.check({ error: body.includes("figureError"), bareImport: body.includes("@ianb/dapple/"), bundledOklch: body.includes("oklch(") }, { error: false, bareImport: false, bundledOklch: true });

  // A syntax error does not 500 — it returns a module exporting `figureError`, which
  // the harness checks before treating `default` as the sketch factory:

  const broken = await compile(ctx, { name: "Broken", source: "export default function( {" });
  t.check(page(broken), {
    statusCode: 200,
    contentType: "application/javascript",
    payload: `export const figureError = "Build failed with 1 error:\\n${sourcePath(ctx, "_content/inbox/Broken.attach/sketch.ts")}:1:26: ERROR: Expected identifier but found end of file";
`,
  });
});

// ## An edit is never served stale — even same length, same mtime
//
// The figure route compiles with `cache: false`, so it always reflects current
// disk state. This is stronger than the compiler's mtime+size heuristic: here we
// pin mtime to a fixed instant AND keep the byte length identical across both
// writes, so mtime *and* size match — a state where the cache heuristic would
// serve the stale prior output — and prove the route still returns the new module.
void test("The figure route compiles with cache:", async (t) => {
  t.teardown(async () => {
    try {
      await ctx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const ctx = await makeTestServer();
  const rel = "_content/inbox/Cache.attach/sketch.ts";
  const abs = join(ctx.boxRoot, rel);
  const pinned = new Date(1577836800000); // fixed instant: identical mtimeMs on both writes
  // The distinguishing marker lives in a string LITERAL, not a comment — esbuild
  // strips comments, so a comment marker would never survive into the output.
  await ctx.seed("_content/inbox/Cache.figure.card", "");
  await ctx.seed(rel, "export default function (p5, mount, figure) { const marker = \"AAA\"; return () => marker; }");
  await utimes(abs, pinned, pinned);

  const first = await moduleFor(ctx, rel);
  const cacheModule = (marker: string) => ({
    statusCode: 200,
    contentType: "application/javascript",
    payload: `// ${sourcePath(ctx, rel)}
function sketch_default(p5, mount, figure) {
  const marker = "${marker}";
  return () => marker;
}
export {
  sketch_default as default
};
`,
  });
  t.check(page(first), cacheModule("AAA"));

  // Rewrite to a SAME-LENGTH marker and re-pin the same mtime (mtime and size both
  // unchanged) — the re-request still returns the NEW output, not the cached "AAA":

  await writeFile(abs, "export default function (p5, mount, figure) { const marker = \"BBB\"; return () => marker; }");
  await utimes(abs, pinned, pinned);

  const second = await moduleFor(ctx, rel);
  t.check(page(second), cacheModule("BBB"));
});

// ## A symlink escaping the box is refused without leaking the target
//
// A figure source path is contained to the box by string prefix, but stat/read/
// compile follow symlinks. A symlink inside an attach dir pointing at a file
// outside the box is rejected on the resolved real path — before any read — and the
// error body is the containment error and carries none of the target's contents:
void test("A figure source path is contained to the box by string prefix, but stat/read/...", async (t) => {
  t.teardown(async () => {
    try {
      await rm(secretPath, { force: true });
      await ctx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const ctx = await makeTestServer();
  const secretPath = join(ctx.boxRoot, "..", "OUTSIDE_SECRET.txt");
  await writeFile(secretPath, "TOPSECRET-DO-NOT-LEAK");
  // Seed a real sketch to create the attach dir, then plant an escaping symlink in it.
  await ctx.seed("_content/inbox/Evil.attach/real.ts", "export default () => {};");
  await symlink(secretPath, join(ctx.boxRoot, "_content/inbox/Evil.attach/escape.ts"));

  const res = await moduleFor(ctx, "_content/inbox/Evil.attach/escape.ts");
  t.check(page(res), {
    statusCode: 400,
    contentType: "application/json; charset=utf-8",
    payload: "{\"error\":\"Path outside box\"}",
  });

  // A dangling symlink (target absent) is a clean 404, not a 500:

  await symlink(
    join(ctx.boxRoot, "_content/inbox/Evil.attach/nonexistent-target.ts"),
    join(ctx.boxRoot, "_content/inbox/Evil.attach/broken.ts"),
  );
  t.check(page(await moduleFor(ctx, "_content/inbox/Evil.attach/broken.ts")), {
    statusCode: 404,
    contentType: "application/json; charset=utf-8",
    payload: "{\"error\":\"Source not found\"}",
  });
});

// ## Guard rails
//
// Each bad request is refused before any compile. A missing `?path` is a bad
// request; a path that escapes the box is refused (resolved against `root + sep`,
// so a sibling can't satisfy the check); the endpoint only compiles a `.ts`/`.tsx`
// source inside an attach scope — it is not a general code server for loose box
// files. A well-formed path to a source that doesn't exist is a 404, distinct
// from a compile error:
void test("Each bad request is refused before any compile.", async (t) => {
  t.teardown(async () => {
    try {
      await ctx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const ctx = await makeTestServer();
  await ctx.seed("_content/notes/loose.ts", "export default () => {};");
  const status = async (query: string) => (await ctx.request({ method: "GET", url: `/api/figure/module.js${query}` })).statusCode;

  t.check(await status(""), 400);

  t.check(await status("?path=../outside.ts"), 400);

  t.check(await status("?path=_content/notes/loose.ts"), 400);

  t.check(await status("?path=_content/inbox/Ghost.attach/missing.ts"), 404);
});

// ## The owning card is found by basename, not by filename
//
// A card filename carries its type — `Cube.figure.card` — while its attach scope
// drops it: `Cube.attach/`. So the owner of an attach scope is the card whose
// *basename* matches, and looking for a literal `Cube.card` finds nothing. That
// was the bug: every figure in every box was refused with "Attach scope has no
// owning card" while its card sat right beside the directory
// (`issues/closed/bugs/2026-09-05-figure-module-attach-scope-has-no-owning-card.md`).
void test("A card filename carries its type — Cube.figure.card — while its attach scope...", async (t) => {
  t.teardown(async () => {
    try {
      await ctx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const ctx = await makeTestServer();
  await ctx.seed("_content/figures/Cube.figure.card", "");
  await ctx.seed("_content/figures/Cube.attach/sketch.ts", "export default () => () => {};");
  t.check(page(await moduleFor(ctx, "_content/figures/Cube.attach/sketch.ts")), {
    statusCode: 200,
    contentType: "application/javascript",
    payload: `// ${sourcePath(ctx, "_content/figures/Cube.attach/sketch.ts")}
var sketch_default = () => () => {
};
export {
  sketch_default as default
};
`,
  });

  // A positional card — a bare `<type>.card`, "the ‹type› of this directory" — owns
  // `<type>.attach/` by the same rule.

  await ctx.seed("_content/figures/gallery.card", "");
  await ctx.seed("_content/figures/gallery.attach/sketch.ts", "export default () => () => {};");
  t.check(page(await moduleFor(ctx, "_content/figures/gallery.attach/sketch.ts")), {
    statusCode: 200,
    contentType: "application/javascript",
    payload: `// ${sourcePath(ctx, "_content/figures/gallery.attach/sketch.ts")}
var sketch_default = () => () => {
};
export {
  sketch_default as default
};
`,
  });

  // An attach-named directory is not enough: it must be the sibling attach scope of
  // an existing card. This prevents arbitrary box files from becoming compilable
  // modules merely by being placed under a `*.attach` directory:

  await ctx.seed("_content/inbox/Loose.attach/sketch.ts", "export default () => {};");
  const loose = await moduleFor(ctx, "_content/inbox/Loose.attach/sketch.ts");
  t.check(page(loose), {
    statusCode: 400,
    contentType: "application/json; charset=utf-8",
    payload: "{\"error\":\"Attach scope has no owning card\"}",
  });
});

// ## A dapple figure is type-checked first
//
// esbuild strips types, so the route checks a dapple figure's entry
// against dapple's figure contract before it compiles it, as `bbx figure
// run` does (`core/figure-sketch-check.ts`). The starter passes. A type error
// in a file the entry imports comes back through `figureError`, with the
// helper's line. A spelling dapple retired also sets `figureOutdated`,
// which the card shows as "This figure is being updated". Figures in other
// runtimes are not checked (the untyped sketches above compile).
const DAPPLE_CARD = "---\nruntime: dapple\nentry: attach/figure.ts\n---\n";

// A typed figure that passes the check; the tests below change one line of it.
const DAPPLE_FIGURE = `import type { AcceptsDecl, DeepReadonly, DrawTools, Msg, RootDrawing } from "@ianb/dapple";

export const accepts = { time: "always" } as const satisfies AcceptsDecl;
export function init(): number { return 0; }
export function update(m: DeepReadonly<number>, msg: Msg<typeof accepts>): number { return msg.type === "tick" ? m + 0.03 : m; }
export function draw(d: DrawTools<typeof accepts>, m: DeepReadonly<number>): RootDrawing {
  const orbit = 90;
  return [
    d.background("#0b0e17"),
    d.circle(200 + orbit * Math.cos(m), 150 + orbit * Math.sin(m), 12, { fill: "#7dd3fc" }),
  ];
}
export default (dapple, { mount, figure }) => dapple.mountFigure(mount, { initialParams: figure.params });
`;

/** Seed a dapple figure card with `source` as its entry; return the route's answer. */
async function seedDappleFigure(ctx: TestServer, figure: { name: string; source: string; manifest?: string }) {
  const { name, source, manifest } = figure;
  await ctx.seed(`_content/figures/${name}.figure.card`, DAPPLE_CARD);
  await ctx.seed(`_content/figures/${name}.attach/figure.ts`, source);
  if (manifest !== undefined) await ctx.seed(`_content/figures/${name}.attach/dapple.json`, manifest);
  return page(await moduleFor(ctx, `_content/figures/${name}.attach/figure.ts`));
}

void test("A dapple figure's entry is type-checked against the figure contract before it compiles", async (t) => {
  t.teardown(async () => {
    try {
      await ctx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const ctx = await makeTestServer();
  const seedFigure = async (name: string, source: string) => seedDappleFigure(ctx, { name, source });

  const starter = await seedFigure("Starter", figureStarterSketch("dapple"));
  t.check({ statusCode: starter.statusCode, compiled: starter.payload.startsWith("// ") }, { statusCode: 200, compiled: true });

  await ctx.seed("_content/figures/Helped.attach/radius.ts", "export function radius(): number {\n  const r: number = \"4\";\n  return r;\n}\n");
  const helped = await seedFigure("Helped", DAPPLE_FIGURE.replace("const orbit = 90;", "const orbit = radius();").replace("export const accepts", "import { radius } from \"./radius.js\";\n\nexport const accepts"));
  t.check(helped, {
    statusCode: 200,
    contentType: "application/javascript",
    payload: `export const figureError = ${JSON.stringify("_content/figures/Helped.attach/figure.ts: the figure does not type-check:\n_content/figures/Helped.attach/radius.ts:2:9 - error TS2322: Type 'string' is not assignable to type 'number'.")};\n`,
  });

  // Shared box code imported with `@/` resolves from the box root, as the bundler resolves it.
  await ctx.seed("src/lib/orbit.ts", "export function orbitOf(n: number): number {\n  return 80 + n;\n}\n");
  const shared = await seedFigure("Shared", DAPPLE_FIGURE.replace("const orbit = 90;", "const orbit = orbitOf(10);").replace("export const accepts", "import { orbitOf } from \"@/src/lib/orbit\";\n\nexport const accepts"));
  t.check({ statusCode: shared.statusCode, compiled: shared.payload.startsWith("// ") }, { statusCode: 200, compiled: true });

  const cached = await seedFigure("Cached", DAPPLE_FIGURE.replace("d.background(\"#0b0e17\"),", "d.background(\"#0b0e17\"),\n    d.cache(\"ring\", 10, 10, () => null),"));
  t.check(cached.payload.split("\n").filter((line) => line.startsWith("export const figureOutdated")), [
    `export const figureOutdated = ${JSON.stringify("d.cache was removed: use d.symbol({ key, width, height, deps }, body) and d.use(symbol, x, y) (dapple docs, draw-symbols)")};`,
  ]);
});

// ## A dapple figure's manifest rides along with its module
//
// `dapple.json` beside the entry is the figure's manifest. The route
// validates it with dapple's own check and sends the fields the mount reads
// (the description, the presentation defaults, the preferred renderer) as the
// `bbxFigureManifest` export. A figure without one is normal and gets none. An
// invalid manifest is a figure error carrying dapple's message, shown as a
// compile error is.
void test("A dapple figure's manifest is validated and its mount fields ride along", async (t) => {
  t.teardown(async () => {
    try {
      await ctx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const ctx = await makeTestServer();
  const lastLine = (res: { payload: string }) => res.payload.trimEnd().split("\n").at(-1);

  const described = await seedDappleFigure(ctx, {
    name: "Described",
    source: DAPPLE_FIGURE,
    manifest: JSON.stringify({ title: "Orbit", description: "A dot circles the center.", presentation: { panel: false }, renderers: { preferred: "svg", checked: [] }, inputVersion: 1, size: { width: 400, height: 300 } }),
  });
  t.check(lastLine(described), "export const bbxFigureManifest = {\"description\":\"A dot circles the center.\",\"presentation\":{\"panel\":false},\"renderers\":{\"preferred\":\"svg\"}};");

  const bare = await seedDappleFigure(ctx, { name: "Bare", source: DAPPLE_FIGURE });
  t.check(bare.payload.split("\n").filter((line) => line.includes("bbxFigureManifest")), []);

  const invalid = await seedDappleFigure(ctx, { name: "Invalid", source: DAPPLE_FIGURE, manifest: JSON.stringify({ description: "" }) });
  t.check(invalid.payload, `export const figureError = ${JSON.stringify("_content/figures/Invalid.attach/dapple.json: dapple: dapple.json: description must be nonempty text")};\n`);

  const broken = await seedDappleFigure(ctx, { name: "Broken", source: DAPPLE_FIGURE, manifest: "{ not json" });
  t.check(broken.payload, `export const figureError = ${JSON.stringify("_content/figures/Broken.attach/dapple.json: Expected property name or '}' in JSON at position 2 (line 1 column 3)")};\n`);

  // The manifest is held to the entry's constraints: a `dapple.json` that is a
  // symlink out of the figure's directory is refused, its target unread.
  await seedDappleFigure(ctx, { name: "Escaped", source: DAPPLE_FIGURE });
  await symlink(join(ctx.boxRoot, "_content/figures/Described.attach/dapple.json"), join(ctx.boxRoot, "_content/figures/Escaped.attach/dapple.json"));
  t.check(page(await moduleFor(ctx, "_content/figures/Escaped.attach/figure.ts")).payload, `export const figureError = ${JSON.stringify("_content/figures/Escaped.attach/dapple.json: the manifest must stay inside the figure")};\n`);
});
