// Bundles the CLI (src/cli/entry/run.ts) into dist/cli.mjs and its code-split
// dist/cli-<name>-<hash>.mjs chunks for fast cold starts — collapsing our
// ~hundreds of source modules into a few files removes the per-module ESM
// loader-hook overhead that dominates tsx startup, and splitting lets a run
// load only the command it names (src/cli/commands.ts).
//
// node_modules are externalized (`packages: "external"`): native addons can't
// be bundled, and loading deps from disk keeps their own __dirname / asset
// resolution intact.
//
// An external sourcemap (cli.mjs.map) gives real stack traces under
// `node --enable-source-maps` without slowing startup — node loads the map
// lazily, only when formatting an error.
//
// Every output is built into a temp dir and renamed into dist/ at the end, so
// a concurrent reader never sees a half-written file. That reader can be a
// `bbx` invocation (bin/bbx self-heals on staleness) or a test: the suite
// rebuilds the bundle mid-run (test/hub.e2e.test.ts) while other tests exec the
// CLI, which loads dist/exports/* and dist/view-widgets/* at runtime. When
// only cli.mjs was renamed, `view check` under that overlap failed on a
// partly written export.
import { build, type Plugin } from "esbuild";
import { createRequire } from "node:module";
import { buildPublicationWorker } from "./pub-worker.mjs";
import { buildPluginBundles } from "./plugins.ts";
import { CLI_CHUNK_PATTERN, prunableChunks, recordBuild, stagingOrder } from "./cli-chunks.ts";
import { copyFile, mkdir, readdir, rename, rm, stat, unlink } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";

const root = join(import.meta.dirname, "..", "..", "..", "..");
const distDir = join(root, "dist");
const tmpDir = join(distDir, `.build-${process.pid}`);

const requireFromRoot = createRequire(join(root, "package.json"));
const inlineDapple: Plugin = {
  name: "inline-dapple",
  setup(plugin) {
    plugin.onResolve({ filter: /^@ianb\/dapple(\/|$)/ }, (args) => ({ path: requireFromRoot.resolve(args.path) }));
  },
};

const t = process.hrtime.bigint();
await build({
  entryPoints: { cli: join(root, "src/cli/entry/run.ts") },
  // Every output is built under tmpDir with its dist/ path and basename, so the emitted
  // //# sourceMappingURL (relative, e.g. "cli.mjs.map") stays correct in dist/.
  outdir: tmpDir,
  outExtension: { ".js": ".mjs" },
  // Code-split: each command module the registry loads with import() becomes
  // its own chunk, and the npm packages only it imports load only with it
  // (src/cli/commands.ts). Chunks sit beside cli.mjs, so code that resolves
  // paths from import.meta.url sees the same directory depth.
  splitting: true,
  chunkNames: "cli-[name]-[hash]",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  packages: "external",
  // dapple is a private workspace package that exports TypeScript
  // source, so it cannot stay a bare import in an installed package: inline
  // it (its own npm dependencies stay external, declared by beebox).
  plugins: [inlineDapple],
  sourcemap: true,
  logLevel: "warning",
});

// Also build the public card-primitive layer (the `beebox/cards` export)
// to a single bundled dist/exports/cards.js. Box-local schema files import
// this specifier; it must be plain JS with no TS-source `.js` re-exports,
// because the CLI loads box schemas with Node's native type-stripping (under
// the dist/cli.mjs bundle) which does NOT remap `./schema.js` → `schema.ts`.
// Bundling collapses src/cards/{schema,frontmatter,lint-format,errors}.ts into
// one file, so there are no internal `.js` specifiers to resolve; zod/yaml stay
// external (resolved from node_modules at runtime). Outfile matches the tsc
// tree's emit path (dist/exports/cards.js), same pattern as schema/server below.
await build({
  entryPoints: [join(root, "src/exports/cards.ts")],
  outfile: join(tmpDir, "exports", "cards.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  packages: "external",
  sourcemap: true,
  logLevel: "warning",
});

// Also build the public schema-deps layer (the `beebox/schema` export):
// z and yaml helpers re-exported so a box's only dependency is beebox.
// zod/yaml stay external (resolved from beebox's node_modules at runtime).
// Outfile matches the tsc tree's emit path (dist/exports/schema.js) so the
// export map target is valid after EITHER build — same pattern as cards above.
await build({
  entryPoints: [join(root, "src/exports/schema.ts")],
  outfile: join(tmpDir, "exports", "schema.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  packages: "external",
  sourcemap: true,
  logLevel: "warning",
});

// The `beebox/triggers` export is types only (src/exports/triggers.ts), but
// the export map names dist/exports/triggers.js, so a runtime import of it
// (the release smoke test imports every public export) needs the empty
// module that the types compile to.
await build({
  entryPoints: [join(root, "src/exports/triggers.ts")],
  outfile: join(tmpDir, "exports", "triggers.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  packages: "external",
  logLevel: "warning",
});

// The `beebox/sources` export: `defineSource` and the recipe context, which a
// source recipe (a box trick) imports at runtime. zod stays external.
await build({
  entryPoints: [join(root, "src/exports/sources.ts")],
  outfile: join(tmpDir, "exports", "sources.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  packages: "external",
  sourcemap: true,
  logLevel: "warning",
});

// Also build the public server layer (the `beebox/server` export): the
// programmatic createServer/startServer entry for the hub and embedders. The
// graph is large (whole webapp) but it's the same graph already inside
// dist/cli.mjs; bundling it separately keeps the export side-effect-free.
// Same tsc-tree path alignment as schema above.
await build({
  entryPoints: [join(root, "src/exports/server.ts")],
  outfile: join(tmpDir, "exports", "server.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  jsx: "automatic",
  packages: "external",
  // The figure route loads dapple's sketch check; inline it as cli.mjs does.
  plugins: [inlineDapple],
  sourcemap: true,
  logLevel: "warning",
});

// Also build the public view-widgets layer (the `beebox/view-widgets`
// export) to dist/view-widgets/index.js. Box-authored views import this
// specifier for <CardLink>/<CardRef>/<Markdown>; `bbx view check` resolves it via the
// package `exports` map (the temp-dir node_modules/beebox symlink in
// src/cli/commands/view/command.ts), and wraps the rendered view in the bundle's
// NodeViewHostProvider. Only React (incl. its runtime entry points) stays
// external, so it shares the one instance react-dom/server uses — everything
// else this graph touches (tailwind-merge, clsx, the UI primitives it pulls
// in transitively via CardRef's <Badge>/<Text>) gets bundled in, because
// those aren't `beebox`'s own dependencies and a consuming box has no
// reason to have them installed (a released tarball proved this: `packages:
// "external"` here left `import "tailwind-merge"` unresolved for every
// external box — see the F1 release smoke test).
await build({
  entryPoints: [join(root, "src/frontend/src/exports/view-widgets.tsx")],
  outfile: join(tmpDir, "view-widgets", "index.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  jsx: "automatic",
  external: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
  // This bundle only renders on the server (a browser maps the specifier to
  // the app's own modules, webapp/views/compiler/compile.ts), where no
  // stylesheet applies. KaTeX's CSS (components/Markdown/math-render.ts) and
  // the fonts it names load as nothing.
  loader: { ".css": "empty" },
  sourcemap: true,
  logLevel: "warning",
});

// Ship the checked-in view-widgets type surface as the bundle's sibling
// index.d.ts (plus the exports-map `types` condition) so external boxes can
// typecheck their imports — the esbuild bundle itself emits no declarations.
await copyFile(
  join(root, "src/exports/view-widgets.d.ts"),
  join(tmpDir, "view-widgets", "index.d.ts"),
);

// Every plugin's `beebox/plugins/<name>` and `beebox/plugins/<name>/view`
// export (dist/plugins/<name>/{index,view}.js); see plugins.ts.
await buildPluginBundles({ root, outDir: tmpDir });

// Package the exact module Worker uploaded by server-managed publications.
await buildPublicationWorker(join(tmpDir, "pub-worker.js"));

// dapple's pure helper subpaths, one self-contained ES module each, for
// box figures in a packed install, where no dapple source ships
// (webapp/views/compiler/dapple-helpers.ts maps the names to these).
// helper-modules.ts imports nothing, so plain Node (no tsx) can load it by path.
const helperModules = join(dirname(requireFromRoot.resolve("@ianb/dapple")), "..", "core", "helper-modules.ts");
const { HELPERS }: { HELPERS: readonly string[] } = await import(pathToFileURL(helperModules).href);
for (const name of HELPERS) {
  await build({
    entryPoints: [requireFromRoot.resolve(`@ianb/dapple/${name}`)],
    outfile: join(tmpDir, "dapple", "helpers", `${name}.js`),
    bundle: true,
    platform: "neutral",
    format: "esm",
    target: "es2022",
    plugins: [inlineDapple],
    logLevel: "warning",
  });
}

// Move every staged file into dist/, maps first, so a file never references a
// not-yet-present map. rename() is atomic within the same filesystem.
// cli.mjs moves last, so it never names a chunk that is not yet in place.
const staged = stagingOrder(
  (await readdir(tmpDir, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => relative(tmpDir, join(entry.parentPath, entry.name))),
);
for (const relPath of staged) {
  await mkdir(dirname(join(distDir, relPath)), { recursive: true });
  await rename(join(tmpDir, relPath), join(distDir, relPath));
}
await rm(tmpDir, { recursive: true, force: true });

// Old chunks: each rebuild writes new hashed names, so prune what the last
// few builds did not write once it is an hour old (cli-chunks.ts).
const keptBuilds = await recordBuild(
  join(distDir, ".cli-builds.json"),
  staged.filter((relPath) => CLI_CHUNK_PATTERN.test(relPath)),
);
const distFiles = await Promise.all(
  (await readdir(distDir)).filter((name) => CLI_CHUNK_PATTERN.test(name)).map(async (name) => ({ name, mtimeMs: (await stat(join(distDir, name))).mtimeMs })),
);
for (const name of prunableChunks({ files: distFiles, keptBuilds, now: Date.now() })) {
  await unlink(join(distDir, name)).catch((e: unknown) => {
    // Another build pruned it first; nothing else can be wrong with an old chunk.
    if (!(e instanceof Error && "code" in e && e.code === "ENOENT")) throw e;
  });
}

const ms = Number(process.hrtime.bigint() - t) / 1e6;
process.stderr.write(`built dist/cli.mjs in ${ms | 0}ms\n`);
