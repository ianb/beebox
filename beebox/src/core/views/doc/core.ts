/**
 * Generate the views reference documentation for agents.
 *
 * Emitted into the package docs as views.md (docs-gen/package-docs.ts).
 */

import { controlsSection, datesSection, dependenciesAndParamsSection } from "./files.js";
import { examplesSection } from "./examples.js";
import { testingSection } from "./testing.js";

const introSection = `# Views: Agent-Generated React Components

Views are \`.tsx\` files in the \`src/views/\` directory at the box root. They get compiled server-side and rendered in the browser. **A view is always attached to a card type** — it exports \`rendersCardTypes\` and becomes that type's interface on card pages, in chat embeds, and in the companion pane. There is no card-less "standalone" view.

## When to Create a View

Create a view to give a **card type** a richer interface than the default markdown rendering — an interactive layout, a chart, a structured summary of the card's data, editable controls. A dashboard over many cards is itself a card type (e.g. a \`.dashboard.card\` whose view reads a collection).

Don't create a view for:
- Simple one-off answers (just reply in chat)
- Static text that doesn't change (use a card or document)
- Something that requires server-side processing (use a job instead)`;

const fileFormatSection = `## File Format

Each view is a \`.tsx\` file with named exports for metadata and a default export for the component:

\`\`\`tsx
export const name = "Ledger Overview";
export const description = "Interface for an ledger-overview card";
export const dependencies = ["_content/**/*.ledger-overview.card", "_bookkeeping/archive/**/*.record.card"];
export const modes = ["page", "chat"];
export const rendersCardTypes = ["ledger-overview"];

export default function EstateOverview({ cards, navigate, boxSlug, params, viewHistory }) {
  // params.path is the card being displayed; dependencies must cover it.
  const card = cards.find(c => c.path === params.path);
  const records = cards.filter(c => c.type === "record");
  const section = typeof viewHistory.state.section === "string"
    ? viewHistory.state.section
    : "summary";
  const openRecords = () => {
    const next = { section: "records" };
    if (viewHistory.canPush) viewHistory.pushState(next);
    else viewHistory.replaceState(next);
  };

  return (
    <div data-section={section}>
      <button onClick={openRecords}>Records</button>
      <h2>{card?.frontmatter?.title ?? "Ledger Overview"}</h2>
      <p>{records.length} records</p>
      <ul>
        {records.map(card => (
          <li key={card.path}>
            <strong>{String(card.frontmatter?.name ?? card.path)}</strong>
            {card.frontmatter?.reviewed === true && <span> — reviewed</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
\`\`\``;

const metadataAndPropsSection = `## Metadata Exports

| Export | Type | Required | Description |
|--------|------|----------|-------------|
| \`name\` | string | Yes | Human-readable name shown in UI |
| \`description\` | string | Yes | What this view shows |
| \`dependencies\` | string[] | Yes | Glob patterns for files that affect rendering |
| \`modes\` | string[] | Yes | Where the view can appear: \`"page"\`, \`"chat"\`, \`"strip"\`, or a combination |
| \`layout\` | string | No | \`"inset"\` (default) or \`"full-bleed"\` — see Styling |
| \`rendersCardTypes\` | string[] | Yes | Card types this view renders — see below |
| \`trial\` | boolean | No | \`true\` while you try a view out: it is never the default |

### Rendering a card type

A view that exports \`rendersCardTypes\` becomes the **default renderer for
those card types everywhere cards display** — the card page
(\`/card/<path>\`), chat embeds, and peeks. This is how a custom card type
(e.g. a box-local schema) gets a custom UI without touching the app:

\`\`\`tsx
export const name = "Sandbox";
export const description = "Interactive sandbox card UI";
export const dependencies = ["**/*.sandbox.card"];
export const modes = ["page", "chat"];
export const rendersCardTypes = ["sandbox"];

export default function Sandbox({ cards, params }) {
  const card = cards.find((c) => c.path === params.path);
  // params.path is the card being displayed; dependencies must cover the
  // type so the card arrives in \`cards\`.
  ...
}
\`\`\`

**More than one view.** When several views render a type, the first by file
name is the default, and the card's view chooser lists the rest beside the
built-ins (Card, Source). \`?view=<file name>\` on a card link opens one of
them: \`[compact](/_content/Board.board.card?view=board-compact)\`. To try a new
view without changing what the person sees, export \`trial = true\` and give
them that link. To adopt it, remove \`trial\` and take the type out of the old
view's \`rendersCardTypes\`. Without \`rendersCardTypes\`, custom
types fall back to the generic built-ins.

A view that lists \`"strip"\` in its exported \`modes\` is also drawn for its
bound card types in the conversation strip, and then receives the prop
\`mode: "strip"\` (otherwise \`mode: "page"\`). A strip rendering must be short:
a few lines high.

## Component Props

The default export receives a \`ViewProps\` object:

| Prop | Type | Description |
|------|------|-------------|
| \`cards\` | ViewCard[] | All cards matching the dependency globs |
| \`files\` | ViewFile[] | Metadata for non-card files matching the globs: \`{path, size, mtimeMs}\` |
| \`readFile\` | (path, opts?) => Promise<string> | Fetch a file's text; \`{start, end}\` byte range, negative start = tail |
| \`fileUrl\` | (path) => string | Original box file URL — audio, downloads, and full-resolution image links |
| \`imageUrl\` | (path, options) => string | Cached, bounded image URL; options are \`width\`/\`height\`, \`fit\`, \`quality\`, \`format\`, and \`dpr\` |
| \`writeFile\` | (path, {content, expect?}) => Promise<ViewFile> | Create/overwrite (parents made); returns the new ViewFile; never commits |
| \`appendFile\` | (path, {content, expect?}) => Promise<ViewFile> | Append (creates when missing); same semantics |
| \`commitFile\` | (path, message) => Promise<{committed, hash?}> | Commit the file + its attachments, nothing else |
| \`adapterFetch\` | (adapter, {path, ...init}) => Promise<Response> | Call an external API with the box's key injected server-side |
| \`runTrick\` | (trick, input?) => Promise<unknown> | Run a box trick from a button and get the JSON it printed; see "Running a script from a button" |
| \`navigate\` | (path: string) => void | Navigate within the box (e.g., \`navigate("chat")\`) |
| \`boxSlug\` | string | The current box slug |
| \`params\` | Record<string, string> | Query parameters from the URL (e.g., \`params.path\`) |
| \`viewHistory\` | { state, canPush, pushState, replaceState } | Explicit JSON-safe navigation state. Read \`state\`; use \`pushState(next)\` for a new Back/Forward entry or \`replaceState(next)\` to normalize the current entry. Check \`canPush\` when the UI depends on browser history. Do not call \`window.history\` directly. |
| \`reportActivity\` | (kind, detail?, activity?) => void | When open in the chat companion pane, tell the agent the user touched this card; see "Reporting Card Activity". A no-op elsewhere, so always safe to call. |

\`viewHistory\` is opt-in persistence for meaningful view navigation, not a
snapshot of React state. Values must be JSON-safe objects. Validate members
before use because an old/shared URL may contain state from another version of
the view. Unknown or obsolete values should fall back to the view's default;
after a user action, a view may normalize them with \`replaceState\`. Do not
write history during render. Renderer \`params\` remain external configuration,
while React \`useState\` remains transient interaction state.

A chat "show-me link" can set this state on an open view, which stays mounted
with its scroll; animate the change (e.g. a CSS transition) to show the move.

### ViewCard Structure

Cards are YAML frontmatter + a markdown body. Each card in the \`cards\` array has:

\`\`\`typescript
{
  path: string;        // Box-relative path (e.g., "_bookkeeping/archive/Foo.record.card")
  type: string;        // Card type, from the filename Foo.<type>.card (e.g., "record", "doc")
  frontmatter?: Record<string, unknown>;  // Parsed YAML frontmatter (body and type excluded)
  body?: string;       // Markdown body — render it with \`Markdown\` (see "Card text")
  bodyLineOffset: number;         // File lines before the body; \`Markdown\` uses it
  attachments?: ViewFile[];       // Deep listing of the card's attach scope
}
\`\`\`

Read a card's fields from \`frontmatter\` (e.g. \`card.frontmatter?.title\`, or a
record's \`card.frontmatter?.archived\`); show its prose with \`Markdown\`. \`type\` is
the card type — filter a mixed \`cards\` array with
\`cards.filter(c => c.type === "record")\`. \`frontmatter\` values are whatever the
card's schema declares (strings, numbers, arrays, nested objects), so they are
typed \`unknown\` — narrow before use.

\`attachments\` is how a view discovers what lives next to a card — every file
in the card's attach scope, recursively, as \`{path, size, mtimeMs}\` with
box-relative paths (e.g.
\`_content/playground/Playground.attach/sessions/history.jsonl\`). Content is
never inlined — attachments can be huge or binary — fetch it with
\`readFile(path)\` or point an \`<img>\`/\`<audio>\` at \`fileUrl(path)\`.`;

const linkFieldVocabularySection = `## Link-Shaped Card Data

When a card schema or a view-owned data shape points somewhere, use the same
field names as \`{% source %}\`: \`ref\` for an internal box target and \`href\`
for an external target. Keep the target in an object so sibling fields can say
why it is there. Do not invent \`url\`/\`link\` fields or bare string arrays such
as \`urls: ["https://…"]\`.

For example, this card records an internal related card beside an external
source. \`retrieved\` is the date the external source was checked, in date-only
ISO form:

\`\`\`yaml
related:
  - ref: /_content/projects/Garden_Redesign.project.card
    note: Background for this recommendation
sources:
  - href: https://example.com/native-plants
    retrieved: 2026-08-30
    usage: Paraphrased for the hardiness recommendation
\`\`\`

Internal \`ref\` values are walked by ref-aware fields, rendered as links, and
rewritten by \`bbx mv\` when their targets move. External \`href\` values are not
rewritten. The shared vocabulary also includes \`version\` when a source must be
pinned to a measured file state. See the agent guide's \`{% source %}\` section
for the full semantics.`;

const showingFilesSection = `## Showing Files in Chat

To show a file to the user, reference it by its plain box path. Write the path
with a leading \`/\`: links and embeds in chat resolve from the box root, never
from your working directory. The \`!\` makes the difference, as it does for an
image:

\`\`\`
[Meeting Notes](/_content/notes/meeting.md)
![Meeting Notes](/_content/notes/meeting.md)
[Recipe](/_bookkeeping/archive/Pasta.recipe.card)
\`\`\`

A **link** opens the file in the **companion pane**, a persistent side panel
beside the chat. An **embed** renders the file inline in the chat message,
scrolling with the conversation. Use an embed for a quick, one-off display
within a turn. Use a link when the user needs to reference the file while
continuing to talk: collaborative editing, storybuilding, reviewing a document,
exploring data.

The companion pane:
- Stays visible while the user continues chatting (sticky, does not scroll away)
- Shows side-by-side with chat on desktop, stacked on mobile
- Has a close button; the user dismisses it when done
- Updates live when underlying files change (same SSE mechanism as inline embeds)
- Is replaced when the agent writes another link and the user clicks it

The system picks the viewer by file type:
- \`.md\` files render as formatted Markdown
- \`.card\` files use the card viewer (a card-type-specific renderer if one is registered, otherwise the markdown card view)
- Directories show a listing of subdirectories and cards
- Other files show as raw text

To force a specific viewer, add \`?view=\` with the renderer name (e.g. \`Source\` for the raw card text, \`Card\` for the markdown view). Directory paths work too:
\`\`\`
[Raw source](/_bookkeeping/archive/Pasta.recipe.card?view=Source)
[Catalog](/_content/catalogs/My_Catalog)
\`\`\`

**Show-me links.** \`viewState=\` (percent-encoded JSON) sets a view's
\`viewHistory.state\`, moving an open view without reloading it; the view's source
shows which keys it reads.
\`\`\`
Sodium gives up one electron ([show me](/_content/Periodic_Table.chem.card?viewState=%7B%22select%22%3A%22Na%22%7D)).
\`\`\``;

const companionViewsSection = `### How the Agent Knows a Companion View is Open

When a companion view is open, every user message includes a \`zoomed-view\` attribute naming the open file (a box path):
\`\`\`xml
<typed zoomed-view="_content/notes/meeting.md">What about the furniture?</typed>
\`\`\`

This tells the agent what the user is looking at, so it can tailor its responses. The per-turn \`<chat-app>\` snapshot also carries it as the read-only \`open-card\` attribute (box-relative path), and an \`<activity>\` count of the actions since the agent's last reply; a view feeds those (see "Reporting Card Activity"). For the precise change set, the agent runs \`bbx chat whats-changed --card <path>\`.

**Note:** The companion pane is a chat-only feature. The \`zoomed-view\` attribute is only meaningful in the chat frontend; other agent contexts (jobs, wakeup) don't surface it.`;

const reportingActivitySection = `## Reporting Card Activity (\`reportActivity\`)

If your view is meant to be opened beside the chat — a companion view the user pokes at while talking — report what they do, so the chat agent has context. Otherwise the agent sees only the card's *config file*, never the live state the user is looking at. For a static, read-only display there's nothing to report; skip this.

Every call is appended to the activity log, as one entry of a kind (\`scrolled\`/\`navigated\`/\`explored\`/\`modified\`/\`pressed\`, the last for a deliberate press that reports something) with your optional free-text **detail**. The agent's next message carries a count of the entries, and it lists them with \`bbx chat activity\` when they bear on what the person asked. \`reportActivity\` is a no-op outside the companion pane, so it's always safe to call. The optional third argument is a small JSON object kept with the action (\`reportActivity("explored", "added H", { atoms: ["C", "H"] })\`). Report meaningful actions, not every keystroke: a call per keystroke fills the log. An activity trigger (\`triggers.md\` in the box docs) can read these entries as they land and answer at once; keep the state it would need in the third argument.

**What's automatic vs. what you wire:**
- \`modified\` — automatic. A successful \`writeFile\`/\`appendFile\`/\`commitFile\` reports it with the path; don't call it yourself.
- \`scrolled\` — automatic (the pane watches its own scroll). The log keeps only the topmost visible heading (h1–h4) once scrolling settles, so give long content headings; content without headings logs no scroll.
- \`explored\` — **you call it.** This is the important one: fire it when the user changes what the view is *showing* without changing data — the query they typed, a filter, a selected tab, a slider — and pass a detail describing the new state.
- \`navigated\` — automatic when a link inside the view opens another card.

**How to write the detail.** Report \`explored\` from your *primary* inputs, not every control. The detail is a short, human-legible line of what the user is now looking at — the input plus the salient result — because that exact string is what the agent reads in the log. Keep it terse (a hint, not a dump): \`boat-water+road -> boats (0.568)\`, not the whole result list.

**Pattern: report from a text input once the user pauses.** The log keeps every call, so debounce (about a second) rather than reporting each keystroke.

\`\`\`tsx
function NearestNeighbors({ reportActivity }) {
  const [query, setQuery] = useState("king");
  const results = useNearest(query); // your computation

  // Tell the chat agent what the user is exploring + the top hit, once they pause.
  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    const top = results[0];
    const detail = top ? q + " -> " + top.word + " (" + top.sim.toFixed(3) + ")" : q;
    const timer = setTimeout(() => reportActivity("explored", detail), 1000);
    return () => clearTimeout(timer);
  }, [query, results, reportActivity]);

  return <input value={query} onChange={(e) => setQuery(e.target.value)} />;
}
\`\`\`

For a tab or filter, call it in the handler instead: \`onClick={() => { setTab(t); reportActivity("explored", "tab: " + t); }}\`. The agent can always run \`bbx chat whats-changed --card <path>\` for the exact, git-grounded change set — the log's detail is the cheap live hint, not the source of truth.`;

const stylingAndErrorsSection = `## Styling

Views render inside the card. By default (\`layout = "inset"\`) the card pads
the view to line up with its title, so do not add outer padding. For content
that should reach the card's edges — a map, an image grid — export
\`layout = "full-bleed"\` and pad any text inside the view yourself:

\`\`\`tsx
export const layout = "full-bleed";
\`\`\`

A table with many columns does not fit a phone. Put it in a scroll wrapper, so
only the table scrolls sideways:
\`<div role="region" aria-label="Prices" tabIndex={0} style={{ overflowX: "auto" }}>\`.
\`layout = "full-bleed"\` does not make a table fit.

Do not add keyboard shortcuts to a view (a key that acts while the page itself
has focus). Give the action a button.

You can use:
- Inline styles (as shown in examples)
- Standard HTML/CSS
- The app uses Tailwind CSS classes — these are available if you know them, but inline styles are fine

## Error Handling

If your view has a syntax error, the browser shows the compile error instead of crashing. If your view throws at runtime, an error boundary catches it and shows the error with a retry button.`;

export function generateViewsDoc(): string {
  return (
    [
      introSection,
      fileFormatSection,
      metadataAndPropsSection,
      datesSection,
      linkFieldVocabularySection,
      dependenciesAndParamsSection,
      showingFilesSection,
      companionViewsSection,
      reportingActivitySection,
      examplesSection,
      testingSection,
      controlsSection,
      stylingAndErrorsSection,
    ].join("\n\n") + "\n"
  );
}
