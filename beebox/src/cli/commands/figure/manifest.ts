/**
 * A dapple figure's manifest, `dapple.json` beside its entry: authored fields
 * (title, description, moments, …) and fields generated from the figure's
 * module (`manifestFacts`, computed by the run's child from its one import of
 * the entry). `bbx figure run <card> --manifest` rewrites the generated
 * fields; every other run compares them and warns when they are stale. A box
 * manifest has no `digest`: dapple's digest hashes its own bundle, which the
 * box compiler does not reproduce.
 *
 * Plan: plan:dapple-december-migration, Track 3.
 */
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { validateManifest, type Manifest } from "@ianb/dapple/headless";
import { errnoCode, errorMessage } from "../../../shared/error-guards.js";
import { isRecord } from "../../../shared/is-record.js";

export const MANIFEST_FILE = "dapple.json";

/** The fields `--manifest` writes from the module; `digest` is dapple's own and a box manifest drops it. */
const GENERATED = ["inputVersion", "accepts", "size", "images", "sound", "summary"] as const;

class FigureManifestError extends Error {
  constructor(options: { detail: string }) {
    super(options.detail);
    this.name = "FigureManifestError";
  }
}

/** `dapple.json` beside `entry`, validated by dapple; undefined when there is none. Throws with dapple's message when it is invalid. */
export async function readManifest(entry: string): Promise<{ manifest: Manifest; text: string } | undefined> {
  let text: string;
  try {
    text = await fs.readFile(path.join(path.dirname(entry), MANIFEST_FILE), "utf8");
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return undefined;
    throw error;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new FigureManifestError({ detail: `${MANIFEST_FILE} is not JSON: ${errorMessage(error)}` });
  }
  try {
    validateManifest(raw);
  } catch (error) {
    throw new FigureManifestError({ detail: errorMessage(error) });
  }
  return { manifest: raw, text };
}

/** The manifest with its generated fields replaced by `facts` and no `digest`: authored fields first, in their order. */
function regenerated(manifest: Manifest, facts: Record<string, unknown>): Record<string, unknown> {
  const generated: readonly string[] = GENERATED;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(manifest)) if (key !== "digest" && !generated.includes(key)) out[key] = value;
  for (const key of GENERATED) if (facts[key] !== undefined) out[key] = facts[key];
  return out;
}

/** Replace `file` with `text` through a temporary file beside it and a rename. */
async function writeAtomically(file: string, text: string): Promise<void> {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}.tmp`);
  try {
    await fs.writeFile(tmp, text, { flag: "wx" });
    await fs.rename(tmp, file);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

/**
 * After a run: with `write`, put the child's `facts` into the manifest's generated fields (a note when it changed);
 * otherwise a warning when the manifest is missing or its generated fields differ. An invalid manifest, or facts
 * that do not make a valid one, is an error with dapple's message.
 */
export async function settleManifest(a: { entry: string; cardRel: string; facts: unknown; write: boolean }): Promise<{ error?: string; warning?: string; note?: string }> {
  const { entry, cardRel, facts } = a;
  if (!isRecord(facts)) return { error: "figure run-one returned no manifest facts" };
  let current: Awaited<ReturnType<typeof readManifest>>;
  try {
    current = await readManifest(entry);
  } catch (error) {
    if (error instanceof FigureManifestError) return { error: error.message };
    throw error;
  }
  const command = `bbx figure run ${cardRel} --manifest`;
  if (!a.write) {
    if (current === undefined) return { warning: `no ${MANIFEST_FILE}: run ${command}` };
    const manifest: Record<string, unknown> = { ...current.manifest };
    return GENERATED.every((key) => isDeepStrictEqual(manifest[key], facts[key])) ? {} : { warning: `stale ${MANIFEST_FILE}: run ${command}` };
  }
  const next = regenerated(current?.manifest ?? {}, facts);
  try {
    validateManifest(next);
  } catch (error) {
    return { error: errorMessage(error) };
  }
  const text = `${JSON.stringify(next, null, 2)}\n`;
  if (text === current?.text) return {};
  const file = path.join(path.dirname(entry), MANIFEST_FILE);
  await writeAtomically(file, text);
  return { note: `${current === undefined ? "wrote" : "updated"} ${MANIFEST_FILE}: its generated fields come from this run` };
}
