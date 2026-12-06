// # canvas-loop's sketch docs and examples reach a box agent
//
// Plans: `plan:canvas-loop-examples.subplan`, Track F, and
// `plan:canvas-loop-doc-staging`, track 5. canvas-loop's `docs/start.md` ships
// as `canvas-loop.md` and each topic file `docs/<topic>.md` as
// `canvas-loop-<topic>.md`, except the dev-only embed-html; only `canvas-loop.md`
// gets a row in the box-docs index, and every shipped topic file goes to the
// public export with a `readWhen`.
// `canvas-loop-examples.md` holds a section for every example, and every
// example link in the docs and README.md names one that exists. In the box
// docs every link lands on a box doc and heading that exist, and no link is
// lost to the rewrite.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import * as fs from "node:fs";
import * as path from "node:path";
import { PACKAGE_ROOT } from "../../../src/lib/package-root.js";
import {
  CANVAS_LOOP_TOPICS,
  canvasLoopBoxDoc,
  canvasLoopExampleNames,
  generateCanvasLoopDoc,
  generateCanvasLoopExamplesDoc,
  generateCanvasLoopTopicDocs,
} from "../../../src/core/docs-gen/package-docs/canvas-loop-doc.js";
import { engineDocEntries, engineDocs } from "../../../src/core/docs-gen/package-docs/core.js";

/** The topics a box does not get (canvas-loop-doc.ts, DEV_ONLY_TOPICS). */
const DEV_ONLY: (typeof CANVAS_LOOP_TOPICS)[number][] = ["embed-html", "references"];

const CANVAS_LOOP = path.join(PACKAGE_ROOT, "..", "canvas-loop");
const EXAMPLE_LINK = /]\((?:\.\.?\/)+src\/examples\/([\w-]+?)-tea(?:-events\.json|\.ts)\)/g;
const BOX_LINK = /]\(canvas-loop-examples\.md#([\w-]+)\)/g;
const LINK = /]\(([^\s)]+)\)/g;

const linked = (text: string, pattern: RegExp): string[] => [...text.matchAll(pattern)].map((m) => m[1] ?? "");
const distinct = (names: readonly string[]): string[] => [...new Set(names)].toSorted();
const read = (rel: string): string => fs.readFileSync(path.join(CANVAS_LOOP, rel), "utf8");
const EXAMPLES = ["answer-box", "backdrop", "bounce", "brushes", "creature", "effects", "images", "lamps", "looks", "map-cards", "motion", "night-room", "orbit", "paint", "paint-mixing", "pan-zoom", "pendulum", "scale", "shader", "sound"];
const produced = (): string[] => fs.readdirSync(path.join(CANVAS_LOOP, "docs")).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -".md".length));

/** The canvas-loop box docs, by box-docs file name. */
const boxDocs = (): Map<string, string> =>
  new Map([["canvas-loop.md", generateCanvasLoopDoc()], ...generateCanvasLoopTopicDocs().map((d) => [d.filename, d.content] as const)]);

/** GitHub-style anchors of a Markdown file's headings. */
const anchors = (markdown: string): Set<string> =>
  new Set(linked(markdown, /^#{1,6} (.+)$/gm).map((h) => h.toLowerCase().replaceAll("`", "").replaceAll(/[^\d a-z-]/g, "").trim().replaceAll(" ", "-")));

void test("the topic list is canvas-loop's docs/ less start.md", async (t) => {
  t.check(produced().filter((n) => n !== "start").toSorted(), [...CANVAS_LOOP_TOPICS].toSorted());
});

void test("the examples doc has a section for every example, in name order", async (t) => {
  t.check(canvasLoopExampleNames(), EXAMPLES);
  t.check(linked(generateCanvasLoopExamplesDoc(), /^## ([\w-]+)$/gm), EXAMPLES);
});

// A link to an example that was renamed or retired fails here; the lists also
// show which examples the docs link.
void test("every example link in docs/ and README.md names an example that exists", async (t) => {
  const inDocs = distinct(produced().flatMap((n) => linked(read(`docs/${n}.md`), EXAMPLE_LINK)));
  t.check(inDocs, ["answer-box", "backdrop", "bounce", "brushes", "creature", "effects", "images", "lamps", "looks", "map-cards", "motion", "night-room", "orbit", "paint", "paint-mixing", "pan-zoom", "pendulum", "scale", "shader", "sound"]);
  t.check(distinct(linked(read("README.md"), EXAMPLE_LINK)).filter((n) => !EXAMPLES.includes(n)), []);
});

void test("in the box docs, every link lands on a box doc and heading that exist, and none is dropped", async (t) => {
  const docs = boxDocs();
  const examples = generateCanvasLoopExamplesDoc();
  const others = new Map([["canvas-loop-examples.md", examples], ["card-figure.md", "## Checking a canvas-loop figure\n"]]);
  const broken: string[] = [];
  const dropped: string[] = [];
  for (const [file, content] of docs) {
    for (const target of linked(content, LINK)) {
      if (/^[a-z]+:/u.test(target)) continue;
      const [name = "", anchor] = target.split("#");
      const doc = name === "" ? content : (docs.get(name) ?? others.get(name));
      if (doc === undefined || (anchor !== undefined && !anchors(doc).has(anchor))) broken.push(`${file}: ${target}`);
    }
    const source = file === "canvas-loop.md" ? "start" : file.slice("canvas-loop-".length, -".md".length);
    // A link into the checkout (README.md, src/) becomes plain text by design; any other lost link is a bug.
    // The box's canvas-loop.md leaves out the dev-only topics' index lines and their links.
    const sourceText = read(`docs/${source}.md`).split("\n").filter((l) => !DEV_ONLY.some((topic) => l.startsWith(`- **${topic}**: `))).join("\n");
    const kept = linked(sourceText, LINK).filter((l) => !l.startsWith("../") || l.startsWith("../src/examples/") || l === "../README.md#events-file");
    if (kept.length !== linked(content, LINK).length) dropped.push(file);
  }
  t.check({ broken, dropped }, { broken: [], dropped: [] });
  // Every example the docs link reaches the box as a section of the examples doc.
  t.check(distinct([...docs.values()].flatMap((c) => linked(c, BOX_LINK))), distinct(produced().flatMap((n) => linked(read(`docs/${n}.md`), EXAMPLE_LINK))));
  // No checkout path or produced-file name is left for the box agent.
  const all = [...docs.values()].join("\n");
  t.check(linked(all, EXAMPLE_LINK), []);
  t.check(linked(all, /]\((\.\.\/[^)]*)\)/g), []);
  t.check(linked(all, /<!-- (Produced from)/g), []);
});

void test("only canvas-loop.md is indexed; each topic file is exported with its index line as readWhen", async (t) => {
  const index = engineDocs().find((d) => d.filename === "README.md")?.content ?? "";
  t.check(linked(index, /^\| `(canvas-loop[\w-]*\.md)` \|/gm), ["canvas-loop.md", "canvas-loop-examples.md"]);
  const entries = new Map(engineDocEntries().map((e) => [e.doc.filename, e.readWhen]));
  const start = generateCanvasLoopDoc();
  const fromIndex = CANVAS_LOOP_TOPICS.filter((topic) => {
    const holds = /: (.+?)\. Names: /u.exec(start.split("\n").find((l) => l.startsWith(`- **${topic}**: `)) ?? "")?.[1];
    return holds !== undefined && entries.get(canvasLoopBoxDoc(topic)) === `canvas-loop topic file, indexed in canvas-loop.md: ${holds}.`;
  });
  // The dev-only topics: embed-html (a box figure is mounted by its factory, not by a page) and references (it needs a
  // checkout's cli and an image model); canvas-loop-doc.ts, DEV_ONLY_TOPICS.
  t.check(CANVAS_LOOP_TOPICS.filter((topic) => !fromIndex.includes(topic)), DEV_ONLY);
  t.check([...entries.keys()].filter((f) => DEV_ONLY.some((topic) => f.includes(topic))), []);
  t.check(linked(start, /(embed-html|references\.md)/g), []);
});
