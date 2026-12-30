// # bbx view render-one: card states and the settled render
//
// After the first frame, each check state renders again in a DOM with effects
// run and `readFile` answered from the box, so a view that crashes once its
// data loads fails. A view that renders card types also renders with one card
// of each type as `params.path`. A state still loading at its budget, or one
// that writes, is reported as partly checked on stdout; it does not fail
// (plan:view-check-settled-render;
// issues/closed/bugs/2026-11-09-view-check-passes-views-that-crash-after-load.md).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, str } from "@ianbicking/tap-check/check";
import { makeTmpBox, type TmpBox } from "../../../helpers/test-helpers.js";
import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const PKG = process.cwd();

/** A box with one view, `src/views/v.tsx`, and the given files. */
async function boxWithView({ view, files }: { view: string; files?: Record<string, string> }): Promise<TmpBox> {
  const box = await makeTmpBox({ deps: true, git: true });
  const full = join(box.root, "src", "views", "v.tsx");
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, view);
  for (const [file, content] of Object.entries(files ?? {})) await box.write(file, content);
  return box;
}

/** Run the built CLI with `args` in the box. */
function runCli(boxRoot: string, args: readonly string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(PKG, "dist/cli.mjs"), ...args], { cwd: boxRoot });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += String(d); });
    child.stderr.on("data", (d) => { stderr += String(d); });
    child.on("close", (code) => { resolve({ code, stdout, stderr }); });
  });
}

/** Run the built CLI's `view render-one v` in the box. */
function renderOne(boxRoot: string): ReturnType<typeof runCli> {
  return runCli(boxRoot, ["view", "render-one", "v"]);
}

const HEAD = `import { useEffect, useState } from "react";
export const name = "V";
export const dependencies = [];
export const modes = ["page"];
`;

// The reported case: the view reads a file in an effect, shows a loading
// state until then, and reads a `const` before its declaration once loaded.
void test("a view that crashes after readFile resolves fails, naming the state", async (t) => {
  const box = await boxWithView({ view: `${HEAD}
export default function V({ readFile }) {
  const [text, setText] = useState(null);
  useEffect(() => { void readFile("_content/data.txt").then(setText); }, [readFile]);
  if (text === null) return <p aria-busy="true">Loading</p>;
  const count = lines.length;
  const lines = text.split("\\n");
  return <p>{count}</p>;
}
`, files: { "_content/data.txt": "a\nb\n" } });
  t.teardown(() => box.cleanup());
  t.check(await renderOne(box.root), {
    code: 1,
    stdout: "",
    stderr: str`View render failed [no card, after effects]: ReferenceError: Cannot access 'lines' before initialization
ReferenceError: Cannot access 'lines' before initialization
${any(String).includes("views/v.tsx")}
`,
  });
});

// `readFile` takes an HTTP byte range, as in the app: `end` is inclusive, a
// negative `start` is a tail, and a start past the end rejects (the route's
// 416). The view throws what it read, so the error shows it.
void test("readFile answers byte ranges as the app does", async (t) => {
  const box = await boxWithView({ view: `${HEAD}
export default function V({ readFile }) {
  const [got, setGot] = useState(null);
  useEffect(() => {
    void Promise.all([
      readFile("_content/data.txt", { start: 1, end: 3 }),
      readFile("_content/data.txt", { start: -2 }),
      readFile("_content/data.txt", { start: 99 }).catch((e) => e.name),
    ]).then(setGot);
  }, [readFile]);
  if (got !== null) throw new Error(got.join("|"));
  return null;
}
`, files: { "_content/data.txt": "abcdef" } });
  t.teardown(() => box.cleanup());
  const r = await renderOne(box.root);
  t.check(r.stderr.split("\n")[0], "View render failed [no card, after effects]: Error: bcd|ef|RangeNotSatisfiableError");
});

// A card-type view's "card not found" branch passes; the same view with a real
// card as `params.path` fails. The sample is the first card of the type by path.
void test("a card-type view also renders with a card of its type, and fails there", async (t) => {
  const box = await boxWithView({ view: `export const name = "V";
export const dependencies = ["_content/**/*.doc.card"];
export const rendersCardTypes = ["doc"];
export const modes = ["page"];
export default function V({ cards, params }) {
  const card = cards.find((c) => c.path === params.path);
  if (card === undefined) return <p>Card not found</p>;
  return <h1>{card.frontmatter.missing.title}</h1>;
}
`, files: {
    "_content/notes/B.doc.card": "---\ntitle: B\n---\nBody\n",
    "_content/notes/A.doc.card": "---\ntitle: A\n---\nBody\n",
  } });
  t.teardown(() => box.cleanup());
  const r = await renderOne(box.root);
  t.check(r.stderr.split("\n")[0], "View render failed [_content/notes/A.doc.card, first frame]: TypeError: Cannot read properties of undefined (reading 'title')");
});

// A source in trusted card text asks the app for the source card's title. The
// check has no server, so the chip keeps the title from the filename.
void test("trusted card text that names a source renders", async (t) => {
  const box = await boxWithView({ view: `import { Markdown } from "beebox/view-widgets";
export const name = "V";
export const dependencies = ["_content/**/*.doc.card"];
export const modes = ["page"];
export default function V({ cards }) {
  return <Markdown trusted card={cards[0]}>{cards[0].body}</Markdown>;
}
`, files: { "_content/A.doc.card": "---\ntitle: A\n---\nPlanted in May. {% source ref=\"/_content/Garden_Log.doc.card\" /%}\n" } });
  t.teardown(() => box.cleanup());
  t.check(await renderOne(box.root), { code: 0, stdout: "", stderr: "" });
});

// A view that writes, or renders a card type the box has no card of, rendered
// without error but was not fully checked: it exits 0 and says why on stdout.
// A timer left running does not hold the process to its timeout.
void test("a view that writes, or lacks a sample card, exits 0 and is reported partly checked", async (t) => {
  const box = await boxWithView({ view: `${HEAD}
export const rendersCardTypes = ["menu"];
export default function V({ writeFile }) {
  useEffect(() => { void writeFile("_content/out.txt", { content: "x" }); }, [writeFile]);
  useEffect(() => { setInterval(() => {}, 1000); }, []);
  return <p aria-busy="true">Loading</p>;
}
` });
  t.teardown(() => box.cleanup());
  const started = Date.now();
  const r = await renderOne(box.root);
  t.check({ ...r, quick: Date.now() - started < 20_000 }, {
    code: 0,
    stdout: "bbx-view-check partial: no menu card among the cards the view receives (its dependencies); not checked with one\nbbx-view-check partial: no card: 1 write not performed\n",
    stderr: "",
    quick: true,
  });
});

// The check does not call adapters: `adapterFetch` rejects, and the view's
// error handling runs as it would on a failed call.
void test("adapterFetch rejects, and the view handles it", async (t) => {
  const box = await boxWithView({ view: `${HEAD}
export default function V({ adapterFetch }) {
  const [state, setState] = useState("waiting");
  useEffect(() => { void adapterFetch("openai", { path: "/v1/models" }).catch((e) => { setState(e.name); }); }, [adapterFetch]);
  return <p>{state}</p>;
}
` });
  t.teardown(() => box.cleanup());
  // The adapter rejection settles the render at once: no partial remark.
  t.check(await renderOne(box.root), { code: 0, stdout: "", stderr: "" });
});

// A rejection the view leaves uncaught (here, a read of a path outside the box
// content) is a console error in the app, not a crash. The check reports it as
// partly checked and goes on.
void test("an uncaught readFile rejection is reported, not a crash", async (t) => {
  const box = await boxWithView({ view: `${HEAD}
export default function V({ readFile }) {
  useEffect(() => { void readFile("AGENTS.md"); }, [readFile]);
  return <p>ok</p>;
}
` });
  t.teardown(() => box.cleanup());
  t.check(await renderOne(box.root), {
    code: 0,
    stdout: "bbx-view-check partial: no card: uncaught outside render: PathOutsideBoxError: readFile: AGENTS.md is not a box content path\n",
    stderr: "",
  });
});

// A sample card must be one the view receives: the app passes only its
// dependency cards. A view whose dependencies do not select its card type is
// reported, not passed on its not-found branch.
void test("a card type outside the view's dependencies is reported, not sampled", async (t) => {
  const box = await boxWithView({ view: `export const name = "V";
export const dependencies = [];
export const rendersCardTypes = ["doc"];
export const modes = ["page"];
export default function V({ cards, params }) {
  return <p>{cards.some((c) => c.path === params.path) ? "card" : "Card not found"}</p>;
}
`, files: { "_content/notes/A.doc.card": "---\ntitle: A\n---\nBody\n" } });
  t.teardown(() => box.cleanup());
  t.check(await renderOne(box.root), {
    code: 0,
    stdout: "bbx-view-check partial: no doc card among the cards the view receives (its dependencies); not checked with one\n",
    stderr: "",
  });
});

// A view's `checkStates` export adds named states after the automatic ones; a
// failure names the state. A declared card that is gone is partly checked
// (plan:view-declared-check-states).
void test("a declared state renders with its params and fails by name; a gone card is reported", async (t) => {
  const box = await boxWithView({ view: `export const name = "V";
export const dependencies = ["_content/**/*.doc.card"];
export const rendersCardTypes = ["doc"];
export const modes = ["page"];
export const checkStates = [
  { name: "selected", path: "_content/notes/A.doc.card", params: { select: "x" } },
  { name: "moved", path: "_content/notes/Gone.doc.card" },
];
export default function V({ params }) {
  if (params.select === "x") throw new Error("selection " + params.path);
  return <p>ok</p>;
}
`, files: { "_content/notes/A.doc.card": "---\ntitle: A\n---\nBody\n" } });
  t.teardown(() => box.cleanup());
  const r = await renderOne(box.root);
  t.check({ ...r, stderr: r.stderr.split("\n")[0] }, {
    code: 1,
    stdout: "bbx-view-check partial: state moved: _content/notes/Gone.doc.card is not among the cards the view receives; not checked\n",
    stderr: "View render failed [selected, first frame]: Error: selection _content/notes/A.doc.card",
  });
});

// A malformed export is a metadata error, and the check fails on it rather
// than rendering the view with its metadata dropped.
void test("a malformed checkStates export fails the check", async (t) => {
  const box = await boxWithView({ view: `${HEAD}
export const checkStates = [{ name: "Has Space", path: "_content/A.doc.card" }];
export default function V() { return <p>ok</p>; }
` });
  t.teardown(() => box.cleanup());
  t.check(await renderOne(box.root), {
    code: 1,
    stdout: "",
    stderr: "View metadata export is invalid: checkStates.0.name: use lowercase letters, digits and hyphens\n",
  });
});

// `bbx view states` prints the page path that opens each declared state. When
// another view is the default for the card's type, the path names this one.
void test("bbx view states prints each state's page path", async (t) => {
  const box = await boxWithView({ view: `export const name = "V";
export const dependencies = ["_content/**/*.card"];
export const rendersCardTypes = ["doc", "menu"];
export const checkStates = [
  { name: "selected", path: "_content/notes/A b.doc.card", params: { select: "x&y" } },
  { name: "plain", path: "_content/notes/A b.doc.card" },
  { name: "elsewhere", path: "_content/M.menu.card" },
];
export default function V() { return <p>ok</p>; }
`, files: { "src/views/a-menu.tsx": "export const rendersCardTypes = [\"menu\"];\nexport default function M() { return <p>m</p>; }\n" } });
  t.teardown(() => box.cleanup());
  t.check(await runCli(box.root, ["view", "states", "v"]), {
    code: 0,
    stdout: "selected  /views/_content/notes/A%20b.doc.card?select=x%26y\nplain  /views/_content/notes/A%20b.doc.card\nelsewhere  /views/_content/M.menu.card?view=v\n",
    stderr: "",
  });
});

// With `--snapshot <path>`, a passing view leaves each state's settled DOM
// there for advice: the container's HTML after effects and data, and the
// <style> elements in the head. A failing view leaves none.
void test("a passing view writes its settled DOM per state; a failing one writes nothing", async (t) => {
  const box = await boxWithView({ view: `${HEAD}
export default function V({ readFile }) {
  const [text, setText] = useState(null);
  useEffect(() => {
    const style = document.createElement("style");
    style.textContent = ".w { overflow-x: auto }";
    document.head.appendChild(style);
    void readFile("_content/data.txt").then(setText);
  }, [readFile]);
  return text === null ? <p>Loading</p> : <div className="w">{text}</div>;
}
`, files: { "_content/data.txt": "loaded" } });
  t.teardown(() => box.cleanup());
  const snapshot = join(box.root, "snapshot.json");
  t.check(await runCli(box.root, ["view", "render-one", "v", "--snapshot", snapshot]), { code: 0, stdout: "", stderr: "" });
  t.check(JSON.parse(await readFile(snapshot, "utf-8")), [
    { label: "no card", html: "<div class=\"w\">loaded</div>", headStyles: ["<style>.w { overflow-x: auto }</style>"] },
  ]);

  // A snapshot that cannot be written leaves the view passing, with a remark.
  const nowhere = join(box.root, "missing-dir", "snapshot.json");
  t.check(await runCli(box.root, ["view", "render-one", "v", "--snapshot", nowhere]), {
    code: 0,
    stdout: `bbx-view-check partial: advice not checked: could not write the snapshot: ENOENT: no such file or directory, open '${nowhere}'\n`,
    stderr: "",
  });

  await writeFile(join(box.root, "src", "views", "v.tsx"), `${HEAD}export default function V() { throw new Error("broken"); }\n`);
  await rm(snapshot);
  t.check((await runCli(box.root, ["view", "render-one", "v", "--snapshot", snapshot])).code, 1);
  await t.checkThrows(() => readFile(snapshot, "utf-8"), "Error: ENOENT: no such file or directory, open '" + snapshot + "'");
});
