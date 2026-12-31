// # Box views render card text only through `Markdown`
//
// `checkViewMarkdown(source)` (`src/core/views/markdown-check/core.ts`) is the
// edit-time check that makes hand-rolled Markdown in a box view an error
// (`plan:todos-ui`, Track 6). The validation hooks run it after the
// compile check. It reports each problem with its line; the hook message ends
// with the rule and where to ask for more.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, containing } from "@ianbicking/tap-check/check";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { checkViewMarkdown, lintViewMarkdown } from "../../../src/core/views/markdown-check/core.js";
import { generateViewsDoc } from "../../../src/core/views/doc/core.js";

async function problems(source: string): Promise<string> {
  const found = await checkViewMarkdown(source);
  return found.length === 0 ? "ok" : found.map((p) => `${String(p.line)}: ${p.what}`).join("\n");
}

const IMPORT = "import { Markdown } from \"beebox/view-widgets\";\n";

// ## The guide's form passes
//
// A card's body as the children of `<Markdown>`, guarded by a truthiness test
// (`ViewCard.body` is optional):
void test("A card's body as the children of <Markdown>, guarded by a truthiness test (Vi...", async (t) => {
  t.check(
    await problems(IMPORT + `export default function V({ cards }) {
  return cards.map((card) => card.body ? <Markdown key={card.path} card={card}>{card.body}</Markdown> : null);
}`),
    "ok",
  );
});

// Other truthiness tests pass too, and so does a destructured `body` used the
// same way, `??` inside the children, and `Markdown` under another local name:
void test("Other truthiness tests pass too, and so does a destructured body used the sam...", async (t) => {
  t.check(
    await problems(IMPORT + `function A({ card }) { return card.body && <Markdown card={card}>{card.body ?? ""}</Markdown>; }
function B({ card }) { if (!card.body) return null; return card.body !== undefined ? "has text" : "none"; }
function C({ card }) { const { body, path } = card; return body ? <Markdown card={card}>{body}</Markdown> : <p>{path}</p>; }
function D() { return <div ref={(el) => el && document.body.append(el)} />; }`),
    "ok",
  );

  t.check(
    await problems(`import { Markdown as Prose } from "beebox/view-widgets";
export default ({ card }) => <Prose card={card}>{card.body!}</Prose>;`),
    "ok",
  );
});

// ## Searching a body passes
//
// A search box matches card text and shows none of it, so lowercasing a body or
// testing it with `.includes()` is no rendering, also when it is joined to other text first:
void test("Lowercasing a body or testing it with includes, to search it, passes", async (t) => {
  t.check(
    await problems(IMPORT + `const A = (c, q) => (c.title + " " + (c.hidden ? "" : c.body ?? "")).toLowerCase().includes(q);
const B = (c, q) => c.body?.toLocaleLowerCase().includes(q) || c.body.includes(q);
const C = ({ title, body }, q) => \`\${title} \${body ?? ""}\`.toLowerCase().includes(q);`),
    "ok",
  );
});

// The same joined text, shown or split instead of searched, fails:
void test("Joined text that is shown or split, not searched, fails", async (t) => {
  await t.checkText(
    await problems(IMPORT + `const A = ({ c }) => <p>{c.title + " " + c.body}</p>;
const B = ({ c }) => (c.title + c.body).split("\\n").map((line) => <p>{line}</p>);
const C = ({ c }) => <p>{\`\${c.title} \${c.body}\`}</p>;`),
    `2: reads \`c.body\` outside \`<Markdown>\`
3: reads \`c.body\` outside \`<Markdown>\`
4: reads \`c.body\` outside \`<Markdown>\``,
  );
});

// ## Reading a body any other way fails
//
// The old guide's `<p>{card.body}</p>`, the split-and-render pattern, a
// fallback that renders the raw text, and a destructured body rendered raw:
void test("The old guide's <p>{card.body}</p>, the split-and-render pattern, a fallback...", async (t) => {
  await t.checkText(
    await problems(IMPORT + `function A({ card }) { return <p>{card.body}</p>; }
function B({ card }) { return card.body.split("\\n\\n").map((para) => <p>{para}</p>); }
function C({ card }) { return <div>{card.body || "No text"}</div>; }
function D({ card: { body } }) { return <div>{body}</div>; }`),
    `2: reads \`card.body\` outside \`<Markdown>\`
3: reads \`card.body\` outside \`<Markdown>\`
4: reads \`card.body\` outside \`<Markdown>\`
5: uses \`body\` (a card's destructured \`body\`) outside \`<Markdown>\``,
  );
});

// A component named `Markdown` that does not come from `beebox/view-widgets`
// does not count:
void test("A component named Markdown that does not come from beebox/view-widgets does n...", async (t) => {
  t.check(
    await problems(`function Markdown({ children }) { return <pre>{children}</pre>; }
export default ({ card }) => <Markdown>{card.body}</Markdown>;`),
    "2: reads `card.body` outside `<Markdown>`",
  );
});

// ## The Markdoc delimiter in a literal fails
//
// A string, a template, and a regex (backslashes are ignored, so an escaped
// `\{%` still counts):
void test("A string, a template, and a regex (backslashes are ignored, so an escaped \\{%...", async (t) => {
  await t.checkText(
    await problems(`const OPEN = "{% todo %}";
const tag = (name) => \`{% \${name} %}\`;
const strip = (text) => text.replace(/\\{%[^%]*%\\}/g, "");`),
    `1: has the Markdoc delimiter \`{%\` in a literal
2: has the Markdoc delimiter \`{%\` in a literal
3: has the Markdoc delimiter \`{%\` in a literal`,
  );
});

// ## Importing a Markdown library fails
//
// Any subpath, a library family, `require`, and dynamic `import()`:
void test("Any subpath, a library family, require, and dynamic import():", async (t) => {
  await t.checkText(
    await problems(`import { marked } from "marked";
import ReactMarkdown from "react-markdown";
import remarkParse from "remark-parse";
import MarkdownIt from "markdown-it/lib/index.mjs";
const showdown = require("showdown");
const load = () => import("micromark");`),
    `1: imports \`marked\`
2: imports \`react-markdown\`
3: imports \`remark-parse\`
4: imports \`markdown-it/lib/index.mjs\`
5: imports \`showdown\`
6: imports \`micromark\``,
  );
});

// ## The view guide passes its own check
//
// Every `tsx` example in the generated view guide (`generateViewsDoc`,
// `src/core/views/doc/core.ts`) passes, so the guide cannot teach the form the
// check rejects:
void test("Every tsx example in the generated view guide (generateViewsDoc, src/core/vie...", async (t) => {
  const blocks = [...generateViewsDoc().matchAll(/`{3}tsx\n([\S\s]*?)`{3}/g)].flatMap((m) => m[1] ?? []);
  const failing: string[] = [];
  for (const block of blocks) if ((await checkViewMarkdown(block)).length > 0) failing.push(block.slice(0, 60));
  // The guide holds more than five examples (a sixth block exists) and teaches `<Markdown trusted card={card}>`.
  t.check(blocks.slice(5), containing([any(String)]));
  t.check(blocks, containing([any(String).includes("<Markdown trusted card={card}>")]));
  t.check(failing, []);
});

// ## The hook message
//
// `lintViewMarkdown(path, { root })` is what `bbx validate --hook` and the in-process
// hook call. A clean view gives `null`; a failing one names each problem and
// ends with the rule:
void test("lintViewMarkdown(path, { root }) is what bbx validate --hook and the in-proce...", async (t) => {
  t.teardown(async () => {
    try {
      await rm(dir, { recursive: true, force: true });
    } catch (error) {
      t.error(error);
    }
  });
  const dir = await mkdtemp(join(tmpdir(), "view-md-"));
  await writeFile(join(dir, "clean.tsx"), IMPORT + "export default ({ card }) => card.body ? <Markdown card={card}>{card.body}</Markdown> : null;");
  await writeFile(join(dir, "raw.tsx"), "export default ({ card }) => <p>{card.body}</p>;");
  t.check(await lintViewMarkdown(join(dir, "clean.tsx"), { root: dir }), null);

  t.check(await lintViewMarkdown(join(dir, "raw.tsx"), { root: dir }), `View renders Markdown by hand:
  line 1: reads \`card.body\` outside \`<Markdown>\`
Render card text with \`Markdown\` from \`beebox/view-widgets\`. If it lacks something this view needs, say so in \`_config/feedback/\`.`);
});

// ## Local helpers are checked too
//
// A view renders whatever the local files it imports render, so
// `lintViewMarkdown` follows relative imports (`import`, `export … from`,
// `import()`, `require()`; `.js` names the `.ts`/`.tsx` source; a directory
// names its `index`), transitively and within `root`, and names the helper
// that fails. The hooks also run it on a helper when the helper itself is
// edited.
void test("A view renders whatever the local files it imports render, so lintViewMarkdow...", async (t) => {
  t.teardown(async () => {
    try {
      await rm(box, { recursive: true, force: true });
    } catch (error) {
      t.error(error);
    }
  });
  const box = await mkdtemp(join(tmpdir(), "view-md-helpers-"));
  const views = join(box, "src", "views");
  await mkdir(join(views, "lib"), { recursive: true });
  await writeFile(join(views, "event.tsx"), `import { Md } from "./lib/prose";
export default ({ card }) => <Md card={card} />;`);
  await writeFile(join(views, "lib", "prose.tsx"), `import { strip } from "./strip.js";
export function Md({ card }) {
  return card.body ? strip(card.body).split("\\n\\n").map((p) => <p>{p}</p>) : null;
}`);
  await writeFile(join(views, "lib", "strip.ts"), `import "../event";
export const strip = (text) => text.replace(/\\{%[^%]*%\\}/g, "");`);
  await writeFile(join(views, "clean.tsx"), `import { Body } from "./lib/body";
export default ({ card }) => <Body card={card} />;`);
  await mkdir(join(views, "lib", "body"));
  await writeFile(join(views, "lib", "body", "index.tsx"), `import { Markdown } from "beebox/view-widgets";
export const Body = ({ card }) => card.body ? <Markdown card={card}>{card.body}</Markdown> : null;`);

  t.check(await lintViewMarkdown(join(views, "event.tsx"), { root: box }), `View renders Markdown by hand:
  src/views/lib/prose.tsx line 3: reads \`card.body\` outside \`<Markdown>\`
  src/views/lib/strip.ts line 2: has the Markdoc delimiter \`{%\` in a literal
Render card text with \`Markdown\` from \`beebox/view-widgets\`. If it lacks something this view needs, say so in \`_config/feedback/\`.`);

  // `strip.ts` imports `event.tsx` back; the walk visits each file once, so the
  // cycle ends. Checking the helper directly finds the same problems, reported
  // against the helper itself:

  t.check(await lintViewMarkdown(join(views, "lib", "strip.ts"), { root: box }), `View renders Markdown by hand:
  line 2: has the Markdoc delimiter \`{%\` in a literal
  src/views/lib/prose.tsx line 3: reads \`card.body\` outside \`<Markdown>\`
Render card text with \`Markdown\` from \`beebox/view-widgets\`. If it lacks something this view needs, say so in \`_config/feedback/\`.`);

  // A view whose helper renders through `Markdown` passes:

  t.check(await lintViewMarkdown(join(views, "clean.tsx"), { root: box }), null);
});
