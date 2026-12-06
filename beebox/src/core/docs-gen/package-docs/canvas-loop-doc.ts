/**
 * canvas-loop's own sketch docs (its `docs/`: `start.md` and one topic file per
 * feature, produced from its facts base) and its examples (src/examples/),
 * shipped as box docs so a box agent writing a canvas-loop figure can read the
 * API and whole working figures without the engine's source checkout.
 * `start.md` becomes `canvas-loop.md` and each topic file `canvas-loop-<topic>.md`.
 * Read from the sibling `canvas-loop/` package at build time; doc names are
 * rewritten to the box-docs names (an example link to its section of
 * `canvas-loop-examples.md`), and other links into canvas-loop's source tree
 * become plain text. A packed install has no sibling `canvas-loop/`: there the
 * copy built into its `box-docs/` is used, so the topic names are a constant.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PACKAGE_ROOT } from "../../../lib/package-root.js";
import { invariant } from "../../../shared/invariant.js";
import { PACKAGE_DOCS_DIR_NAME } from "../shared.js";
import { CANVAS_LOOP_MSG_MIGRATION_DOC } from "../../figure-sketch-check.js";

export { CANVAS_LOOP_MSG_MIGRATION_DOC };

const CANVAS_LOOP_DIR = join(PACKAGE_ROOT, "..", "canvas-loop");

/** canvas-loop's topic files (`docs/<topic>.md`), in its start file's index order. A test checks this against `docs/`. */
export const CANVAS_LOOP_TOPICS = [
  "contract", "input-messages", "input-hits", "input-params", "embed-html", "html-layer",
  "draw-basics", "draw-styles", "draw-shapes", "draw-text", "draw-layout", "draw-pictures", "draw-images", "stills",
  "motion", "animation-principles", "helpers", "references", "sound-voices", "sound-samples", "perf",
  "brush-strokes", "brush-gestures", "effects", "effect-shader", "pixel-art", "print-styles", "effect-glow", "light",
] as const;

/**
 * Topics a box does not get. `embed-html` mounts a sketch in an HTML page the author writes; a box figure is
 * mounted by its default-export factory through `cl` (`card-figure.md`), which drops `inspect`, so the page-key
 * and page-control recipes would not work. `references` needs a checkout's `cli partmap` and an image model, which a box
 * does not have. Their index lines are left out of `canvas-loop.md` too.
 */
const DEV_ONLY_TOPICS = new Set<string>(["embed-html", "references"]);

/** The box-docs file name of a canvas-loop doc (`start` or a topic). */
export const canvasLoopBoxDoc = (name: string): string => (name === "start" ? "canvas-loop.md" : `canvas-loop-${name}.md`);

const BOX_NOTE = `> **In a box:** this is part of canvas-loop's own reference, written for its
> development checkout; \`canvas-loop.md\` is its start and index. In a box,
> check a figure with \`bbx figure run <card>\` (\`card-figure.md\`, "Checking a
> canvas-loop figure"; \`bbx figure run --help\` lists its flags, among them
> \`--events\`, \`--frames\`, \`--params\`, \`--scene\` and \`--out\`, which keeps a run in a new
> folder under \`_tmp/\`). The \`pnpm … cli run\` recipes, their other flags (\`--seed\`, \`--fps\`,
> \`--timing\`, \`--ratio\`, \`--outline\`, \`--zoom\`), \`cli diff\`, \`cli animate\` and \`cli sheet\` exist only in the checkout. So does
> \`mountSketch\` with \`inspect\` (\`figure.surface\`, \`figure.runtime\`): a box
> figure is mounted by its default-export factory. The import rule is the
> checkout's lint: a box figure may also import shared box code and JSON
> (\`card-figure.md\`, "Sharing code and data between figures and views").
`;

const DOC_NAMES = new Set<string>(["start", ...CANVAS_LOOP_TOPICS]);

/** Rename canvas-loop doc names (`perf.md`, `docs/perf.md`; not part of another path or name) to their box-docs names. */
const boxNames = (text: string): string =>
  text.replace(/(?<![\w.-])(?:docs\/)?([a-z][a-z-]*)\.md\b/gu, (m, name: string) => (DOC_NAMES.has(name) ? canvasLoopBoxDoc(name) : m));

/** Rewrite a produced doc's links (relative to `docs/`) for box-docs. */
function boxLinks(markdown: string): string {
  return boxNames(markdown)
    .replaceAll("](../README.md#events-file)", "](card-figure.md#checking-a-canvas-loop-figure)")
    .replace(/\]\(\.\.\/src\/examples\/([\w-]+)-tea(?:-events\.json|\.ts)\)/gu, "](canvas-loop-examples.md#$1)")
    .replace(/\[([^\]]+)\]\(\.\.\/[^)]*\)/gu, "$1");
}

function shipped(name: string): string {
  const boxDoc = canvasLoopBoxDoc(name);
  if (!existsSync(CANVAS_LOOP_DIR)) return readFileSync(join(PACKAGE_ROOT, PACKAGE_DOCS_DIR_NAME, boxDoc), "utf8");
  const text = readFileSync(join(CANVAS_LOOP_DIR, "docs", `${name}.md`), "utf8");
  // The produced files' second line says where to edit them, which a box cannot; a dev-only topic's index line goes too.
  const [title, ...rest] = text.split("\n").filter((line) => !line.startsWith("<!-- Produced from") && !DEV_ONLY_TOPICS.has(/^- \*\*([a-z-]+)\*\*: /u.exec(line)?.[1] ?? ""));
  return `${title ?? ""}\n\n${BOX_NOTE}${boxLinks(rest.join("\n"))}`;
}

/** `canvas-loop.md`: the start file, with the index of the topic files. */
export function generateCanvasLoopDoc(): string {
  return shipped("start");
}

/** One box doc per topic a box gets, with its index line's description as `readWhen`. */
export function generateCanvasLoopTopicDocs(): { filename: string; readWhen: string; content: string }[] {
  const holdsByTopic = new Map([...generateCanvasLoopDoc().matchAll(/^- \*\*([a-z-]+)\*\*: (.+?)\. Names: /gmu)].map((m) => [m[1], m[2]]));
  return CANVAS_LOOP_TOPICS.filter((topic) => !DEV_ONLY_TOPICS.has(topic)).map((topic) => {
    const content = shipped(topic);
    const holds = holdsByTopic.get(topic);
    invariant(holds !== undefined, `canvas-loop.md has no index line for ${topic}`);
    return { filename: canvasLoopBoxDoc(topic), readWhen: `canvas-loop topic file, indexed in canvas-loop.md: ${holds}.`, content };
  });
}

/** `canvas-loop-msg-categories.md`: the mechanical migration a sketch written for the old message names follows. */
export function generateCanvasLoopMsgMigrationDoc(): string {
  if (!existsSync(CANVAS_LOOP_DIR)) return readFileSync(join(PACKAGE_ROOT, PACKAGE_DOCS_DIR_NAME, CANVAS_LOOP_MSG_MIGRATION_DOC), "utf8");
  const text = readFileSync(join(CANVAS_LOOP_DIR, "migrations", "msg-categories.md"), "utf8");
  return text.replaceAll("`cli run`, or `bbx figure run` in a box", "`bbx figure run <card>`");
}

const EXAMPLES_DIR = join(CANVAS_LOOP_DIR, "src", "examples");

const EXAMPLES_NOTE = `Whole canvas-loop figures, one per technique, from canvas-loop's
\`src/examples/\`. Each section gives what the example shows, its sketch, and
the events file its check runs (\`canvas-loop-contract.md\`, "Events file"). In a box,
a figure's own events file runs with \`bbx figure run <card>\`
(\`card-figure.md\`, "Checking a canvas-loop figure").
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
export function canvasLoopExampleNames(): string[] {
  return readdirSync(EXAMPLES_DIR)
    .filter((file) => file.endsWith("-tea.ts"))
    .map((file) => file.slice(0, -"-tea.ts".length))
    .toSorted();
}

export function generateCanvasLoopExamplesDoc(): string {
  if (!existsSync(CANVAS_LOOP_DIR)) return readFileSync(join(PACKAGE_ROOT, PACKAGE_DOCS_DIR_NAME, "canvas-loop-examples.md"), "utf8");
  const sections = canvasLoopExampleNames().map((name) => exampleSection(name));
  return `${["# canvas-loop examples", EXAMPLES_NOTE.trim(), ...sections].join("\n\n")}\n`;
}
