#!/usr/bin/env tsx
/**
 * The plan's first hard gate (Track F, "Implementation order" item 5 in
 * `plan:boxes-as-packages-v2`): "a fresh external v2 box, scaffolded
 * in a temp dir against the tarball, must import every public export,
 * typecheck, pass `bbx validate`, and serve its `content/` — before any hub,
 * fleet, or migration work proceeds."
 *
 * Runs entirely OUTSIDE this repo (a temp dir under `os.tmpdir()`), with zero
 * monorepo context: no workspace `pnpm-workspace.yaml`, no hoisted
 * `node_modules`, nothing but the released tarball. This is deliberately the
 * SAME sequence a stranger's README would document — see the printed
 * "Stranger sequence" block at the end, which is the authoritative source for
 * what that doc should say (chicken-and-egg: `bbx engine init` needs a `bbx` binary,
 * but a `bbx` binary needs a `package.json` `bbx engine init` hasn't written yet —
 * `pnpm dlx` breaks the cycle by running the tarball's `bbx` from a disposable
 * install, then a real `pnpm install` resolves the dependency `bbx engine init`
 * wrote and replaces the dev-convenience `node_modules/beebox` symlink
 * `scaffoldPackageRoot` created — see that function's doc in
 * `src/core/box/package.ts`).
 *
 * Quiet on success (one summary line per step); full stdout+stderr from any
 * failed step surfaces immediately and the script exits nonzero.
 */

import { execa } from "execa";
import { cp, mkdtemp, mkdir, writeFile, rm, readdir, stat } from "node:fs/promises";
import { removeTempCwdTranscripts } from "../core/chat/session/transcript-paths.js";
import * as os from "node:os";
import * as path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { PACKAGE_ROOT } from "../lib/package-root.js";
import { BOX_BUILT_DEPENDENCIES } from "../core/box/package.js";
import { isRecord } from "../shared/is-record.js";
import { invariant } from "../shared/invariant.js";
import { fileExists } from "../lib/file-exists.js";
import { BOX_PACKAGE_DOCS } from "../core/docs-gen/shared.js";

/** A gate step (command or assertion) failed. `label` names the step;
 *  `detail` carries the full diagnostic (command line, stdout/stderr, or
 *  assertion context) — kept out of `message` so this satisfies the
 *  no-literal/template-error-message lint rule the same way
 *  `src/core/box/package.ts`'s `BoxPackageConflictError` does (string
 *  concatenation, not a template literal, at the throw site). */
class SmokeStepError extends Error {
  readonly label: string;
  readonly detail: string;
  constructor(label: string, detail: string) {
    super("A release smoke-test step failed: " + label);
    this.name = "SmokeStepError";
    this.label = label;
    this.detail = detail;
  }
}

/** No `dist-release/*.tgz` to smoke-test — `pnpm release` hasn't run. */
class PackageDocsMissingError extends Error {
  constructor(relPath: string) {
    super("package docs missing from the installed tarball: " + relPath);
    this.name = "PackageDocsMissingError";
  }
}

class NoTarballError extends Error {
  readonly dir: string;
  constructor(dir: string) {
    super("No release tarball found — run `pnpm release` first.");
    this.name = "NoTarballError";
    this.dir = dir;
  }
}

interface RunSpec {
  file: string;
  args: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
}

/** The environment a stranger's shell would have: `pnpm run smoke` injects
 *  `npm_config_*` / `npm_*` / `pnpm_config_*` from THIS package's config into
 *  its children, and a child `pnpm install` in the box reads them as its own
 *  config (an empty `npm_config_frozen_lockfile`, `node_linker=hoisted`, the
 *  reporter, …) — the box install then fails, silently, in a way it never
 *  does from a plain terminal. Strip them. */
function strangerEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(npm_|pnpm_config_|pnpm_script_src_dir$)/i.test(k)) continue;
    env[k] = v;
  }
  return env;
}

/** Run one gate step, timing it and throwing with full output on failure. */
async function step(label: string, spec: RunSpec): Promise<void> {
  const t0 = process.hrtime.bigint();
  const result = await execa(spec.file, spec.args, {
    cwd: spec.cwd,
    env: spec.env ?? strangerEnv(),
    extendEnv: false,
    reject: false,
    all: true,
  });
  if (result.exitCode !== 0) {
    const command = spec.file + " " + spec.args.join(" ");
    // A spawn failure or signal death leaves `all` empty — say what happened.
    const why = `exit ${String(result.exitCode)}${result.signal ? ` (${result.signal})` : ""}: ${result.shortMessage}`;
    throw new SmokeStepError(label, `${command}\n${why}\n${result.all}`);
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  process.stderr.write("[smoke] ok: " + label + " (" + (ms / 1000).toFixed(1) + "s)\n");
}

/** Find the most recently built tarball in `dist-release/`. */
async function findTarball(): Promise<string> {
  const dir = path.join(PACKAGE_ROOT, "dist-release");
  let entries: string[];
  try {
    entries = (await readdir(dir)).filter((f) => f.endsWith(".tgz"));
  } catch (_e) {
    entries = [];
  }
  if (entries.length === 0) {
    throw new NoTarballError(dir);
  }
  const withTimes = await Promise.all(
    entries.map(async (f) => ({ f, mtime: (await stat(path.join(dir, f))).mtimeMs }))
  );
  withTimes.sort((a, b) => b.mtime - a.mtime);
  const newest = withTimes[0];
  invariant(newest !== undefined, "findTarball: entries is non-empty but withTimes[0] is undefined");
  return path.join(dir, newest.f);
}

/** The `beebox` package's own exports map — every key here is a public
 *  export the gate must prove importable, except the non-JS tsconfig entry.
 *  A wildcard key (`./plugins/*` and its `/view` form) expands to each plugin
 *  directory the installed package ships (imported literally, `*` names no
 *  module). The map promises a `plugin` and a `view` module for each, so a
 *  plugin missing either fails the import. */
async function publicExportSpecifiers(boxDir: string): Promise<string[]> {
  const raw: unknown = await import(path.join(PACKAGE_ROOT, "package.json"), { with: { type: "json" } });
  const rawDefault = isRecord(raw) ? raw["default"] : undefined;
  const exportsMap = isRecord(rawDefault) && isRecord(rawDefault["exports"]) ? rawDefault["exports"] : {};
  const pluginsDir = path.join(boxDir, "node_modules", "beebox", "dist", "plugins");
  const plugins = (await readdir(pluginsDir)).toSorted();
  invariant(plugins.length > 0, "the installed package ships no plugins under " + pluginsDir);
  return Object.keys(exportsMap)
    .filter((key) => key !== "./tsconfig.base.json")
    .flatMap((key) => (key.includes("*") ? plugins.map((name) => key.replace("*", name)) : [key]))
    .map((key) => (key === "." ? "beebox" : "beebox" + key.slice(1)));
}

const WIDGET_SCHEMA = `import { body, cardSchema } from "beebox/cards";
import { z } from "beebox/schema";

export default cardSchema("widget", {
  fields: { size: z.number(), body: body(z.string()) },
});
`;

// Deliberately exercises BOTH externalized runtime seams a real box hits:
// JSX (react/jsx-runtime must resolve at the box root — react is a direct
// scaffold dependency for exactly this) and the beebox/view-widgets
// import (typechecked via the shipped index.d.ts, resolved at render time
// via the exports map). A cross-model review caught that the original
// trivial view exercised neither.
const WIDGET_VIEW = `import { CardLink } from "beebox/view-widgets";

export const name = "Widget";
export const description = "Trivial smoke-test view.";
export const dependencies: string[] = [];
export const modes = ["page"];
export const rendersCardTypes = ["widget"];

export default function Widget({ boxSlug }: { boxSlug: string }) {
  return (
    <div>
      Widget view for {boxSlug} <CardLink cardRef="/_content/inbox">inbox</CardLink>
    </div>
  );
}
`;

interface WaitForStatusArgs {
  url: string;
  expectStatus: number;
  timeoutMs: number;
  headers?: Record<string, string>;
}

/** Poll a URL until it returns the expected status or the timeout elapses. */
async function waitForStatus(args: WaitForStatusArgs): Promise<Response> {
  const deadline = Date.now() + args.timeoutMs;
  let lastDetail = "no attempt succeeded";
  while (Date.now() < deadline) {
    try {
      const response = await fetch(args.url, args.headers ? { headers: args.headers } : {});
      if (response.status === args.expectStatus) return response;
      lastDetail = args.url + " returned " + String(response.status);
    } catch (e) {
      lastDetail = args.url + " errored: " + String(e);
    }
    await sleep(200);
  }
  throw new SmokeStepError("waitForStatus(" + args.url + ")", lastDetail);
}

async function scaffold(args: { tarball: string; boxDir: string }): Promise<void> {
  // Step 1: scaffold via a disposable `pnpm dlx` install of the tarball —
  // this is the ONLY way to get a `bbx` binary before `bbx engine init` has written a
  // package.json for a real install to resolve against.
  await step("pnpm dlx <tarball> bbx engine init . (scaffold)", {
    file: "pnpm",
    args: [
      "dlx",
      ...BOX_BUILT_DEPENDENCIES.map((d) => "--allow-build=" + d),
      "--package",
      args.tarball,
      "bbx",
      "init",
      ".",
    ],
    cwd: args.boxDir,
    env: { ...strangerEnv(), BBX_INIT_BEEBOX_SPEC: "file:" + args.tarball },
  });

  // Step 2: the real install — resolves the `file:<tarball>` dependency
  // `bbx engine init` wrote and replaces the scaffold's dev-convenience symlink.
  // --ignore-workspace: a pnpm-workspace.yaml above the box (one sat in the shared temp directory) makes
  // pnpm install that workspace instead, with exit status 0. The second step proves the box got its own install.
  await step("pnpm install (real, replaces the scaffold symlink)", { file: "pnpm", args: ["install", "--ignore-workspace"], cwd: args.boxDir });
  await step("the install put beebox in the box's own store", { file: "node", args: ["-e", "const fs = require('fs'); process.exit(fs.realpathSync('node_modules/beebox').startsWith(fs.realpathSync('node_modules/.pnpm')) ? 0 : 1)"], cwd: args.boxDir });
}

/**
 * The agent guide points every agent at `node_modules/beebox/box-docs/`; a
 * tarball that dropped the directory (a `files` allowlist regression) would
 * leave those pointers dangling on a read-only install, where nothing can
 * rewrite them. Assert the index and one card doc made it into the pack.
 */
async function packageDocsShipped(boxDir: string): Promise<void> {
  const dir = path.join(boxDir, BOX_PACKAGE_DOCS);
  for (const file of ["README.md", "bbx-commands.md", "card-doc.md", ".hash"]) {
    const p = path.join(dir, file);
    if (!(await fileExists(p))) {
      throw new PackageDocsMissingError(path.relative(boxDir, p));
    }
  }
  process.stderr.write("[smoke] ok: package docs shipped (" + BOX_PACKAGE_DOCS + ")\n");
}

async function importEveryPublicExport(boxDir: string): Promise<void> {
  const specifiers = await publicExportSpecifiers(boxDir);
  const importScript = specifiers.map((s) => "await import(" + JSON.stringify(s) + ");").join("\n");
  const scriptPath = path.join(boxDir, "_smoke-imports.mjs");
  await writeFile(scriptPath, importScript);
  try {
    await step("import every public export (" + specifiers.join(", ") + ")", {
      file: "node",
      args: ["--disable-warning=DEP0040", "_smoke-imports.mjs"],
      cwd: boxDir,
    });
  } finally {
    await rm(scriptPath, { force: true });
  }
}

async function typecheck(boxDir: string): Promise<void> {
  // Something real to typecheck — a trivial schema + view in src/.
  await mkdir(path.join(boxDir, "src/schemas"), { recursive: true });
  await mkdir(path.join(boxDir, "src/views"), { recursive: true });
  await writeFile(path.join(boxDir, "src/schemas/widget.ts"), WIDGET_SCHEMA);
  await writeFile(path.join(boxDir, "src/views/widget.tsx"), WIDGET_VIEW);

  await step("pnpm exec tsc (box tsconfig extends beebox/tsconfig.base.json)", {
    file: "node_modules/.bin/tsc",
    args: ["-p", "."],
    cwd: boxDir,
  });
}

async function validate(boxDir: string): Promise<void> {
  // v3 (one-root) box: `node_modules/` lives at the box root itself, so the
  // bbx binary is a direct child of the cwd we run these in — no nested
  // `content/` root to climb out of.
  // The engine's own view/ViewProps boundary check.
  await step("bbx view typecheck", { file: "node_modules/.bin/bbx", args: ["view", "typecheck"], cwd: boxDir });
  await step("bbx validate --all", { file: "node_modules/.bin/bbx", args: ["validate", "--all"], cwd: boxDir });
  // Real node-target render: proves react/jsx-runtime AND the view-widgets
  // bundle resolve at runtime in an installed (non-symlinked) box.
  await step("bbx view check (node-target render)", {
    file: "node_modules/.bin/bbx",
    args: ["view", "check"],
    cwd: boxDir,
  });
}

/** A figure that imports a value from every dapple helper subpath, directly and through shared box code,
 *  and draws four images (two PNGs, one imported beside it and one by `@/`, a WebP and an EXIF-rotated JPEG) (test/fixtures/smoke-figure-helpers/), run with the
 *  installed `bbx figure run`: proves the tarball ships the bundled helpers, their declarations and the image
 *  declarations, and the figure check, bundler and runner resolve and decode them outside the workspace. */
async function figureUsesHelpers(boxDir: string): Promise<void> {
  await cp(path.join(PACKAGE_ROOT, "test", "fixtures", "smoke-figure-helpers"), boxDir, { recursive: true, filter: (f) => !f.endsWith("README.md") });
  await step("bbx figure run (dapple helper subpaths and images)", { file: "node_modules/.bin/bbx", args: ["figure", "run", "_content/figs/Helpers.figure.card", "--ticks", "10"], cwd: boxDir });
  await step("pnpm exec tsc (shared box code that imports dapple helpers and an image)", { file: "pnpm", args: ["exec", "tsc", "-p", "."], cwd: boxDir });
}

/** Boot `bbx engine serve`, hit `/healthz` and the box's own health check, then
 *  SIGTERM and confirm a clean shutdown. */
const SERVE_STEP_LABEL = "bbx engine serve";
const SERVE_SHUTDOWN_STEP_LABEL = "bbx engine serve shutdown";

async function serveAndProbe(args: { boxDir: string; port: number }): Promise<void> {
  const diagKey = "smoke-test-diag-key";
  const bbxServe = execa(
    "node_modules/.bin/bbx",
    // No directory arg needed: `bbx engine serve` with no positional dirs defaults
    // to the current directory, and a v3 box's root IS its operational root.
    ["engine", "serve", "--port", String(args.port)],
    { cwd: args.boxDir, env: { ...strangerEnv(), BBX_DIAG_API_KEY: diagKey }, extendEnv: false, reject: false, all: true }
  );
  try {
    const t0 = process.hrtime.bigint();
    const crashed = bbxServe.then((result) => {
      throw new SmokeStepError(SERVE_STEP_LABEL, "server exited early:\n" + result.all);
    });
    await Promise.race([
      waitForStatus({
        url: "http://localhost:" + String(args.port) + "/healthz",
        headers: { Authorization: "Bearer " + diagKey },
        expectStatus: 200,
        timeoutMs: 15000,
      }),
      crashed,
    ]);
    // A v3 (one-root) box's slug is the basename of its own root directory
    // (src/lib/box-slug.ts; docs/install/docker.md: `/data/box` → `/box/`).
    const slug = path.basename(args.boxDir);
    const boxHealthUrl = `http://localhost:${String(args.port)}/${slug}/api/trpc/health.check`;
    // Auth is always on; the diag bearer key is the documented bypass for
    // exactly this procedure (src/webapp/auth.ts DIAG_PROCEDURE_WHITELIST).
    const boxHealthResponse = await waitForStatus({
      url: boxHealthUrl,
      headers: { Authorization: "Bearer " + diagKey },
      expectStatus: 200,
      timeoutMs: 5000,
    });
    const boxHealthBody: unknown = await boxHealthResponse.json();
    const resultField = isRecord(boxHealthBody) ? boxHealthBody["result"] : undefined;
    const dataField = isRecord(resultField) ? resultField["data"] : undefined;
    const boxStatus = isRecord(dataField) ? dataField["status"] : undefined;
    if (!boxStatus) {
      throw new SmokeStepError(SERVE_STEP_LABEL, `unexpected ${boxHealthUrl} body: ` + JSON.stringify(boxHealthBody));
    }
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    process.stderr.write(
      `[smoke] ok: bbx engine serve — /healthz 200, /${slug}/api/trpc/health.check 200 (status: ` +
        boxStatus + ") (" + (ms / 1000).toFixed(1) + "s)\n"
    );

    bbxServe.kill("SIGTERM");
    const serveResult = await bbxServe;
    if (serveResult.signal !== "SIGTERM" && serveResult.exitCode !== 0) {
      throw new SmokeStepError(
        SERVE_SHUTDOWN_STEP_LABEL,
        "unexpected exit: " + JSON.stringify({ signal: serveResult.signal, exitCode: serveResult.exitCode }) +
          "\n" + serveResult.all
      );
    }
    process.stderr.write("[smoke] ok: bbx engine serve — clean SIGTERM shutdown\n");
  } finally {
    if (bbxServe.exitCode === null) bbxServe.kill("SIGKILL");
  }
}

async function main(): Promise<void> {
  const tarball = await findTarball();
  const tmpRoot = await mkdtemp(path.join(os.tmpdir(), "bbx-smoke-"));
  const boxDir = path.join(tmpRoot, "smoke-box");
  const port = 20000 + Math.floor(Math.random() * 20000);
  process.stderr.write(
    "[smoke] tarball: " + path.relative(PACKAGE_ROOT, tarball) + "\n[smoke] box: " + boxDir + "\n"
  );

  try {
    await mkdir(boxDir, { recursive: true });
    await scaffold({ tarball, boxDir });
    await packageDocsShipped(boxDir);
    await importEveryPublicExport(boxDir);
    await typecheck(boxDir);
    await validate(boxDir);
    await figureUsesHelpers(boxDir);
    await serveAndProbe({ boxDir, port });

    process.stderr.write(
      "\n[smoke] Stranger sequence (what a README should say):\n" +
        "  mkdir my-box && cd my-box\n" +
        "  pnpm dlx --package=<beebox tarball URL> bbx engine init .\n" +
        "  pnpm install\n" +
        "  pnpm exec bbx engine serve\n\n"
    );
  } finally {
    await rm(tmpRoot, { recursive: true, force: true });
    await removeTempCwdTranscripts(tmpRoot);
  }
}

await main();
