/**
 * Gdoc card schema — metadata for a Google Docs document synced to the box.
 *
 * Pure frontmatter. The actual document content lives in a markdown file
 * inside the card's `.attach/` scope; `content.ref` points at it.
 * Lossy upstream features (comments, footnotes, etc.) are enumerated in
 * `lossy:` so agents know what won't survive a push.
 *
 * `drive:` holds what the connector copied from Drive (the file's `id`,
 * `link`, `owner`, `modified` time, and `revision`). `title` is the Doc's
 * title; `conflict` is connector state, not Drive's.
 *
 * Example file layout:
 *   _content/drive/Project_Notes.gdoc.card
 *   _content/drive/Project_Notes.attach/Project_Notes.md
 *
 * Distinct from the generic `doc` schema (`src/schemas/doc.tsx`), which
 * is a freeform document with no upstream sync — use that when an agent
 * would otherwise reach for a plain `.md` file.
 */

import { stringify as stringifyYaml } from "../lib/yaml-package.js";
import { z } from "zod";
import { cardSchema, type InferCardFields } from "../exports/cards.js";

const LossyType = z.enum([
  "comments",
  "footnotes",
  "images",
  "equations",
  "suggestions",
  "tables",
]);

export type GdocLossyType = z.infer<typeof LossyType>;

const LossyItem = z.object({
  type: LossyType,
  count: z.coerce.number(),
});

/** One tab of a tabbed doc: its Google tab id, title, file, and parent tab. */
const TabEntry = z.object({
  id: z.string(),
  title: z.string(),
  ref: z.string(),
  parent: z.string().optional(),
  lossy: z.array(LossyItem).optional(),
});

export type GdocTabEntry = z.infer<typeof TabEntry>;

/** A doc syncs either as one file (`content`) or as one file per tab (`tabs`). */
function refineLayout(fields: Record<string, unknown>, ctx: z.core.$RefinementCtx): void {
  if ((fields["content"] === undefined) === (fields["tabs"] === undefined)) {
    ctx.addIssue({ code: "custom", path: ["content"], message: "a gdoc card has exactly one of content or tabs" });
  }
}

export const GdocSchema = cardSchema("gdoc", {
  brief: "A synced Google Doc",
  description: "A Google Doc synced by the drive connector — connector-managed metadata plus the document as an attached .md (unlike the in-box doc type)",
  category: "synced",
  fields: {
    title: z.string(),
    drive: z.object({
      id: z.string(),
      link: z.string(),
      owner: z.string(),
      // Drive's `modifiedTime`: when the file last changed on Drive.
      modified: z.string(),
      revision: z.string().optional(),
    }),
    // A single-tab doc: its one Markdown file.
    content: z.object({ ref: z.string() }).optional(),
    // A doc with several tabs: one Markdown file per tab, in document order.
    tabs: z.array(TabEntry).optional(),
    comments: z.object({ ref: z.string() }).optional(),
    lossy: z.array(LossyItem).optional(),
    // Present (true) while an unresolved `.remote.md` sits beside the local
    // copy; recomputed on every pull.
    conflict: z.boolean().optional(),
    // Why the last sync could not push a local edit (or could not read the
    // doc's tabs). Connector-written and recomputed on every sync.
    sync_problem: z.string().optional(),
  },
  superRefine: refineLayout,
  instructions: `# Gdoc Cards

**Location:** Anywhere in the box, commonly \`_content/drive/\`.

Each synced Google Doc has a \`.gdoc.card\` plus Markdown inside the
card's \`.attach/\` scope:
- A doc with one tab: one file, \`Project_Notes.attach/Project_Notes.md\`,
  named by \`content.ref:\`.
- A doc with several tabs: one file per tab under \`attach/tabs/\` (a child
  tab under its parent's name, e.g. \`tabs/Guests/Seating.md\`), listed in
  \`tabs:\` with each tab's \`title\`, \`ref\`, \`parent\` and own \`lossy\`.

Not to be confused with \`.doc.card\` — that's the generic in-box
document type with no upstream sync.

## Editing
Edit the \`.md\` file and commit. On the next sync the change pushes
back to Google Drive. Editing a tab file pushes that tab only; the other
tabs are untouched. Tabs are added, renamed and deleted in Google Docs,
not here: a new file under \`tabs/\` is never pushed. Do not modify the card frontmatter — it is managed by the
connector. \`drive:\` is what Drive reports about the file: its \`id\`,
\`link\`, \`owner\`, \`modified\` (when it last changed on Drive) and
\`revision\`. One exception: \`contains:\` is agent-owned and
survives sync; set it freely (\`bbx contains update\`).

Edit it only to change what the document says. The \`.md\` is Google's
export, not an authored file, so never reformat it — and never edit it
to satisfy a linter. Markdown lint does not run on these files; a lint
failure on one is an engine bug to report, not a file to repair.
Whitespace is not cosmetic here: trailing spaces encode a line break
inside a nested list, and stripping them collapses checklists into
paragraphs upstream. A push that strips trailing whitespace off lines it
otherwise keeps is refused — the connector parks the upstream copy as
\`.remote.md\` instead — so leave it alone even when making a real edit.

## Conflicts
If the upstream Doc was edited in Drive between your last pull and
your push, the card gets \`conflict: true\` and the upstream
version is written next to each edited file as \`<name>.remote.md\`. Resolve by merging the two files, deleting
the \`.remote.md\`, and committing — the next sync will push the
resolved version. The next pull then drops \`conflict\`.

## Sync problems
\`sync_problem:\` says why the last sync did not push your edit (or could
not read every tab). The edit stays where it is, and the connector retries
on every sync, so the field clears itself once the cause is gone. It names
what to do. Common causes:
- The Google Docs API is unavailable to this box (\`bbx health\` has the
  fix). Without it a push could delete the doc's tabs.
- The doc has tabs and the edit is in the old single \`.md\`: move it into
  the matching file under \`tabs/\`, then delete the \`.md\`.
- The edited tab holds something the Docs API cannot write into a tab:
  a horizontal rule, a code block, an image, a checked checkbox. Remove it
  from the file, or make that change in Google Docs.
- The edited tab was deleted in Google Docs.
Never edit \`sync_problem:\` yourself.

## Comments
Collaborative feedback from the upstream Doc is captured as a sidecar
inside the attach scope (\`{basename}.comments.json\`), referenced by the
\`comments.ref:\` field when present. It holds the full comment thread:
content, author, timestamps, resolved status, the anchored text, and
replies. This is read-only context regenerated on each pull — editing or
pushing the \`.md\` does NOT write comments back upstream (a push may even
orphan the upstream anchors). Read it to understand reviewer feedback;
don't expect changes to round-trip.

## Lossy content
The \`lossy:\` field enumerates features in the upstream Doc that don't
survive markdown export (footnotes, embedded images, equations,
suggestions, complex tables), for the whole doc and, in \`tabs:\`, per tab.
Pushing an edit replaces what the edited file covers (the whole doc, or
that one tab), destroying those features there. If
\`lossy\` is non-empty and a push is intended, surface the loss to the
user before committing. (Comments are handled separately via
\`comments.ref:\` above, not counted here.)

An empty \`lossy:\` is not a safety check. It means none of those
features were found — it says nothing about the structure the export
does carry, such as nested lists and checkboxes, which markdown holds
only in whitespace and indentation. Never read an empty \`lossy:\` as
permission to edit or reformat.

A card without \`drive.revision\` may have synced while the Docs API was
unavailable; then \`lossy:\` was not checked at all. Run \`bbx health\`
before relying on an empty \`lossy:\`.

## Moving docs
Moving the card moves its attach scope (and every file inside)
atomically — the \`drive.id\` field maintains the link to Google Drive.`,
});

export type GdocFields = InferCardFields<typeof GdocSchema>;

export function createGdocTemplate(options: {
  driveId: string;
  title: string;
  modified: string;
  revision?: string;
  link: string;
  owner: string;
  /** One of: the single Markdown file, or the tab entries of a tabbed doc. */
  layout: { contentFile: string } | { tabs: GdocTabEntry[] };
  commentsFile?: string | undefined;
  lossy?: Array<{ type: GdocLossyType; count: number }>;
  /** An unresolved `.remote.md` sits beside the local copy. */
  conflict?: boolean;
  /** Why the last sync could not push (or read) the doc. */
  syncProblem?: string | undefined;
}): string {
  const drive: Record<string, unknown> = {
    id: options.driveId,
    link: options.link,
    owner: options.owner,
    modified: options.modified,
  };
  if (options.revision !== undefined && options.revision !== "") {
    drive["revision"] = options.revision;
  }
  const fields: Record<string, unknown> = {
    drive,
    title: options.title,
  };
  if ("contentFile" in options.layout) fields["content"] = { ref: `attach/${options.layout.contentFile}` };
  else fields["tabs"] = options.layout.tabs;
  if (options.commentsFile !== undefined) {
    fields["comments"] = { ref: `attach/${options.commentsFile}` };
  }
  if (options.lossy !== undefined && options.lossy.length > 0) {
    fields["lossy"] = options.lossy;
  }
  if (options.conflict === true) fields["conflict"] = true;
  if (options.syncProblem !== undefined) fields["sync_problem"] = options.syncProblem;
  return `---\n${stringifyYaml(fields)}---\n`;
}
