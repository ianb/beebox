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
import { dirname, join, relative } from "node:path";
import { realpathSync } from "node:fs";
import { figureStarterSketch } from "../../../src/templates/builtins/starters.js";
import { stillsFingerprint } from "../../../src/core/figure-stills-cache.js";
import { bundleView } from "../../../src/webapp/views/compiler/compile.js";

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

// A canvas-loop figure entry: TEA named exports + the default figure factory.
// The canvas-loop import is TYPE-ONLY — the package resolves nowhere inside a
// box, and esbuild erases type-only imports without attempting resolution.
const CANVAS_LOOP_SKETCH = `
import type { Msg, View } from "@ianbicking/canvas-loop";

export const params = { speed: { type: "number", min: 0, max: 5, default: 1 } };
export function init() { return { angle: 0 }; }
export function update(model, msg, u) {
  return msg.type === "tick" ? { angle: model.angle + 0.03 * u.params.speed } : model;
}
export function draw(v, model, p) {
  return [v.background("#0b0e17"), v.circle(200 + 90 * Math.cos(model.angle), 150 + 90 * Math.sin(model.angle), 12, { fill: "#7dd3fc" })];
}

export default (cl, { mount, figure }) =>
  cl.mountSketch(mount, { module: { params, init, update, draw }, initialParams: figure.params });
`;

// The same import as a VALUE import — the instructive failure case.
const VALUE_IMPORT_SKETCH = `
import { mountSketch } from "@ianbicking/canvas-loop/browser";
export default () => { mountSketch; };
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

  // A canvas-loop entry type-imports `@ianbicking/canvas-loop`, which is not
  // resolvable from a box directory. esbuild erases type-only imports at parse
  // without resolving them, so the compile succeeds and the output carries no bare
  // canvas-loop specifier:

  const orbit = await compile(ctx, { name: "Orbit", source: CANVAS_LOOP_SKETCH });
  t.check(page(orbit), {
    statusCode: 200,
    contentType: "application/javascript",
    payload: `// ${sourcePath(ctx, "_content/inbox/Orbit.attach/sketch.ts")}
var params = { speed: { type: "number", min: 0, max: 5, default: 1 } };
function init() {
  return { angle: 0 };
}
function update(model, msg, u) {
  return msg.type === "tick" ? { angle: model.angle + 0.03 * u.params.speed } : model;
}
function draw(v, model, p) {
  return [v.background("#0b0e17"), v.circle(200 + 90 * Math.cos(model.angle), 150 + 90 * Math.sin(model.angle), 12, { fill: "#7dd3fc" })];
}
var sketch_default = (cl, { mount, figure }) => cl.mountSketch(mount, { module: { params, init, update, draw }, initialParams: figure.params });
export {
  sketch_default as default,
  draw,
  init,
  params,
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
    payload: `export const figureError = "Build failed with 1 error:\\n${sourcePath(ctx, "_content/inbox/Wrong.attach/sketch.ts")}:2:28: ERROR: Could not resolve \\"@ianbicking/canvas-loop/browser\\"";
`,
  });

  // canvas-loop's helper subpaths are the exception: the figure bundler maps
  // them (src/webapp/views/compiler/canvas-loop-helpers.ts), so a figure may
  // import them as values and gets their code bundled in, no bare import left:

  const helpers = await compile(ctx, {
    name: "Helpers",
    source: `import { wave } from "@ianbicking/canvas-loop/motion";
import { hash } from "@ianbicking/canvas-loop/random";
import { oklch } from "@ianbicking/canvas-loop/color";
export const shown = [wave(0.5, 2), hash(1), oklch([0.5, 0.1, 30])];
`,
  });
  const body = page(helpers).payload;
  t.check({ error: body.includes("figureError"), bareImport: body.includes("@ianbicking/canvas-loop/"), bundledOklch: body.includes("oklch(") }, { error: false, bareImport: false, bundledOklch: true });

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

// ## A canvas-loop figure is type-checked first
//
// esbuild strips types, so the route checks a canvas-loop figure's entry
// against canvas-loop's sketch contract before it compiles it, as `bbx figure
// run` does (`core/figure-sketch-check.ts`). The starter passes. A type error
// in a file the entry imports comes back through `figureError`, with the
// helper's line. A call the scene API removed also sets `figureOutdated`,
// which the card shows as "This figure is being updated". Figures in other
// runtimes are not checked (the untyped sketches above compile).
const CANVAS_LOOP_CARD = "---\nruntime: canvas-loop\nentry: attach/sketch.ts\n---\n";

void test("A canvas-loop figure's entry is type-checked against the sketch contract before it compiles", async (t) => {
  t.teardown(async () => {
    try {
      await ctx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const ctx = await makeTestServer();
  const seedFigure = async (name: string, source: string) => {
    await ctx.seed(`_content/figures/${name}.figure.card`, CANVAS_LOOP_CARD);
    await ctx.seed(`_content/figures/${name}.attach/sketch.ts`, source);
    return page(await moduleFor(ctx, `_content/figures/${name}.attach/sketch.ts`));
  };

  const starter = await seedFigure("Starter", figureStarterSketch("canvas-loop"));
  t.check({ statusCode: starter.statusCode, compiled: starter.payload.startsWith("// ") }, { statusCode: 200, compiled: true });

  await ctx.seed("_content/figures/Helped.attach/radius.ts", "export function radius(): number {\n  const r: number = \"4\";\n  return r;\n}\n");
  const helped = await seedFigure("Helped", figureStarterSketch("canvas-loop").replace("const orbit = 90;", "const orbit = radius();").replace("export const params", "import { radius } from \"./radius.js\";\n\nexport const params"));
  t.check(helped, {
    statusCode: 200,
    contentType: "application/javascript",
    payload: `export const figureError = ${JSON.stringify("_content/figures/Helped.attach/sketch.ts: the sketch does not type-check:\n_content/figures/Helped.attach/radius.ts:2:9 - error TS2322: Type 'string' is not assignable to type 'number'.")};\n`,
  });

  // Shared box code imported with `@/` resolves from the box root, as the bundler resolves it.
  await ctx.seed("src/lib/orbit.ts", "export function orbitOf(n: number): number {\n  return 80 + n;\n}\n");
  const shared = await seedFigure("Shared", figureStarterSketch("canvas-loop").replace("const orbit = 90;", "const orbit = orbitOf(10);").replace("export const params", "import { orbitOf } from \"@/src/lib/orbit\";\n\nexport const params"));
  t.check({ statusCode: shared.statusCode, compiled: shared.payload.startsWith("// ") }, { statusCode: 200, compiled: true });

  const cached = await seedFigure("Cached", figureStarterSketch("canvas-loop").replace("v.background(\"#0b0e17\"),", "v.background(\"#0b0e17\"),\n    v.cache(\"ring\", 10, 10, () => null),"));
  t.check(cached.payload.split("\n").filter((line) => line.startsWith("export const figureOutdated")), [
    `export const figureOutdated = ${JSON.stringify("v.cache was removed: use v.picture({ key, width, height, deps }, body) and v.place(picture, x, y) (canvas-loop docs, draw-pictures)")};`,
  ]);
});

// ## Still images
//
// plan:canvas-loop-tiles, Track 3. With a stills set published for exactly the
// bytes the route compiled, the module exports each still's tile directory as
// `"bbx:stills"`; without one it exports nothing extra. The set here is keyed
// by the Node compile `bbx figure stills` makes, so the test also shows the
// two compiles agree.
void test("A module carries bbx:stills only when a set is published for its compile", async (t) => {
  const ctx = await makeTestServer();
  t.teardown(() => ctx.cleanup());
  const rel = "_content/inbox/Ground.attach/sketch.ts";
  await seedSketch(ctx, { name: "Ground", source: CANVAS_LOOP_SKETCH });
  const importModule = async (payload: string): Promise<Record<string, unknown>> => import(`data:text/javascript,${encodeURIComponent(payload)}`);

  const before = await importModule((await moduleFor(ctx, rel)).payload);
  t.check(Object.keys(before).toSorted(), ["default", "draw", "init", "params", "update"]);

  const entry = join(realpathSync(ctx.boxRoot), rel);
  const { sources } = await bundleView(entry, { target: "node", cache: false, outfile: join(dirname(entry), "entry.mjs"), images: true });
  const fp = stillsFingerprint(sources);
  await ctx.seed(`_tmp/figure-stills/${fp}/manifest.json`, JSON.stringify({ format: 2, stills: { ground: { built: true, width: 8, height: 8, scale: 2, tile: 512, levels: 1, dir: "ground" }, veil: { built: false, why: "transparent" } } }));
  const after = await importModule((await moduleFor(ctx, rel)).payload);
  t.check(after["bbx:stills"], { ground: `_tmp/figure-stills/${fp}/ground/` });

  // An edit to the sketch is a new fingerprint: the old set is not named.
  await ctx.seed(rel, `${CANVAS_LOOP_SKETCH}\n// edited\n`);
  t.check((await importModule((await moduleFor(ctx, rel)).payload))["bbx:stills"], undefined);
});
