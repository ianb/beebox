/**
 * dapple's own sketch docs (its `docs/`: `start.md` and one topic file per
 * feature, produced from its facts base) and its examples (src/examples/),
 * shipped as box docs so a box agent writing a dapple figure can read the
 * API and whole working figures without the engine's source checkout.
 * `start.md` becomes `dapple.md` and each topic file `dapple-<topic>.md`.
 * Read from the sibling `dapple/` package at build time; doc names are
 * rewritten to the box-docs names (an example link to its section of
 * `dapple-examples.md`), and other links into dapple's source tree
 * become plain text. A packed install has no sibling `dapple/`: there the
 * copy built into its `box-docs/` is used, so the topic names are a constant.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PACKAGE_ROOT } from "../../../lib/package-root.js";
import { invariant } from "../../../shared/invariant.js";
import { PACKAGE_DOCS_DIR_NAME } from "../shared.js";
import { DAPPLE_MSG_MIGRATION_DOC } from "../../figure-sketch-check.js";

export { DAPPLE_MSG_MIGRATION_DOC };

const DAPPLE_DIR = join(PACKAGE_ROOT, "..", "dapple");

/** dapple's topic files (`docs/<topic>.md`), in its start file's index order. A test checks this against `docs/`. */
export const DAPPLE_TOPICS = [
  "contract", "input-messages", "input-hits", "input-params", "embed-html", "html-layer",
  "draw-basics", "draw-styles", "draw-shapes", "draw-text", "draw-layout", "draw-pictures", "draw-images", "stills",
  "motion", "animation-principles", "helpers", "references", "sound-voices", "sound-samples", "perf",
  "brush-strokes", "brush-gestures", "effects", "effect-shader", "pixel-art", "print-styles", "effect-glow", "light",
] as const;

/**
 * Topics a box does not get. `embed-html` mounts a sketch in an HTML page the author writes; a box figure is
 * mounted by its default-export factory through `cl` (`card-figure.md`), which drops `inspect`, so the page-key
 * and page-control recipes would not work. `references` needs a checkout's `cli partmap` and an image model, which a box
 * does not have. Their index lines are left out of `dapple.md` too.
 */
const DEV_ONLY_TOPICS = new Set<string>(["embed-html", "references"]);

/** The box-docs file name of a dapple doc (`start` or a topic). */
export const dappleBoxDoc = (name: string): string => (name === "start" ? "dapple.md" : `dapple-${name}.md`);

const BOX_NOTE = `> **In a box:** this is part of dapple's own reference, written for its
> development checkout; \`dapple.md\` is its start and index. In a box,
> check a figure with \`bbx figure run <card>\` (\`card-figure.md\`, "Checking a
> dapple figure"; \`bbx figure run --help\` lists its flags, among them
> \`--events\`, \`--frames\`, \`--params\`, \`--scene\` and \`--out\`, which keeps a run in a new
> folder under \`_tmp/\`). The \`pnpm … cli run\` recipes, their other flags (\`--seed\`, \`--fps\`,
> \`--timing\`, \`--ratio\`, \`--outline\`, \`--zoom\`), \`cli diff\`, \`cli animate\` and \`cli sheet\` exist only in the checkout. So does
> \`mountSketch\` with \`inspect\` (\`figure.surface\`, \`figure.runtime\`): a box
> figure is mounted by its default-export factory. The import rule is the
> checkout's lint: a box figure may also import shared box code and JSON
> (\`card-figure.md\`, "Sharing code and data between figures and views").
`;

const DOC_NAMES = new Set<string>(["start", ...DAPPLE_TOPICS]);

/** Rename dapple doc names (`perf.md`, `docs/perf.md`; not part of another path or name) to their box-docs names. */
const boxNames = (text: string): string =>
  text.replace(/(?<![\w.-])(?:docs\/)?([a-z][a-z-]*)\.md\b/gu, (m, name: string) => (DOC_NAMES.has(name) ? dappleBoxDoc(name) : m));

/** Rewrite a produced doc's links (relative to `docs/`) for box-docs. */
function boxLinks(markdown: string): string {
  return boxNames(markdown)
    .replaceAll("](../README.md#events-file)", "](card-figure.md#checking-a-dapple-figure)")
    .replace(/\]\(\.\.\/src\/examples\/([\w-]+)-tea(?:-events\.json|\.ts)\)/gu, "](dapple-examples.md#$1)")
    .replace(/\[([^\]]+)\]\(\.\.\/[^)]*\)/gu, "$1");
}

function shipped(name: string): string {
  const boxDoc = dappleBoxDoc(name);
  if (!existsSync(DAPPLE_DIR)) return readFileSync(join(PACKAGE_ROOT, PACKAGE_DOCS_DIR_NAME, boxDoc), "utf8");
  const text = readFileSync(join(DAPPLE_DIR, "docs", `${name}.md`), "utf8");
  // The produced files' second line says where to edit them, which a box cannot; a dev-only topic's index line goes too.
  const [title, ...rest] = text.split("\n").filter((line) => !line.startsWith("<!-- Produced from") && !DEV_ONLY_TOPICS.has(/^- \*\*([a-z-]+)\*\*: /u.exec(line)?.[1] ?? ""));
  return `${title ?? ""}\n\n${BOX_NOTE}${boxLinks(rest.join("\n"))}`;
}

/** `dapple.md`: the start file, with the index of the topic files. */
export function generateDappleDoc(): string {
  return shipped("start");
}

/** One box doc per topic a box gets, with its index line's description as `readWhen`. */
export function generateDappleTopicDocs(): { filename: string; readWhen: string; content: string }[] {
  const holdsByTopic = new Map([...generateDappleDoc().matchAll(/^- \*\*([a-z-]+)\*\*: (.+?)\. Names: /gmu)].map((m) => [m[1], m[2]]));
  return DAPPLE_TOPICS.filter((topic) => !DEV_ONLY_TOPICS.has(topic)).map((topic) => {
    const content = shipped(topic);
    const holds = holdsByTopic.get(topic);
    invariant(holds !== undefined, `dapple.md has no index line for ${topic}`);
    return { filename: dappleBoxDoc(topic), readWhen: `dapple topic file, indexed in dapple.md: ${holds}.`, content };
  });
}

/** `dapple-msg-categories.md`: the mechanical migration a sketch written for the old message names follows. */
export function generateDappleMsgMigrationDoc(): string {
  if (!existsSync(DAPPLE_DIR)) return readFileSync(join(PACKAGE_ROOT, PACKAGE_DOCS_DIR_NAME, DAPPLE_MSG_MIGRATION_DOC), "utf8");
  const text = readFileSync(join(DAPPLE_DIR, "migrations", "msg-categories.md"), "utf8");
  return text.replaceAll("`cli run`, or `bbx figure run` in a box", "`bbx figure run <card>`");
}

const EXAMPLES_DIR = join(DAPPLE_DIR, "src", "examples");

const EXAMPLES_NOTE = `Whole dapple figures, one per technique, from dapple's
\`src/examples/\`. Each section gives what the example shows, its sketch, and
the events file its check runs (\`dapple-contract.md\`, "Events file"). In a box,
a figure's own events file runs with \`bbx figure run <card>\`
(\`card-figure.md\`, "Checking a dapple figure").
`;

/** A sketch's leading \`//\` comment, as prose, and the code after it. */
function splitHeader(source: string): { header: string; code: string } {
  const lines = source.split("\n");
  const end = lines.findIndex((line) => !line.startsWith("//"));
  const header = lines.slice(0, end).map((line) => line.replace(/^\/\/ ?/u, ""));
  return { header: boxNames(header.join("\n").trim()), code: lines.slice(end).join("\n").trim() };
}

function exampleSection(name: string): string {
  const { header, code } = splitHeader(readFileSync(join(EXAMPLES_DIR, `${name}-tea.ts`), "utf8"));
  const events = readFileSync(join(EXAMPLES_DIR, `${name}-tea-events.json`), "utf8").trim();
  return [`## ${name}`, header, `\`${name}-tea.ts\`:`, `\`\`\`ts\n${code}\n\`\`\``, `\`${name}-tea-events.json\`:`, `\`\`\`json\n${events}\n\`\`\``].join("\n\n");
}

/** Every example's name, from its \`<name>-tea.ts\` file, sorted. */
export function dappleExampleNames(): string[] {
  return readdirSync(EXAMPLES_DIR)
    .filter((file) => file.endsWith("-tea.ts"))
    .map((file) => file.slice(0, -"-tea.ts".length))
    .toSorted();
}

export function generateDappleExamplesDoc(): string {
  if (!existsSync(DAPPLE_DIR)) return readFileSync(join(PACKAGE_ROOT, PACKAGE_DOCS_DIR_NAME, "dapple-examples.md"), "utf8");
  const sections = dappleExampleNames().map((name) => exampleSection(name));
  return `${["# dapple examples", EXAMPLES_NOTE.trim(), ...sections].join("\n\n")}\n`;
}
