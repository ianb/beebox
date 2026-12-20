// # dapple's sketch docs and examples reach a box agent
//
// Plans: `plan:dapple-examples.subplan`, Track F, and
// `plan:dapple-doc-staging`, track 5. dapple's `docs/start.md` ships
// as `dapple.md` and each topic file `docs/<topic>.md` as
// `dapple-<topic>.md`, except the dev-only references; only `dapple.md`
// gets a row in the box-docs index, and every shipped topic file goes to the
// public export with a `readWhen`.
// The pictures in its `docs/` ship beside them as `dapple-<name>`.
// `dapple-examples.md` holds a section for every example, and every
// example link in the docs and README.md names one that exists. In the box
// docs every link lands on a box doc and heading that exist, and no link is
// lost to the rewrite.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import * as fs from "node:fs";
import * as path from "node:path";
import { PACKAGE_ROOT } from "../../../src/lib/package-root.js";
import { sha256Hex } from "../../../src/lib/content-hash.js";
import {
  DAPPLE_DOC_IMAGES,
  DAPPLE_TOPICS,
  dappleBoxDoc,
  dappleExampleNames,
  generateDappleDoc,
  generateDappleDocImages,
  generateDappleExamplesDoc,
  generateDappleTopicDocs,
} from "../../../src/core/docs-gen/package-docs/dapple-doc.js";
import { engineDocEntries, engineDocs } from "../../../src/core/docs-gen/package-docs/core.js";

/** The topics a box does not get (dapple-doc.ts, DEV_ONLY_TOPICS). */
const DEV_ONLY: (typeof DAPPLE_TOPICS)[number][] = ["references"];

const DAPPLE = path.join(PACKAGE_ROOT, "..", "dapple");
const EXAMPLE_LINK = /]\((?:\.\.?\/)+src\/examples\/([\w-]+)\/(?:figure\.ts|inputs\.json)\)/g;
const BOX_LINK = /]\(dapple-examples\.md#([\w-]+)\)/g;
const LINK = /]\(([^\s)]+)\)/g;

const linked = (text: string, pattern: RegExp): string[] => [...text.matchAll(pattern)].map((m) => m[1] ?? "");
const distinct = (names: readonly string[]): string[] => [...new Set(names)].toSorted();
const read = (rel: string): string => fs.readFileSync(path.join(DAPPLE, rel), "utf8");
const EXAMPLES = ["answer-box", "bounce", "brush-samples", "brushes", "callouts", "creature", "effects", "images", "lamps", "looks", "motion", "night-room", "orbit", "paint", "paint-mixing", "pan-zoom", "pendulum", "pinwheel", "regions", "scale", "shader", "sound", "town-map"];
const produced = (): string[] => fs.readdirSync(path.join(DAPPLE, "docs")).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -".md".length));

/** The dapple box docs, by box-docs file name. */
const boxDocs = (): Map<string, string> =>
  new Map([["dapple.md", generateDappleDoc()], ...generateDappleTopicDocs().map((d) => [d.filename, d.content] as const)]);

/** GitHub-style anchors of a Markdown file's headings. */
const anchors = (markdown: string): Set<string> =>
  new Set(linked(markdown, /^#{1,6} (.+)$/gm).map((h) => h.toLowerCase().replaceAll("`", "").replaceAll(/[^\d a-z-]/g, "").trim().replaceAll(" ", "-")));

void test("the topic list is dapple's docs/ less start.md", async (t) => {
  t.check(produced().filter((n) => n !== "start").toSorted(), [...DAPPLE_TOPICS].toSorted());
});

void test("the pictures are dapple's docs/ files other than Markdown, each shipped with its bytes", async (t) => {
  const pictures = fs.readdirSync(path.join(DAPPLE, "docs")).filter((f) => !f.endsWith(".md"));
  t.check(pictures.toSorted(), [...DAPPLE_DOC_IMAGES].toSorted());
  t.check(
    generateDappleDocImages().map((i) => ({ filename: i.filename, sha256: sha256Hex(i.bytes) })),
    DAPPLE_DOC_IMAGES.map((name) => ({ filename: `dapple-${name}`, sha256: sha256Hex(fs.readFileSync(path.join(DAPPLE, "docs", name))) })),
  );
});

void test("the examples doc has a section for every example, in name order", async (t) => {
  t.check(dappleExampleNames(), EXAMPLES);
  t.check(linked(generateDappleExamplesDoc(), /^## ([\w-]+)$/gm), EXAMPLES);
});

// A link to an example that was renamed or retired fails here; the lists also
// show which examples the docs link.
void test("every example link in docs/ and README.md names an example that exists", async (t) => {
  const inDocs = distinct(produced().flatMap((n) => linked(read(`docs/${n}.md`), EXAMPLE_LINK)));
  t.check(inDocs, EXAMPLES);
  t.check(distinct(linked(read("README.md"), EXAMPLE_LINK)).filter((n) => !EXAMPLES.includes(n)), []);
});

void test("in the box docs, every link lands on a box doc and heading that exist, and none is dropped", async (t) => {
  const docs = boxDocs();
  const examples = generateDappleExamplesDoc();
  const others = new Map([["dapple-examples.md", examples], ["card-figure.md", "## Checking a dapple figure\n"], ...generateDappleDocImages().map((i) => [i.filename, ""] as const)]);
  const broken: string[] = [];
  const dropped: string[] = [];
  for (const [file, content] of docs) {
    for (const target of linked(content, LINK)) {
      if (/^[a-z]+:/u.test(target)) continue;
      const [name = "", anchor] = target.split("#");
      const doc = name === "" ? content : (docs.get(name) ?? others.get(name));
      if (doc === undefined || (anchor !== undefined && !anchors(doc).has(anchor))) broken.push(`${file}: ${target}`);
    }
    const source = file === "dapple.md" ? "start" : file.slice("dapple-".length, -".md".length);
    // A link into the checkout (README.md, src/) becomes plain text by design; any other lost link is a bug.
    // The box's dapple.md leaves out the dev-only topics' index lines and their links.
    const sourceText = read(`docs/${source}.md`).split("\n").filter((l) => !DEV_ONLY.some((topic) => l.startsWith(`- **${topic}** [`))).join("\n");
    const kept = linked(sourceText, LINK).filter((l) => !l.startsWith("../") || l.startsWith("../src/examples/"));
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

void test("only dapple.md is indexed; each topic file is exported with its index line as readWhen", async (t) => {
  const index = engineDocs().find((d) => d.filename === "README.md")?.content ?? "";
  t.check(linked(index, /^\| `(dapple[\w-]*\.md)` \|/gm), ["dapple.md", "dapple-examples.md"]);
  const entries = new Map(engineDocEntries().map((e) => [e.doc.filename, e.readWhen]));
  const start = generateDappleDoc();
  const fromIndex = DAPPLE_TOPICS.filter((topic) => {
    const holds = /\[(.+)\]\(/u.exec(start.split("\n").find((l) => l.startsWith(`- **${topic}** [`)) ?? "")?.[1];
    return holds !== undefined && entries.get(dappleBoxDoc(topic)) === `dapple topic file, indexed in dapple.md: ${holds}.`;
  });
  // The dev-only topic: references (it needs a checkout's cli and an image model); dapple-doc.ts, DEV_ONLY_TOPICS.
  t.check(DAPPLE_TOPICS.filter((topic) => !fromIndex.includes(topic)), DEV_ONLY);
  t.check([...entries.keys()].filter((f) => DEV_ONLY.some((topic) => f.includes(topic))), []);
  t.check(linked(start, /(references\.md)/g), []);
});
