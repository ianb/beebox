/**
 * The engine docs — reference documentation about beebox itself, written into
 * the installed package (`<PACKAGE_ROOT>/box-docs/`), not into each box.
 *
 * Every file here is a pure function of the engine source: the static
 * reference docs, the prose docs under `docs/box/` (written for box agents,
 * each with a `read-when:` frontmatter line), one `card-<type>.md` per
 * built-in schema with `instructions`, and a `README.md` index. Nothing depends on a box, so the
 * docs cannot lag the engine that reads them, and no box carries a copy.
 * Docs compiled from a box's own content stay in the box (`DOCS_DIR`).
 *
 * `ensurePackageDocs` runs on every `generateDocs` call: it computes the docs,
 * compares a content fingerprint with the one on disk, and rewrites the directory
 * atomically when they differ. A checkout (dev or deploy) is writable, so this
 * is the whole mechanism there; a release tarball gets the directory from
 * `src/scripts/build-box-docs.ts`, which calls the same writer before `pnpm pack`.
 * An unwritable package with no docs is reported (`unwritable`) so the caller
 * can make it visible — the agent guide points here on every turn.
 *
 * Design: `plan:box-docs-in-package`.
 */

import { basename, join } from "node:path";
import { readdirSync, readFileSync } from "node:fs";
import { chmod, mkdtemp, readdir, readFile, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { parseFrontmatterObject, splitCardContent } from "../../../cards/frontmatter.js";
import { PACKAGE_ROOT } from "../../../lib/package-root.js";
import { contentHash, sha256Hex } from "../../../lib/content-hash.js";
import { errnoCode } from "../../../shared/error-guards.js";
import { cardSchemas } from "../../../schemas.js";
import { getBuiltinTemplates } from "../../../templates-registry.js";
import { generateViewsDoc } from "../../views/doc/core.js";
import { generateChatVoiceDoc } from "../../chat/voice-doc.js";
import { generateDictationDoc } from "./dictation-doc.js";
import { generateReducingInstructionFileDoc } from "./reducing-instruction-file-doc.js";
import { generateMigrationRepairDoc } from "../../migration-repair-policy.js";
import { generatePythonToolsDoc } from "./python-tools-doc.js";
import { CONTAINS_DOC_APPENDIX } from "../../agent-guide/search.js";
import { generateBbxCommands } from "./bbx-commands.js";
import { generateCardDoc, generateConnectorsDocs } from "../content.js";
import { generateProcedureGuide } from "./procedure-guide.js";
import { generateTriageGuide } from "./triage.js";
import { generateDappleDoc, generateDappleDocImages, generateDappleExamplesDoc, generateDappleTopicDocs } from "./dapple-doc.js";
import { BOX_PACKAGE_DOCS, PACKAGE_DOCS_DIR_NAME, WHATS_NEW_FILE } from "../shared.js";

export interface EngineDoc {
  filename: string;
  content: string;
}

/** A picture an engine doc shows, written beside the docs. */
export interface EngineDocImage {
  filename: string;
  /** Repo-relative path the picture comes from; the public site links to it. */
  source: string;
  bytes: Uint8Array;
}

/** The pictures the engine docs show: dapple's (`dapple-doc.ts`). */
export function engineDocImages(): EngineDocImage[] {
  return generateDappleDocImages();
}

interface StaticDoc {
  filename: string;
  /** One line for the index: when an agent should open this doc. */
  readWhen: string;
  generate: () => string;
}

const STATIC_DOCS: readonly StaticDoc[] = [
  { filename: "migration-repair.md", readWhen: "Repairing a failed migration or answering its recovery question.", generate: generateMigrationRepairDoc },
  { filename: "bbx-commands.md", readWhen: "Running a `bbx` command beyond the everyday ones, using `bbx search`'s filters or reading its results, or creating a card from a template.", generate: generateBbxCommands },
  { filename: "connectors.md", readWhen: "Anything about Gmail, Google Drive, or calendar sync, or a credential a connector needs.", generate: generateConnectorsDocs },
  { filename: "views.md", readWhen: "Writing or changing a view (a React component that renders a card type).", generate: generateViewsDoc },
  { filename: "procedures.md", readWhen: "Writing or modifying a procedure card, or debugging a procedure run.", generate: generateProcedureGuide },
  { filename: "triage.md", readWhen: "Working the intake → triage → handle pipeline, deciding where an inbox item belongs, or telling a reactor job from a triaged item.", generate: generateTriageGuide },
  { filename: "chat-voice.md", readWhen: "Adjusting how a spoken chat reply is delivered (voice, pacing, emphasis), or speaking as a named role in a chat reply, typed or spoken (`<persona>`).", generate: generateChatVoiceDoc },
  { filename: "dictation.md", readWhen: "Before writing down what someone dictated: keeping their words, self-corrections, mishears, and the tags that end a voice message.", generate: generateDictationDoc },
  { filename: "reducing-instruction-file.md", readWhen: "The box's AGENTS.md is flagged as too large.", generate: generateReducingInstructionFileDoc },
  { filename: "python-tools.md", readWhen: "Reaching for a box-specific Python CLI.", generate: generatePythonToolsDoc },
  { filename: "dapple.md", readWhen: "Writing a dapple figure: one complete figure, the run loop, and an index of the topic files (`dapple-<topic>.md`) for the contract, input, styles, text, layout, symbols, regions, sound, motion, brushes, effects and lighting.", generate: generateDappleDoc },
  { filename: "dapple-examples.md", readWhen: "Looking for a whole dapple figure to start from: drag, typed answer, sound, event-time animation, physics, painting, brushes, effects, lighting.", generate: generateDappleExamplesDoc },
];

/** Prose docs for box agents, shipped as-is (frontmatter stripped). */
const PROSE_DOCS_DIR = join("docs", "box");

class ProseDocFrontmatterError extends Error {
  constructor(file: string) {
    super(`docs/box/${file}: needs frontmatter with a one-line \`read-when:\` for the box-docs index`);
    this.name = "ProseDocFrontmatterError";
  }
}

/** The hand-written docs under `docs/box/`: body as the doc, `read-when` as its index row. */
function proseDocs(packageRoot: string): { doc: EngineDoc; readWhen: string }[] {
  const dir = join(packageRoot, PROSE_DOCS_DIR);
  // The person's changelog ships here but is copied into each box instead (box-docs.ts).
  const files = readdirSync(dir).filter((f) => f.endsWith(".md") && f !== WHATS_NEW_FILE).toSorted();
  return files.map((file) => {
    const raw = readFileSync(join(dir, file), "utf-8");
    const fm = parseFrontmatterObject(raw);
    const readWhen = fm?.["read-when"];
    if (typeof readWhen !== "string" || readWhen === "") throw new ProseDocFrontmatterError(file);
    return { doc: { filename: basename(file), content: splitCardContent(raw).body }, readWhen };
  });
}

const FINGERPRINT_FILE = ".hash";
const INDEX_FILE = "README.md";

/** Card-doc filename for a type — shared by the package and the box writers. */
export function cardDocFilename(type: string): string {
  return `card-${type}.md`;
}

/** A schema's doc text: its `instructions`, plus the `contains:` rule for searchable types. */
export function cardDocInstructions(schema: { instructions?: string | undefined; searchable?: boolean | undefined }): string | undefined {
  if (schema.instructions === undefined) return undefined;
  return schema.searchable ? `${schema.instructions}\n\n${CONTAINS_DOC_APPENDIX}` : schema.instructions;
}

function builtinCardDocs(): { doc: EngineDoc; readWhen: string }[] {
  const templates = getBuiltinTemplates();
  const out: { doc: EngineDoc; readWhen: string }[] = [];
  for (const schema of cardSchemas.list) {
    const instructions = cardDocInstructions(schema);
    if (instructions === undefined) continue;
    out.push({
      doc: {
        filename: cardDocFilename(schema.type),
        content: generateCardDoc({
          name: schema.type,
          instructions,
          templates: templates.filter((t) => t.cardTypes.includes(schema.type)),
        }),
      },
      readWhen: schema.description === undefined ?
        `Reading, creating, or editing a \`*.${schema.type}.card\`.` :
        `Reading, creating, or editing a \`*.${schema.type}.card\` — ${schema.description}.`,
    });
  }
  return out;
}

function indexDoc(entries: { filename: string; readWhen: string }[]): string {
  const lines = [
    "# beebox reference docs",
    "",
    "Reference documentation about beebox itself, shipped with the installed package.",
    `From a box these files are at \`${BOX_PACKAGE_DOCS}/\`. Read the doc before answering`,
    "a question about how something works or before working with a card type you",
    "don't know — don't reconstruct a mechanism from memory. Docs compiled from a box's",
    "own content (its guides, personality, box-local card types) are in that box's",
    "`_content/docs/generated/` instead.",
    "",
    "| Doc | Read it when |",
    "|---|---|",
  ];
  for (const e of entries) lines.push(`| \`${e.filename}\` | ${e.readWhen} |`);
  lines.push("");
  return lines.join("\n");
}

export interface EngineDocEntry {
  doc: EngineDoc;
  /** One line for an index: when an agent should open this doc. */
  readWhen: string;
  /** Reached from another doc's index (dapple's topic files, from `dapple.md`), so `README.md` leaves it out. */
  unlisted?: true;
}

/**
 * Every engine doc except the index, each with its index row. The public
 * agent-docs corpus (`site/`) consumes this through `src/scripts/export-box-docs.ts`
 * and builds its own index; the package writer adds `README.md` via `engineDocs`.
 */
export function engineDocEntries(options?: { packageRoot?: string }): EngineDocEntry[] {
  const packageRoot = options?.packageRoot ?? PACKAGE_ROOT;
  const statics = STATIC_DOCS.map((d) => ({ doc: { filename: d.filename, content: d.generate() }, readWhen: d.readWhen }));
  const prose = proseDocs(packageRoot);
  const cards = builtinCardDocs();
  const dappleTopics = generateDappleTopicDocs().map(({ filename, readWhen, content }) => ({ doc: { filename, content }, readWhen, unlisted: true as const }));
  return [...statics, ...dappleTopics, ...prose, ...cards];
}

/** Every engine doc, computed from the running source (and `docs/box/`). */
export function engineDocs(options?: { packageRoot?: string }): EngineDoc[] {
  const all = engineDocEntries(options);
  const index: EngineDoc = {
    filename: INDEX_FILE,
    content: indexDoc(all.filter((e) => e.unlisted !== true).map((e) => ({ filename: e.doc.filename, readWhen: e.readWhen }))),
  };
  return [index, ...all.map((e) => e.doc)];
}

/**
 * The doc filenames the package holds. `generateDocs` unlinks these from a box's
 * `DOCS_DIR`, so a box upgraded from the engine that used to write them there
 * doesn't keep a stale copy beside the live one. The pictures are left out: no
 * engine wrote them into a box.
 */
export function engineDocFilenames(): string[] {
  return engineDocs().map((d) => d.filename);
}

export function docsFingerprint(docs: EngineDoc[], images: readonly EngineDocImage[]): string {
  return contentHash([...docs.map((d) => `${d.filename}\n${d.content}`), ...images.map((i) => `${i.filename}\n${sha256Hex(i.bytes)}`)].join("\0"));
}

export type EnsurePackageDocsResult =
  /** The directory already holds these exact docs. The common case. */
  | { readonly status: "current" }
  /** The directory was (re)written. */
  | { readonly status: "written"; readonly dir: string }
  /** The package location cannot be written and holds no current docs. */
  | { readonly status: "unwritable"; readonly dir: string; readonly reason: string };

function isPermissionError(e: unknown): boolean {
  const code = errnoCode(e);
  return code === "EACCES" || code === "EPERM" || code === "EROFS";
}

/**
 * In-process single flight, keyed by package root. The hub runs many boxes'
 * `generateDocs` in one Node process; two concurrent ensures must not race
 * each other's temp directories, and one write serves them all.
 */
const inFlight = new Map<string, Promise<EnsurePackageDocsResult>>();

/**
 * Write the engine docs into `<packageRoot>/box-docs/` when the ones on disk
 * differ (by content fingerprint). Atomic: a fresh temp sibling (`mkdtemp`, so
 * concurrent PROCESSES never share one) is filled, then swapped in by rename,
 * so a reader never sees a half-written directory. Two processes racing here
 * write identical content; whoever loses the swap re-reads the fingerprint
 * and reports `current`.
 */
export async function ensurePackageDocs(options?: { packageRoot?: string }): Promise<EnsurePackageDocsResult> {
  const packageRoot = options?.packageRoot ?? PACKAGE_ROOT;
  const pending = inFlight.get(packageRoot);
  if (pending) return pending;
  const run = ensurePackageDocsUncontended(packageRoot).finally(() => inFlight.delete(packageRoot));
  inFlight.set(packageRoot, run);
  return run;
}

async function ensurePackageDocsUncontended(packageRoot: string): Promise<EnsurePackageDocsResult> {
  const dir = join(packageRoot, PACKAGE_DOCS_DIR_NAME);
  const docs = engineDocs();
  const images = engineDocImages();
  const want = docsFingerprint(docs, images);
  if (await storedFingerprint(dir) === want) return { status: "current" };

  let tmp: string | undefined;
  try {
    tmp = await mkdtemp(join(packageRoot, `.${PACKAGE_DOCS_DIR_NAME}-`));
    for (const d of docs) await writeFile(join(tmp, d.filename), d.content);
    for (const i of images) await writeFile(join(tmp, i.filename), i.bytes);
    await writeFile(join(tmp, FINGERPRINT_FILE), `${want}\n`);
    // Readable by every user: `mkdtemp` makes a 0700 directory, and on a unit
    // host (plan:per-box-units) the deploy's build is read by each
    // box user, whose `bbx engine init` otherwise cannot open the fingerprint
    // (found on the VM, 2026-10-24). The writer's umask may be 077 too.
    await chmod(tmp, 0o755);
    for (const name of [...docs.map((d) => d.filename), ...images.map((i) => i.filename), FINGERPRINT_FILE]) await chmod(join(tmp, name), 0o644);
    await swapIn({ tmp, dir, packageRoot });
    return { status: "written", dir };
  } catch (e) {
    if (tmp !== undefined) await rm(tmp, { recursive: true, force: true });
    if (isPermissionError(e)) {
      return { status: "unwritable", dir, reason: `${errnoCode(e) ?? "error"} writing ${dir}` };
    }
    // A concurrent writer won the swap: if what landed is what we wanted, that's current.
    if (await storedFingerprint(dir) === want) return { status: "current" };
    throw e;
  }
}

/**
 * Move the live dir aside (to a fresh unique name), swap the new one in, drop
 * the old. A directory that came from a lower overlayfs layer (the engine
 * installed in a container image) cannot be renamed — the kernel answers
 * EXDEV — so there the contents are replaced in place instead.
 */
async function swapIn({ tmp, dir, packageRoot }: { tmp: string; dir: string; packageRoot: string }): Promise<void> {
  const old = await mkdtemp(join(packageRoot, `.${PACKAGE_DOCS_DIR_NAME}-old-`));
  await rm(old, { recursive: true, force: true }); // mkdtemp reserved the name; rename needs it absent
  try {
    await rename(dir, old);
  } catch (e) {
    if (errnoCode(e) === "EXDEV") {
      await replaceDirContents({ from: tmp, to: dir });
      return;
    }
    if (errnoCode(e) !== "ENOENT") throw e; // nothing to move aside on first write
  }
  await rename(tmp, dir);
  await rm(old, { recursive: true, force: true });
}

/**
 * Make `to` hold exactly the files of `from` (a flat directory), then remove
 * `from`. Not atomic, so the fingerprint goes first and comes back last: a
 * reader that sees a half-replaced directory sees no matching fingerprint, and
 * the next ensure rewrites it.
 */
export async function replaceDirContents({ from, to }: { from: string; to: string }): Promise<void> {
  await rm(join(to, FINGERPRINT_FILE), { force: true });
  const incoming = await readdir(from);
  const keep = new Set(incoming);
  for (const name of await readdir(to)) {
    if (!keep.has(name)) await rm(join(to, name), { recursive: true, force: true });
  }
  for (const name of incoming) {
    if (name !== FINGERPRINT_FILE) await rename(join(from, name), join(to, name));
  }
  if (keep.has(FINGERPRINT_FILE)) await rename(join(from, FINGERPRINT_FILE), join(to, FINGERPRINT_FILE));
  await rmdir(from);
}

/** The fingerprint on disk; null when absent, or unreadable by this user (the write then says `unwritable`). */
async function storedFingerprint(dir: string): Promise<string | null> {
  try {
    return (await readFile(join(dir, FINGERPRINT_FILE), "utf-8")).trim();
  } catch (e) {
    if (errnoCode(e) === "ENOENT" || errnoCode(e) === "ENOTDIR" || isPermissionError(e)) return null;
    throw e;
  }
}
