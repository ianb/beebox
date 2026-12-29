/**
 * Sheet card schema — metadata for a Google Sheets spreadsheet synced to the box.
 *
 * Pure frontmatter. Each tab's JSON data lives in the card's `.attach/`
 * scope; each entry in `sheets:` is a `{ref, title, gid}` object pointing
 * at one tab file.
 *
 * `drive:` holds what the connector copied from Drive (the file's `id`,
 * `link`, `owner`, and `modified` time). `title` is the spreadsheet's title.
 *
 * Example file layout:
 *   _content/drive/Budget.gsheet.card
 *   _content/drive/Budget.attach/Summary.json
 *   _content/drive/Budget.attach/Expenses.json
 */

import { stringify as stringifyYaml } from "../lib/yaml-package.js";
import { z } from "zod";
import { cardSchema, type InferCardFields } from "../exports/cards.js";

const SheetTab = z.object({
  ref: z.string(),
  title: z.string(),
  gid: z.string(),
});

export const GsheetSchema = cardSchema("gsheet", {
  brief: "A synced Google Sheet",
  description: "A Google Sheets spreadsheet synced by the drive connector — tab data as attached JSON files, pushed back on sync",
  category: "synced",
  fields: {
    title: z.string(),
    drive: z.object({
      id: z.string(),
      link: z.string(),
      owner: z.string(),
      // Drive's `modifiedTime`: when the file last changed on Drive.
      modified: z.string(),
    }),
    sheets: z.array(SheetTab),
    comments: z.object({ ref: z.string() }).optional(),
  },
  instructions: `# Gsheet Cards

**Location:** Anywhere in the box, commonly \`_content/drive/\`.

Each synced Google Spreadsheet has a \`.gsheet.card\` metadata file plus
an attach scope (\`{basename}.attach/\`) containing one JSON file per
sheet tab. The \`sheets:\` field lists \`{ref, title, gid}\` entries
pointing into that scope.

## Data format
Each tab is a JSON file with one row per line. Cell values are:
- Plain values: strings, numbers, booleans, or null
- Formula cells: \`{"f": "=SUM(A1:B1)", "v": "$42.00"}\` — \`f\` is the
  formula, \`v\` is the computed display value

## Reading spreadsheet data
1. Read the card to understand structure: title, tabs, Google link
2. Read the JSON tab files — plain values are bare, formula cells have
   both the formula and computed result. Computed values can be up to
   about 12 hours old when nobody edits the sheet (\`TODAY()\`, imports)

## Editing spreadsheet data
Edit the JSON file directly and commit. For plain cells, just change
the value. For formula cells, edit the \`f\` field (the \`v\` field will
be updated on next sync). On next sync (\`bbx wakeup\` or
\`bbx drive sync\`), local changes are pushed to Google Sheets. Do NOT
modify the card frontmatter — it is managed by the connector.
\`drive:\` is what Drive reports about the file: its \`id\`, \`link\`,
\`owner\`, and \`modified\` (when it last changed on Drive). One
exception: \`contains:\` is agent-owned and survives sync; set it freely
(\`bbx contains update\`).

## Comments
Collaborative feedback from the upstream spreadsheet is captured as a
sidecar inside the attach scope (\`{basename}.comments.json\`), referenced
by the \`comments.ref:\` field when present. It holds the full comment
thread: content, author, timestamps, resolved status, the anchored text,
and replies. This is read-only context regenerated on each pull — editing
or pushing tab data does NOT write comments back upstream. Read it to
understand reviewer feedback; don't expect changes to round-trip.

## Moving spreadsheets
Moving the card moves its attach scope (with the tab data inside)
atomically — the \`drive.id\` field maintains the link to Google Drive.`,
});

export type GsheetFields = InferCardFields<typeof GsheetSchema>;

export function createGsheetTemplate(options: {
  driveId: string;
  title: string;
  modified: string;
  link: string;
  owner: string;
  sheets: Array<{ ref: string; title: string; gid: string }>;
  commentsFile?: string | undefined;
}): string {
  const fields: Record<string, unknown> = {
    drive: { id: options.driveId, link: options.link, owner: options.owner, modified: options.modified },
    title: options.title,
    sheets: options.sheets,
  };
  if (options.commentsFile !== undefined) {
    fields["comments"] = { ref: `attach/${options.commentsFile}` };
  }
  return `---\n${stringifyYaml(fields)}---\n`;
}
