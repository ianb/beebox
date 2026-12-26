/**
 * dapple's own figure docs (its `docs/`: `start.md` and one topic file per
 * feature, produced from its facts base) and its examples (src/examples/),
 * shipped as box docs so a box agent writing a dapple figure can read the
 * API and whole working figures without the engine's source checkout.
 * `start.md` becomes `dapple.md` and each topic file `dapple-<topic>.md`.
 * Read from the sibling `dapple/` package at build time; doc names are
 * rewritten to the box-docs names (an example link to its section of
 * `dapple-examples.md`), and other links into dapple's source tree
 * become plain text. The pictures in its `docs/` that the docs show ship
 * beside them as `dapple-<name>`. A packed install has no sibling `dapple/`:
 * there the copy built into its `box-docs/` is used, so the topic and picture
 * names are constants.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PACKAGE_ROOT } from "../../../lib/package-root.js";
import { invariant } from "../../../shared/invariant.js";
import { PACKAGE_DOCS_DIR_NAME } from "../shared.js";

const DAPPLE_DIR = join(PACKAGE_ROOT, "..", "dapple");

/** dapple's topic files (`docs/<topic>.md`), in its start file's index order. A test checks this against `docs/`. */
export const DAPPLE_TOPICS = [
  "contract", "input-messages", "input-params", "input-hits", "embed-html", "html-layer",
  "draw-basics", "draw-styles", "draw-shapes", "draw-text", "callouts", "draw-layout", "draw-symbols", "regions", "draw-images",
  "motion", "animation-principles", "helpers", "references", "sound-voices", "sound-samples", "perf",
  "brush-strokes", "brush-gestures", "svg", "effects", "effect-shader", "pixel-art", "print-styles", "effect-glow", "light",
] as const;

/**
 * Topics a box does not get. `references` needs a checkout's `dapple partmap` and an image model, which a box
 * does not have. Its index line is left out of `dapple.md` too. (`embed-html` and `svg` ship: other topic files
 * link them, a box factory calls the `mountFigure` the first describes, and a box manifest's `renderers` are in the second.)
 */
const DEV_ONLY_TOPICS = new Set<string>(["references"]);

/** dapple's pictures in `docs/` (`brush-strokes.md` shows one). A test checks this against `docs/`. */
export const DAPPLE_DOC_IMAGES = ["brush-samples.jpg"] as const;

/** The box-docs file name of a dapple picture. */
const dappleBoxImage = (name: string): string => `dapple-${name}`;

/** The pictures the dapple box docs show, by box-docs file name; `source` is the repo path of each. */
export function generateDappleDocImages(): { filename: string; source: string; bytes: Buffer }[] {
  return DAPPLE_DOC_IMAGES.map((name) => {
    const filename = dappleBoxImage(name);
    const from = existsSync(DAPPLE_DIR) ? join(DAPPLE_DIR, "docs", name) : join(PACKAGE_ROOT, PACKAGE_DOCS_DIR_NAME, filename);
    return { filename, source: `dapple/docs/${name}`, bytes: readFileSync(from) };
  });
}

/** The box-docs file name of a dapple doc (`start` or a topic). */
export const dappleBoxDoc = (name: string): string => (name === "start" ? "dapple.md" : `dapple-${name}.md`);

const BOX_NOTE = `> **In a box:** this is part of dapple's own reference, written for its
> development checkout; \`dapple.md\` is its start and index. In a box,
> check a figure with \`bbx figure run <card>\` (\`card-figure.md\`, "Checking a
> dapple figure"; \`bbx figure run --help\` lists its flags, among them
> \`--inputs\`, \`--ticks\`, \`--params\`, \`--scene\`, \`--manifest\` and \`--out\`, which keeps a run in a new
> folder under \`_tmp/\`). A box figure's directory is its card's attach folder: \`figure.ts\`,
> \`inputs.json\` and \`dapple.json\`. The \`dapple <command> <figure-dir>\` recipes (\`dapple run\` and its other
> flags, \`dapple manifest\`, \`dapple page\`, \`dapple sheet\`, \`dapple animate\`, \`dapple svg\`) exist only in the
> checkout. So does \`mountFigure\` with \`inspect\`: a box figure is mounted by its default-export factory,
> and Bee Box supplies the module. The import rule is the checkout's lint: a box figure may also import shared
> box code and JSON (\`card-figure.md\`, "Sharing code and data between figures and views").
`;

const DOC_NAMES = new Set<string>(["start", ...DAPPLE_TOPICS]);

const IMAGE_NAMES = new Set<string>(DAPPLE_DOC_IMAGES);

/** Rename dapple doc and picture names (`perf.md`, `docs/perf.md`; not part of another path or name) to their box-docs names. */
const boxNames = (text: string): string =>
  text
    .replace(/(?<![\w.-])(?:docs\/)?([a-z][a-z-]*)\.md\b/gu, (m, name: string) => (DOC_NAMES.has(name) ? dappleBoxDoc(name) : m))
    .replace(/(?<![\w.-])(?:docs\/)?([a-z][a-z-]*\.(?:jpg|png))\b/gu, (m, name: string) => (IMAGE_NAMES.has(name) ? dappleBoxImage(name) : m));

/** Rewrite a produced doc's links (relative to `docs/`) for box-docs. */
function boxLinks(markdown: string): string {
  return boxNames(markdown)
    .replace(/\]\(\.\.\/src\/examples\/([\w-]+)\/(?:figure\.ts|inputs\.json)\)/gu, "](dapple-examples.md#$1)")
    .replace(/\[([^\]]+)\]\(\.\.\/[^)]*\)/gu, "$1");
}

function shipped(name: string): string {
  const boxDoc = dappleBoxDoc(name);
  if (!existsSync(DAPPLE_DIR)) return readFileSync(join(PACKAGE_ROOT, PACKAGE_DOCS_DIR_NAME, boxDoc), "utf8");
  const text = readFileSync(join(DAPPLE_DIR, "docs", `${name}.md`), "utf8");
  // A produced file says where to edit it, which a box cannot; a dev-only topic's index line goes too.
  const lines = text.split("\n").filter((line) => !line.startsWith("<!-- Produced from") && !DEV_ONLY_TOPICS.has(/^- \*\*([a-z-]+)\*\* \[/u.exec(line)?.[1] ?? ""));
  // The note follows the title, which a navigation line may precede.
  const title = lines.findIndex((line) => line.startsWith("# "));
  invariant(title !== -1, `dapple docs/${name}.md has no title`);
  return `${boxLinks(lines.slice(0, title + 1).join("\n"))}\n\n${BOX_NOTE}${boxLinks(lines.slice(title + 1).join("\n"))}`;
}

const BOX_LOOP = `## The loop

A box figure's directory is its card's attach folder. Save the entry as
\`attach/figure.ts\` and
\`[{"type":"mousedown","target":"wheel"},{"type":"advance","ticks":10},{"type":"rest"}]\`
as \`attach/inputs.json\`. With \`pointer: ["down"]\`, omit \`mouseup\`.

\`\`\`sh
bbx figure run <card> --manifest   # writes dapple.json's generated fields, then runs
bbx figure run <card>              # every later check
\`\`\`

Rerun with \`--manifest\` when a run warns \`stale dapple.json\`. Each run
prints the transcript's path and each snapshot's image path. Check the
transcript for warnings and open the images. Replay after fixes
(\`card-figure.md\`, "Checking a dapple figure").

`;

/** `dapple.md`: the start file, with the index of the topic files, and the checkout's command recipe replaced by the box's. */
export function generateDappleDoc(): string {
  const start = shipped("start");
  const from = start.indexOf("## The loop\n");
  const to = start.indexOf("\n## ", from + 1);
  invariant(from !== -1 && to !== -1, "dapple docs/start.md has no \"The loop\" section followed by another");
  return `${start.slice(0, from)}${BOX_LOOP}${start.slice(to + 1)}`;
}

/** One box doc per topic a box gets, with its index line's list of names as `readWhen`. */
export function generateDappleTopicDocs(): { filename: string; readWhen: string; content: string }[] {
  const holdsByTopic = new Map([...generateDappleDoc().matchAll(/^- \*\*([a-z-]+)\*\* \[(.+)\]\([a-z-]+\.md\)$/gmu)].map((m) => [m[1], m[2]]));
  return DAPPLE_TOPICS.filter((topic) => !DEV_ONLY_TOPICS.has(topic)).map((topic) => {
    const content = shipped(topic);
    const holds = holdsByTopic.get(topic);
    invariant(holds !== undefined, `dapple.md has no index line for ${topic}`);
    return { filename: dappleBoxDoc(topic), readWhen: `dapple topic file, indexed in dapple.md: ${holds}.`, content };
  });
}

const EXAMPLES_DIR = join(DAPPLE_DIR, "src", "examples");

const EXAMPLES_NOTE = `Whole dapple figures, one per technique, from dapple's
\`src/examples/\`. Each section gives what the example shows, its \`figure.ts\`, and
the \`inputs.json\` its check runs (\`dapple-contract.md\`, "Time and sequences"). In a box,
a figure's own \`inputs.json\` runs with \`bbx figure run <card>\`
(\`card-figure.md\`, "Checking a dapple figure").
`;

/** A figure's leading \`//\` comment, as prose, and the code after it. */
function splitHeader(source: string): { header: string; code: string } {
  const lines = source.split("\n");
  const end = lines.findIndex((line) => !line.startsWith("//"));
  const header = lines.slice(0, end).map((line) => line.replace(/^\/\/ ?/u, ""));
  return { header: boxNames(header.join("\n").trim()), code: lines.slice(end).join("\n").trim() };
}

function exampleSection(name: string): string {
  const { header, code } = splitHeader(readFileSync(join(EXAMPLES_DIR, name, "figure.ts"), "utf8"));
  const inputs = readFileSync(join(EXAMPLES_DIR, name, "inputs.json"), "utf8").trim();
  return [`## ${name}`, header, "`figure.ts`:", `\`\`\`ts\n${code}\n\`\`\``, "`inputs.json`:", `\`\`\`json\n${inputs}\n\`\`\``].join("\n\n");
}

/** Every example's name, from its directory (one holding a \`figure.ts\`), sorted. */
export function dappleExampleNames(): string[] {
  return readdirSync(EXAMPLES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(EXAMPLES_DIR, entry.name, "figure.ts")))
    .map((entry) => entry.name)
    .toSorted();
}

export function generateDappleExamplesDoc(): string {
  if (!existsSync(DAPPLE_DIR)) return readFileSync(join(PACKAGE_ROOT, PACKAGE_DOCS_DIR_NAME, "dapple-examples.md"), "utf8");
  const sections = dappleExampleNames().map((name) => exampleSection(name));
  return `${["# dapple examples", EXAMPLES_NOTE.trim(), ...sections].join("\n\n")}\n`;
}
