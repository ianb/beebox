/**
 * The file-access chapter of the generated views doc: dependency globs,
 * reading attachments (metadata + readFile/fileUrl), and conflict-safe
 * writes + commit semantics. Split from views-doc.ts for the line cap.
 */

export const dependenciesAndParamsSection = `## Dependencies

The \`dependencies\` array controls two things:
1. **Which data is loaded** — matching \`.card\` files arrive parsed in \`cards\`;
   any other matching file arrives as metadata in \`files\`
   (\`{path, size, mtimeMs}\` — fetch content with \`readFile\`/\`fileUrl\`)
2. **When to re-render** — the view refreshes automatically when matching files change

Use glob patterns relative to the box root:
- \`"_content/inbox/**/*.card"\` — all cards in the inbox
- \`"_bookkeeping/archive/**/*.record.card"\` — all record cards in the archive
- \`"_content/todos/**/*.card"\` — all todo cards
- \`"_content/**/*.card"\` — everything under _content/
- \`"_content/playground/Playground.attach/**/*.jsonl"\` — a card's attachment files

### Reading a card's attachments

A card's extra data usually lives in its attach scope. The card's
\`attachments\` listing (or a dependency glob into the \`.attach/\` dir) tells
you what exists; \`readFile\` fetches content on demand. Attachments can be
very large — fetch only what you render. A byte-range tail is the right way
to show "recent entries" from an append-only log:

\`\`\`tsx
export const dependencies = [
  "_content/playground/*.card",
  "_content/playground/Playground.attach/**/*.jsonl",
];

export default function PlaygroundHistory({ files, readFile }) {
  const [entries, setEntries] = useState([]);
  const log = files.find((f) => f.path.endsWith("sessions/history.jsonl"));
  useEffect(() => {
    if (!log) return;
    // Tail the last 64KB — enough for recent entries, cheap for a huge log.
    readFile(log.path, { start: -65536 }).then((text) => {
      const lines = text.split("\\n").filter(Boolean);
      // A tail can start mid-line; drop the first line unless we read from byte 0.
      if (log.size > 65536) lines.shift();
      setEntries(lines.map((line) => JSON.parse(line)));
    });
  }, [log && log.path, log && log.mtimeMs]);
  return <ul>{entries.map((e, i) => <li key={i}>{e.summary}</li>)}</ul>;
}
\`\`\`

\`mtimeMs\` in the effect deps makes the view re-fetch when the log grows.
For images and audio, don't fetch. Render a bounded image with
\`<img src={imageUrl(f.path, { width: 960, format: "auto" })} />\`; use
\`fileUrl(f.path)\` for audio and for a link to the full-resolution image. Image
variants are generated on demand and cached, so do not make a small display
download the original. Add \`loading="lazy"\` to images in a grid or long list
so offscreen ones wait.

\`imageUrl\` requires \`width\` or \`height\`. It uses \`fit: "scale-down"\` and
\`quality: 85\` by default; \`format: "auto"\` negotiates AVIF/WebP/JPEG. Other
fits are \`contain\`, \`cover\`, \`crop\`, and \`pad\`. \`quality\` is 1–100 and \`dpr\` is
at most 2. If adapting to \`window.devicePixelRatio\`, clamp it with
\`Math.min(window.devicePixelRatio, 2)\`. Invalid options fail clearly instead of
falling back to the original.

### Writing files from a view

Views can create, overwrite, and append to box files (everything except
\`.card\` files — cards validate, so they go through the card API or
\`bbx create\`). A ViewFile is an identity + version: its \`etag\` is the
version token. The conflict-safe pattern — assert the version you read,
and refresh instead of clobbering when someone else changed the file:

\`\`\`tsx
export default function Notes({ files, readFile, writeFile, commitFile }) {
  const [file, setFile] = useState(files.find((f) => f.path.endsWith("notes.md")));
  const [text, setText] = useState("");
  useEffect(() => { if (file) readFile(file.path).then(setText); }, [file && file.etag]);

  async function save() {
    try {
      // expect: file → the write fails (412) if the file changed since we read it
      const next = await writeFile(file.path, { content: text, expect: file });
      setFile(next); // the returned ViewFile is the new version — chain saves from it
    } catch (e) {
      if (e.name === "ViewFileConflictError") {
        setFile(e.current); // someone else wrote — e.current is the fresh version; reload
        return;
      }
      throw e;
    }
  }

  return <div>
    <textarea value={text} onChange={(e) => setText(e.target.value)} />
    <button onClick={save}>Save</button>
    <button onClick={() => commitFile(file.path, "Edited notes from view")}>Commit</button>
  </div>;
}
\`\`\`

- \`expect: someViewFile\` — overwrite only if unchanged since you read it.
- \`expect: "absent"\` — create-only; conflicts if the file appeared meanwhile.
- Omit \`expect\` for unconditional writes (append-only logs rarely need it).

State that is junk within days (what is ticked off today, a half-filled form)
goes in \`_tmp/<your-view>/…\`, not in an attach scope: git ignores it,
housekeeping deletes it after about a week, and every open copy of the view
and the agent see the same file. Put its glob in \`dependencies\`. Stamp the
file with a time and ignore it once it is too old to mean anything. An area
name below the root is refused, so mirror a card's path without its first
underscore: \`_tmp/cooking/content/recipes/Pie.recipe.card.json\`.

### Running a script from a button

When a press needs more than a file write (change a card's fields, mark a
record in a source, call a \`bbx\` command), the button runs one of the box's
tricks. The trick names the views that may run it, in its \`index.ts\`:

\`\`\`ts
export const usage = "bbx trick board-mark-read '{\\"id\\": \\"p1\\"}'  Writes: the mark on that record.";
export const views = ["board"]; // file names in src/views, written as a plain list
const { id } = JSON.parse(process.argv[2]!);
// ... do the work ...
console.log(JSON.stringify({ marked: id })); // the only standard output: one JSON value
\`\`\`

\`\`\`tsx
async function markRead(id: string) {
  try {
    await runTrick("board-mark-read", { id });
    setRead((done) => [...done, id]);
  } catch (e) {
    setProblem(e.message); // words for the person
  }
}
\`\`\`

- Call it in the press handler, before other slow work. Without a recent press
  inside this view it rejects. It never runs on load.
- The view must be open on a card it draws (\`params.path\`).
- For a failure the person should read, print \`{"error": "That item is gone."}\`
  and exit non-zero. Any other failure shows only "did not finish" and a
  reference. \`.beebox/view-tricks.jsonl\` lists every run.
- 30 seconds, 1 MB of output, one run at a time for each trick. For longer work,
  start it and return.
- Nothing is committed. A trick that wants a commit commits its own files by name.
- Standard output goes to whoever pressed, who may not be the owner. Keys the
  trick declared are taken out of it; do not print other private values.
- Test it with \`bbx trick <name> '<json>' --no-commit\`, then press the button in
  \`bbx browser\`. It answers only this app's pages: it is not an address for
  other programs, sites or \`curl\`.

### Calling external APIs (LLMs) from a view

Browsers can't call provider APIs directly: providers (correctly) refuse
CORS so API keys never live in pages. Views go through the box's **API
adapters** instead — \`adapterFetch(adapter, {path, ...init})\` hits
\`/api/adapters/<adapter>/<path>\`, where the server injects the key it
resolves from the machine-level secret store under the adapter's own name.
Adapters: \`replicate\`, \`mistral\`, \`anthropic\`, \`openai\`, \`openrouter\`.

A key is never a file you write: the boxholder grants the adapter's secret
to this box (\`bbx secrets status <this box>\` shows what is granted and what is
missing; \`bbx secrets declare\` names one you need). An in-tree
\`_config/connectors/<adapter>.secret.json\` is not read by anything — do not
create one.

\`\`\`tsx
const resp = await adapterFetch("replicate", {
  path: "/v1/models/meta/llama-2-7b-chat/predictions",
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ input: { prompt } }),
});
const prediction = await resp.json();
// Polling URLs from the provider are absolute; pass them straight back —
// the origin is stripped and routed through the adapter:
const poll = await adapterFetch("replicate", { path: prediction.urls.get });
\`\`\`

Never read a \`*.secret.json\` into the browser with \`readFile\` and never
put an API key in view source — the adapter exists so keys stay
server-side.

**Git semantics.** Writes never auto-commit — interactive saves are chatty
and a commit per keystroke would spam history. \`gitStatus\` on each
ViewFile shows working-tree state (\`"dirty"\`, \`"untracked"\`, absent =
committed clean) so a view can render an unsaved-changes indicator. Call
\`commitFile(path, message)\` at meaningful boundaries — it commits the
file's card and attach scope (and nothing else); a card path sweeps its
scope, an attachment path sweeps its owning card + scope. Anything left
uncommitted is safe: box housekeeping sweeps stray changes on wakeup.

## Query Parameters (path and others)

Views receive query parameters via \`params\`. \`params.path\` is **the card this view is rendering** — set automatically to the card's own path (the view is that card type's interface). Read the card from \`cards\` with it:

\`\`\`tsx
export default function MyView({ cards, params }) {
  const card = cards.find(c => c.path === params.path);
  // ...render card.frontmatter / card.body...
}
\`\`\`

Any extra query params on the link/embed — \`![x](/_content/Foo.dash.card?tab=costs&range=90d)\` — arrive alongside \`path\` in \`params\` for filtering, sorting, selecting a tab, etc.

## React

React is provided automatically. **Do NOT import React** — the build system handles it. If you do write \`import React from "react"\`, it will still work (the compiler intercepts it), but it's unnecessary.

You can use all standard React hooks: \`useState\`, \`useEffect\`, \`useMemo\`, \`useCallback\`, \`useRef\`, etc.

## Card text: \`Markdown\`

Show a card's body with \`Markdown\` from \`beebox/view-widgets\`, the app's own renderer. Say \`trusted\` when the box or its person wrote the text. Markdoc tags (todos, quotes, sources), links, and images then look and work as they do on the card's page, and the card's todos can be ticked:

\`\`\`tsx
import { Markdown } from "beebox/view-widgets";

{card.body ? <Markdown trusted card={card}>{card.body}</Markdown> : null}
\`\`\`

Leave \`trusted\` out for words from outside: a web page, an email, a chat message, a source's records. That text can only be read: tags and HTML show as text, a link opens the web and never a card, and a picture is a link, so nothing loads from the sender. A body can mix both (a note around a clipped page); then leave it out.

\`\`\`tsx
<Markdown>{String(message.data.text)}</Markdown>
\`\`\`

For trusted text, pass the whole body, and the \`ViewCard\` it came from as \`card\` (\`body\` is optional, hence the test).

**Any other way to render card text is an error**, reported when you save the view: reading \`body\` except as \`<Markdown>\`'s children or in a truthiness test, importing a Markdown library (\`marked\`, \`remark\`, \`markdown-it\`, …), or writing \`{%\` in a string or regex. If \`Markdown\` lacks something this view needs (part of a body, a different presentation), do not work around it: say so in \`_config/feedback/\`.

## Card-aware widgets

To point at another card from a view — a link, or an embedded card — import the widgets from \`beebox/view-widgets\` instead of hand-rolling an \`<a>\`. They open the card **in whatever surface the view is shown in** (the chat companion pane, browse, or a full page); you don't pick a navigation target.

\`\`\`tsx
import { CardLink, CardRef } from "beebox/view-widgets";
\`\`\`

**\`<CardLink cardRef="…">\`** — a lightly-styled inline link. Clicking opens the card on top of this one, in the same tab; closing it returns here with your view state kept, so a list needs no detail pane of its own. The link text falls back to the card's title when you omit children:

\`\`\`tsx
<CardLink cardRef="/_content/notes/Plan.doc.card">the plan</CardLink>
<CardLink cardRef="/_content/notes/Plan.doc.card" />
\`\`\`

**\`<CardRef cardRef="…">\`** — a styled reference chip with two controls: **Open** (same as CardLink) and **Expand** (renders the card inline, in place). Use it when a card is worth showing, not just linking:

\`\`\`tsx
<CardRef cardRef="/_content/recipes/Pasta.recipe.card" />
\`\`\`

The reference attribute is \`cardRef\`, **not** \`ref\` (React reserves \`ref\` on components). Write box-absolute refs (\`/_content/…\`). A \`cardRef\` is tracked like any card ref, so \`bbx validate\` flags a broken one and \`bbx mv\` rewrites it when the target moves.

**\`<CardRef cardRef="…" embed />\`** shows the card itself in place, with no chip: a figure draws live, with \`params\` passed to it and \`caption\` beneath. Use it to put a figure in a view:

\`\`\`tsx
<CardRef cardRef="/_content/figures/Atom.figure.card" params={{ element: "H" }} embed caption="Hydrogen" />
\`\`\`

A card body shown with \`<Markdown trusted>\` embeds the cards it names with \`![caption](…)\` too, as on the card's page. Write a view's own embeds as \`<CardRef … embed />\`: a path inside a string in view code is not tracked, so a move would break it.

## Source records

To show what a web data source has read, match its card (\`_config/sources/*.source.card\`) and call \`readSourceRecords(card, readFile)\` from \`beebox/view-widgets\`. It returns the current records with the person's marks and how fresh they are. Do not read the store's files by name. See \`sources.md\`.

## Shared code and data

Code or data that more than one view or figure uses goes in \`src/lib/\`. Import it from the box root with \`@/\`, which means the same file from any view or figure, however deep, and keeps working when a card moves:

\`\`\`tsx
import { atomColor } from "@/src/lib/chem";
import elements from "@/src/lib/elements.json";
\`\`\`

Each import is bundled into the view, and the view picks up an edit to an imported file. \`@/\` works in views and figures, which the engine bundles; not in schemas or tricks.

**Libraries.** The browser blocks a view that loads a script or stylesheet from another site (a CDN) or calls \`eval\` or \`new Function\`. Save the library's file as \`src/lib/<name>.cjs\` (\`.js\` if it is an ES module) and import it. Import one that needs \`window\` inside an effect: \`const { default: L } = await import("@/src/lib/leaflet.cjs")\`. Images from other sites do load.`;

export const datesSection = `### Dates

A date-only value such as \`due: 2026-08-14\` arrives as the string
\`"2026-08-14"\`. It names a day, not a moment. Split it into numbers, build
its midnight UTC with \`Date.UTC\`, and format it with \`timeZone: "UTC"\`, so
every viewer sees that day:

\`\`\`tsx
const dayOf = (text: string): number => {
  const [y = 0, m = 1, d = 1] = text.split("-").map(Number);
  const utcMs = Date.UTC(y, m - 1, d);
  const back = new Date(utcMs); // Date.UTC rolls 2026-02-30 over to March 2; reject it
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) throw new Error(\`Not a date: \${text}\`);
  return utcMs;
};
const todayText = (): string => {
  const parts = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = (type: string): string => parts.find((p) => p.type === type)?.value ?? "";
  return \`\${part("year")}-\${part("month")}-\${part("day")}\`; // "2026-08-14"
};
new Date(dayOf(due)).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" }); // "Aug 14"
const daysLeft = (dayOf(due) - dayOf(todayText())) / 86_400_000;
\`\`\`

A view cannot read the box's timezone, so \`todayText()\` is today where the
person viewing is (usually the boxholder), in the zone their device is set to.
Do not assemble it from \`format()\` output: its layout is up to the browser.

A timestamp (\`2026-08-14T09:30:00Z\`) is a moment: \`new Date(value)\`,
formatted without \`timeZone\`, shows it in the viewer's zone. Do not show
\`new Date("2026-08-14")\` in the viewer's zone: it reads the date as midnight
UTC, so a person west of UTC sees the day before.
\`new Date().toISOString().slice(0, 10)\` is today in UTC, not today where the
person is.`;

export const controlsSection = `## Controls People Can Use

A view is used by mouse, touch, keyboard, and screen reader, and the box agent
drives it by the same names. Write native HTML before ARIA:

- Every control has a name: \`<button>\` text, a \`<label>\` for an input
  (\`<label>Due <input type="date" /></label>\`), or \`aria-label\` on an
  icon-only button. A placeholder is not a name. Put \`aria-label\` only on an
  element with a role; on a plain \`<div>\` it is ignored.  An \`<img>\` has
  \`alt\` (\`alt=""\` for decoration).
- Use \`<button type="button">\` for actions and \`<a href>\` for links, not a
  clickable \`<div>\`. A disclosure is \`<details><summary>\`; a modal is
  \`<dialog>\` opened with \`showModal()\`.
- A toggle keeps one name and exposes its state with \`aria-pressed\`.
- Give a field the keyboard it needs: \`type="email"\`, \`"tel"\`, \`"url"\`, or
  \`inputMode="numeric"\`; on a field where Enter sends, \`enterKeyHint="send"\`.
- Show the result of an action ("Saved", "Copied") in an element with
  \`role="status"\` that is on the page before the action, and change its
  text. Put an error in \`role="alert"\`. A screen reader does not read text
  that arrives in a new element.
- If Enter in a text field submits, wrap it in a \`<form onSubmit>\`, or skip
  Enter while \`event.nativeEvent.isComposing\`: Japanese, Chinese and Korean
  input use Enter to confirm text.
- Touch targets are at least 24×24 px. Do not hide a control until hover;
  phones have none.
- Charts and figures need a text alternative: a caption that states what the
  picture shows, or the numbers in a table.
- Animation driven by script (\`requestAnimationFrame\`, a dapple, a timer)
  stops when \`matchMedia("(prefers-reduced-motion: reduce)").matches\`. The app
  stops CSS animations and transitions for a person who asks for reduced
  motion.
- Use \`dvh\` (not \`vh\`) for heights tied to the screen.`;
