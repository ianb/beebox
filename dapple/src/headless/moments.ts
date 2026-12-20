import type { SoundtrackSpec } from "../core/soundtrack.js";
import { readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { CanvasSize, AcceptsDecl } from "../core/tea.js";
import { parseDeclaration } from "./tea-load.js";
import { checkMoment, fail, fields, momentPlan, type MomentRecipe } from "./moment-plan.js";
import { validateRun } from "./tea-runtime/run-options.js";
import type { LoadedTeaModule } from "./tea-load.js";
import { unsupportedKinds } from "../svg/coverage.js";

export type { MomentRecipe } from "./moment-plan.js";

export interface Manifest {
  inputVersion?: 1;
  accepts?: AcceptsDecl;
  /** The size at the default params; `fromParams` when the figure's `size` is a function of its starting params. */
  size?: CanvasSize & { fromParams?: true };
  images?: string[];
  sound?: boolean;
  summary?: boolean;
  digest?: string;
  title?: string;
  description?: string;
  credits?: string[];
  sources?: string[];
  presentation?: { panel?: boolean; autoplay?: boolean; soundtrack?: SoundtrackSpec };
  moments?: Record<string, MomentRecipe>;
  preview?: string;
  renderers?: { preferred?: "gpu" | "svg"; checked?: ("gpu" | "svg")[]; accepted?: string[] };
  hosts?: Record<string, unknown>;
}

/** Resolve a validated recording for both standalone and gallery pages. */
export function soundtrackPath(dir: string, track: SoundtrackSpec): string {
  const path = realpathSync(join(dir, track.src));
  if (dirname(path) !== join(realpathSync(dir), "assets")) fail("soundtrack must stay inside the figure's assets folder");
  return path;
}

function strings(value: unknown, ...[name, choices]: [string, string[]?]): void {
  if (!Array.isArray(value) || value.some(x => typeof x !== "string" || !x.trim() || (choices && !choices.includes(x))) || new Set(value).size !== value.length) {
    fail(`${name} must be a list of distinct strings${choices ? " from " + choices.join(", ") : ""}`);
  }
}

function checkPresentation(presentation: unknown): void {
  const p = fields(presentation, "presentation", ["panel", "autoplay", "soundtrack"]);
  for (const key of ["panel", "autoplay"]) if (key in p && typeof p[key] !== "boolean") fail("presentation values must be boolean");
  if ("soundtrack" in p) {
    const track = fields(p.soundtrack, "presentation.soundtrack", ["src", "title", "artist", "credit", "loop"]);
    if (typeof track.src !== "string" || !/^assets\/[a-zA-Z0-9_-][a-zA-Z0-9_. -]*\.(?:mp3|wav|ogg|m4a)$/u.test(track.src)) fail("soundtrack.src must name a local audio file in assets/");
    for (const key of ["title", "artist", "credit"]) {
      if (key === "title" || key in track) {
        const value = track[key];
        if (typeof value !== "string" || !value.trim()) fail("soundtrack." + key + " must be nonempty text");
      }
    }
    if ("loop" in track && typeof track.loop !== "boolean") fail("soundtrack.loop must be boolean");
  }
}

const generated = ["inputVersion", "accepts", "size", "images", "sound", "summary", "digest"];

export function validateManifest(value: unknown): asserts value is Manifest {
  const m = fields(value, "manifest", ["title", "description", "credits", "sources", "presentation", "moments", "preview", "renderers", "hosts", ...generated]);
  for (const k of ["title", "description", "preview"]) if (k in m && (typeof m[k] !== "string" || !m[k].trim())) fail(k + " must be nonempty text");
  for (const k of ["credits", "sources"]) if (k in m) strings(m[k], k);
  checkGenerated(m);
  if ("hosts" in m) fields(m.hosts, "hosts");
  if ("presentation" in m) checkPresentation(m.presentation);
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
  const run = { inputsPath, ...momentPlan({ module, moment: m, name, inputs: inputsPath ? JSON.parse(readFileSync(inputsPath, "utf8")) : [] }) };
  validateRun({ ...run, module, tickRate: 60 });
  return run;
}

function checkGenerated(m: Record<string, unknown>): void {
  if ("accepts" in m) parseDeclaration({ accepts: m.accepts });
  if ("inputVersion" in m && m.inputVersion !== 1) fail("invalid inputVersion");
  if ("images" in m) strings(m.images, "images");
  if ("size" in m) {
    const size = fields(m.size, "size", ["width", "height", "fromParams"]);
    if ("fromParams" in size && size.fromParams !== true) fail("size.fromParams must be true or absent");
    for (const v of [size.width, size.height]) if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) fail("invalid size");
  }
  for (const k of ["sound", "summary"]) if (k in m && typeof m[k] !== "boolean") fail(k + " must be boolean");
  if ("digest" in m && (typeof m.digest !== "string" || !/^[0-9a-f]{64}$/u.test(m.digest))) fail("invalid digest");
}
