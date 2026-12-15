import { readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { CanvasSize, AcceptsDecl } from "../core/tea.js";
import { todayProblem } from "../core/today.js";
import { parseDeclaration } from "./tea-load.js";
import { CliError } from "./errors.js";
import { parseTeaScript, clockOptions } from "./inputs-file.js";
import { startParams } from "./tea-runtime/guards.js";
import { validateRun } from "./tea-runtime/run-options.js";
import type { LoadedTeaModule } from "./tea-load.js";
import { unsupportedKinds } from "../svg/coverage.js";

interface Moment {
  inputs?: string;
  at?: number;
  seed?: number;
  clock?: { date: string } | { instant: string; zone?: string };
  params?: Record<string, number | boolean | string>;
  reducedMotion?: boolean;
}

export interface Manifest {
  inputVersion?: 1;
  accepts?: AcceptsDecl;
  size?: CanvasSize;
  images?: string[];
  sound?: boolean;
  summary?: boolean;
  digest?: string;
  title?: string;
  description?: string;
  credits?: string[];
  sources?: string[];
  presentation?: { panel?: boolean; autoplay?: boolean };
  moments?: Record<string, Moment>;
  preview?: string;
  renderers?: { preferred?: "gpu" | "svg"; checked?: ("gpu" | "svg")[]; accepted?: string[] };
  hosts?: Record<string, unknown>;
}

function fail(detail: string): never {
  throw new CliError({ detail: "dapple.json: " + detail });
}

function fields(value: unknown, ...[name, allowed]: [string, string[]?]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(name + " must be an object");
  // MIGRATION-HINT
  if (name === "manifest" && Object.hasOwn(value, "inputs")) fail("top-level inputs was renamed to accepts. Remove that field and run dapple manifest again");
  if (allowed) for (const k of Object.keys(value)) if (!allowed.includes(k)) fail(`unknown field ${name}.${k}`);
  return Object.fromEntries(Object.entries(value));
}

function strings(value: unknown, ...[name, choices]: [string, string[]?]): void {
  if (!Array.isArray(value) || value.some(x => typeof x !== "string" || !x.trim() || (choices && !choices.includes(x))) || new Set(value).size !== value.length) {
    fail(`${name} must be a list of distinct strings${choices ? " from " + choices.join(", ") : ""}`);
  }
}

function checkClock(value: unknown, name: string): void {
  const clock = fields(value, name + ".clock", ["date", "instant", "zone"]);
  if ("date" in clock) {
    const problem = todayProblem(clock.date);
    if (problem || Object.keys(clock).length !== 1) fail(name + ".clock: " + (problem ?? "date means UTC midnight"));
  } else {
    if (typeof clock.instant !== "string" || ("zone" in clock && typeof clock.zone !== "string")) fail(name + ".clock needs an instant and optional zone");
    clockOptions({ instant: clock.instant, zone: typeof clock.zone === "string" ? clock.zone : undefined }, { today: undefined });
  }
}

function checkMoment(value: unknown, name: string): void {
  const m = fields(value, name, ["at", "inputs", "seed", "clock", "params", "reducedMotion"]);
  if ("inputs" in m && (typeof m.inputs !== "string" || !/^[^/\\]+\.json$/u.test(m.inputs) || m.inputs === "dapple.json")) fail(name + ".inputs must name a sibling JSON file");
  if ("at" in m && (typeof m.at !== "number" || !Number.isSafeInteger(m.at + 1) || m.at < 0)) fail(name + ".at must be a nonnegative position");
  if ("seed" in m && !Number.isSafeInteger(m.seed)) fail(name + ".seed must be a safe integer");
  if ("reducedMotion" in m && typeof m.reducedMotion !== "boolean") fail(name + ".reducedMotion must be boolean");
  if ("clock" in m) checkClock(m.clock, name);
  if ("params" in m) {
    for (const v of Object.values(fields(m.params, name + ".params"))) {
      if (typeof v !== "boolean" && typeof v !== "string" && !Number.isFinite(v)) fail(name + ".params requires scalar settings");
    }
  }
}

const generated = ["inputVersion", "accepts", "size", "images", "sound", "summary", "digest"];

export function validateManifest(value: unknown): asserts value is Manifest {
  const m = fields(value, "manifest", ["title", "description", "credits", "sources", "presentation", "moments", "preview", "renderers", "hosts", ...generated]);
  for (const k of ["title", "description", "preview"]) if (k in m && (typeof m[k] !== "string" || !m[k].trim())) fail(k + " must be nonempty text");
  for (const k of ["credits", "sources"]) if (k in m) strings(m[k], k);
  checkGenerated(m);
  if ("hosts" in m) fields(m.hosts, "hosts");
  if ("presentation" in m) {
    const p = fields(m.presentation, "presentation", ["panel", "autoplay"]);
    if (Object.values(p).some(v => typeof v !== "boolean")) fail("presentation values must be boolean");
  }
  const moments = "moments" in m ? fields(m.moments, "moments") : {};
  for (const [name, moment] of Object.entries(moments)) {
    if (!name.trim()) fail("empty moment name");
    checkMoment(moment, "moments." + name);
  }
  if (typeof m.preview === "string" && !Object.hasOwn(moments, m.preview)) fail("preview must name a moment");
  if ("renderers" in m) {
    const r = fields(m.renderers, "renderers", ["preferred", "checked", "accepted"]);
    if ("preferred" in r && r.preferred !== "svg" && r.preferred !== "gpu") fail("renderers.preferred must be gpu or svg");
    if ("checked" in r) strings(r.checked, "renderers.checked", ["gpu", "svg"]);
    if ("accepted" in r) strings(r.accepted, "renderers.accepted", unsupportedKinds);
    if (Array.isArray(r.checked) && r.checked.length > 0 && Object.keys(moments).length === 0) fail("renderer checks require at least one moment");
  }
}

export function readManifest(dir: string): Manifest {
  const raw: unknown = JSON.parse(readFileSync(join(dir, "dapple.json"), "utf8"));
  validateManifest(raw);
  return raw;
}

function sibling(dir: string, file?: string): string | undefined {
  if (!file) return undefined;
  const path = resolve(dir, file);
  if (dirname(realpathSync(path)) !== realpathSync(dir)) fail("inputs must stay inside the figure");
  return path;
}

/** The host and verification command replay the same recipe, including the
 * initial settings before init. A timeline can serve multiple moments. */
export function momentRun(dir: string, a: { module: LoadedTeaModule; manifest: Manifest; name: string }) {
  const { module, name, manifest } = a;
  const m = manifest.moments?.[name];
  if (!m || !Object.hasOwn(manifest.moments ?? {}, name)) fail("unknown moment " + name);
  const inputsPath = sibling(dir, m.inputs);
  const script = parseTeaScript(inputsPath ? JSON.parse(readFileSync(inputsPath, "utf8")) : [], module.params);
  const clock = clockOptions(m.clock ?? {}, script);
  if (m.reducedMotion !== undefined && script.reducedMotion !== undefined && m.reducedMotion !== script.reducedMotion) fail("motion differs from recording");
  const initialParams = m.params ?? {};
  startParams(module.params, initialParams);
  const none = module.accepts?.time === "none";
  const at = m.at;
  let inputs = script.inputs;
  if (at !== undefined && none) {
    let i = 0;
    inputs = inputs.filter(e => e.type === "snapshot" ? i <= at : ++i <= at);
    if (at > i) fail(name + ".at exceeds the number of inputs");
  } else if (at !== undefined && inputs[0]?.tick !== undefined) inputs = inputs.filter(e => e.tick !== undefined && e.tick <= at);
  const run = { inputsPath, inputs, ...clock, seed: m.seed ?? 42, initialParams, reducedMotion: m.reducedMotion ?? script.reducedMotion ?? false,
    ...(!none && at !== undefined && { ticks: at + 1 }) };
  validateRun({ ...run, module, tickRate: 60, every: 30, outDir: "", sketchPath: join(dir, "figure.ts") });
  return run;
}

function checkGenerated(m: Record<string, unknown>): void {
  if ("accepts" in m) parseDeclaration({ accepts: m.accepts });
  if ("inputVersion" in m && m.inputVersion !== 1) fail("invalid inputVersion");
  if ("images" in m) strings(m.images, "images");
  if ("size" in m) {
    const size = fields(m.size, "size", ["width", "height"]);
    for (const v of [size.width, size.height]) if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) fail("invalid size");
  }
  for (const k of ["sound", "summary"]) if (k in m && typeof m[k] !== "boolean") fail(k + " must be boolean");
  if ("digest" in m && (typeof m.digest !== "string" || !/^[0-9a-f]{64}$/u.test(m.digest))) fail("invalid digest");
}
