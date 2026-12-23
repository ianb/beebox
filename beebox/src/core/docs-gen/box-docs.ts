/**
 * The box-side half of the docs split (`package-docs.ts` is the package side):
 * the card docs a box compiles for its OWN schemas, the removal of engine docs
 * an older engine left in the box, and the call that keeps the package docs
 * current. Split out of `index.ts` for size.
 */

import { join } from "node:path";
import { mkdir, readFile, readdir, unlink, writeFile } from "node:fs/promises";
import { errnoCode } from "../../shared/error-guards.js";
import type { CardSchema } from "../../exports/cards.js";
import { getBuiltinTemplates, type TemplateDefinition } from "../../templates-registry.js";
import { generateCardDoc } from "./content.js";
import { cardDocFilename, cardDocInstructions, engineDocFilenames, ensurePackageDocs } from "./package-docs/core.js";
import { WHATS_NEW_PATH } from "../../shared/whats-new-path.js";
import { DOCS_DIR, WHATS_NEW_FILE, withDocId } from "./shared.js";

/**
 * `card-<type>.md` for each BOX-LOCAL schema with `instructions` — the only
 * card docs the box holds (built-in types are documented in the package).
 * Templates are the built-in set plus THIS box's own registrations — never the
 * process-wide effective set, which in the multi-box hub could carry another
 * box's template for the same type.
 *
 * Runs the engine-doc prune FIRST, sequentially: a box-local schema that
 * shadows a built-in type (e.g. `memo`) writes `card-memo.md` here, and the
 * prune list also names `card-memo.md` (the built-in an older engine wrote).
 * Prune-then-write makes the shadowing doc survive; interleaved, the prune
 * could win last and the guide would point at a deleted file.
 */
export async function writeBoxCardDocs(params: {
  boxRoot: string;
  boxCardSchemas: CardSchema[];
  boxTemplates: TemplateDefinition[];
}): Promise<void> {
  const { boxRoot, boxCardSchemas, boxTemplates } = params;
  await pruneEngineDocs(boxRoot);
  const templates = [...getBuiltinTemplates(), ...boxTemplates];
  const currentCardDocs = boxCardSchemas
    .map((s) => ({ name: s.type, instructions: cardDocInstructions(s) }))
    .filter((s): s is { name: string; instructions: string } => s.instructions !== undefined);

  await Promise.all(currentCardDocs.map((s) => {
    const filename = cardDocFilename(s.name);
    const content = generateCardDoc({ name: s.name, instructions: s.instructions, templates: templates.filter((t) => t.cardTypes.includes(s.name)) });
    return writeFile(join(boxRoot, DOCS_DIR, filename),
      withDocId({ relativePath: `${DOCS_DIR}/${filename}`, content }));
  }));

  // Prune card-<type>.md docs for schemas that no longer exist (or that were
  // built-in card docs written by an earlier engine), mirroring
  // init-rules.ts's cleanup of stale .claude/rules/card-<type>.md files.
  const currentTypes = new Set(currentCardDocs.map((s) => s.name));
  const isStale = (file: string): boolean =>
    file.startsWith("card-") && file.endsWith(".md") && !currentTypes.has(file.slice(5, -3));
  const stale = (await readdir(join(boxRoot, DOCS_DIR))).filter(isStale);
  await Promise.all(stale.map((file) => unlink(join(boxRoot, DOCS_DIR, file))));
}

/** Engine docs under a name the package no longer uses. */
const RETIRED_ENGINE_DOCS = ["narration-mode.md"];

/** Remove engine docs an earlier engine wrote into the box; they are in the package now. */
async function pruneEngineDocs(boxRoot: string): Promise<void> {
  await Promise.all([...engineDocFilenames(), ...RETIRED_ENGINE_DOCS].map(async (file) => {
    try {
      await unlink(join(boxRoot, DOCS_DIR, file));
    } catch (e) {
      if (errnoCode(e) !== "ENOENT") throw e;
    }
  }));
}

/**
 * Keep the package's engine docs current, and make a package that can't hold
 * them visible: the agent guide points there on every turn, so a missing
 * directory is dangling guidance, not a cosmetic gap. The health check
 * `package-docs` reports the same condition on the dashboard.
 */
export async function ensureEngineDocs(): Promise<void> {
  const result = await ensurePackageDocs();
  if (result.status === "unwritable") {
    console.error(
      `[generateDocs] beebox reference docs are missing or stale at ${result.dir} and the package is not writable ` +
      `(${result.reason}). Reinstall beebox — the release tarball ships them — or make the directory writable.`,
    );
  }
}


/**
 * Copy the person-facing changelog from the package into the box, where the
 * person opens it from Settings. Writes only when the bytes differ, so an
 * unchanged copy costs one read. Runs on every refresh, ahead of the box's
 * skip gate: a deleted copy comes back without an engine change.
 */
export async function copyWhatsNew(params: { boxRoot: string; packageRoot: string }): Promise<void> {
  const { boxRoot, packageRoot } = params;
  const relativePath = WHATS_NEW_PATH;
  const source = await readFile(join(packageRoot, "docs", "box", WHATS_NEW_FILE), "utf-8");
  const want = withDocId({ relativePath, content: source });
  const target = join(boxRoot, relativePath);
  let have: string | null = null;
  try {
    have = await readFile(target, "utf-8");
  } catch (e) {
    if (errnoCode(e) !== "ENOENT") throw e;
  }
  if (have === want) return;
  await mkdir(join(boxRoot, DOCS_DIR), { recursive: true });
  await writeFile(target, want);
}
