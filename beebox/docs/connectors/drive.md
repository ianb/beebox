# Drive

Google Docs, Sheets, and folders as cards: synced, mirrored, or pointed at.

## What it is

Three kinds of Drive card, three promises:

- **Synced file** (`.gdoc.card` / `.gsheet.card`) -- content mirrored two-way:
  pull from Drive, push local edits back.
- **Mirrored folder** (`.gfolder.card`) -- the directory the card sits in
  mirrors the Drive folder's membership.
- **Pointer** (`.glink.card`) -- "this Drive item exists, here is where, here is
  what it is for." Nothing is copied.

Every one of them is a card; there is no mount config to edit.

## Prerequisites

1. **Google OAuth** configured (see [Google auth](google-auth.md))
2. **Drive service** enabled for the box: set `googleServices.drive: true` in `_config/box.json` or toggle it in the Admin page
3. The OAuth scopes `drive.readonly` and `drive.file` are already included in the default scope set

## Quick Start

```bash
# Inspect a spreadsheet before adding
bbx drive inspect https://docs.google.com/spreadsheets/d/1abc.../edit

# Mount it at a local path
bbx drive add https://docs.google.com/spreadsheets/d/1abc.../edit _content/drive/budget

# Sync all mounted files
bbx drive sync

# Check status
bbx drive status

# Browse your spreadsheets
bbx drive list

# Mirror a whole Drive folder into a directory
bbx drive mount https://drive.google.com/drive/folders/1xyz... _content/drive/recipes

# Keep a pointer to something the box should know about but not copy
bbx drive link https://drive.google.com/file/d/1pdf.../view _content/drive/Lease
```

## How It Works

### File Layout

Each synced spreadsheet creates a card file and an attach scope of JSON files:

```
_content/drive/Budget.gsheet.card     # frontmatter metadata (title, Drive ID, link, tabs)
_content/drive/Budget.attach/
  Summary.json                          # one JSON per sheet tab
  Expenses.json
  Income.json
```

### The Card is the Config

The `.gsheet.card` file's frontmatter carries a `drive:` map holding what Drive reports about the file -- its `id` (the link to Google Drive), `link`, `owner`, and `modified` (when it last changed on Drive) -- plus a `sheets:` list of `{ref, title, gid}` objects pointing at each tab file in `Budget.attach/` via the `attach/` virtual prefix. Moving the card (and its `.attach/` scope) to a new location with `bbx mv` is safe -- the link is maintained. No separate config file is needed for individual files.

### Stop or resume syncing one file

Use `bbx rm <card-path>` to stop syncing one Drive file without deleting the
remote Google file. The command moves the card and its attach scope to
`_bookkeeping/trash/`; the Drive connector treats that committed trash card as a
durable tombstone. It neither syncs the trashed card nor re-creates it from a
configured folder mount.

Restore the card and its attach scope from trash to resume syncing. Running
`bbx drive add` for the same Drive file also creates a new live mount.

A raw hard delete has different folder semantics. Hard-deleting an
individually added card untracks it, but hard-deleting a child of a configured
folder mount leaves the folder subscription in force, so the next sync
discovers the child again. Use `bbx rm` to exclude one folder child, or remove
the folder entry from `_config/connectors/google-drive.json` to stop tracking
the whole folder.

### Ambiguous local identity fails closed

One Drive file has one card. When local identity is ambiguous, the connector
declines to sync rather than guessing — the run reports a failure (which
`bbx engine wakeup` counts as a connector error) and names the paths involved:

- **Two live cards with the same `drive.id`.** Transient content hashes are
  keyed by Drive ID while attachments live per card, so syncing either copy can
  push its stale attachments over the other's edit. Neither is synced; delete
  or re-point one card to resolve it. `bbx drive add` refuses a Drive file that
  a live card already claims.
- **A remote file whose derived card name is already taken by a different
  `drive.id`.** Folder discovery reports the collision instead of skipping the
  child silently. Rename the local card (or the Drive file) to give the child a
  free name.
- **A Drive card whose `drive.id` cannot be read.** It may be the trash
  tombstone that suppresses a folder child, so folder discovery is skipped
  entirely for that run; per-card sync still runs. Fix or remove the card.

`bbx drive status` lists all three alongside the healthy mounts.

### Sync Flow

On `bbx engine wakeup` or `bbx drive sync`:

1. The connector finds live Drive cards outside infrastructure and
   `_bookkeeping/trash/`, while retaining trash Drive IDs as folder-discovery
   tombstones
2. For each live card, reads the `drive.id` field
3. Compares local JSON content hashes with stored hashes:
   - **Local file unchanged** -- pull remote changes (overwrite JSON)
   - **Local file edited** -- push changes to Google Sheets via API
   - **Nothing changed** -- skip the Sheets API. A spreadsheet is read only when
     its Drive metadata, its comments, or its card changed, and otherwise again
     after 6 to 12 hours, because `TODAY()` or an import changes values without
     an edit
4. Updates the card metadata (`title`, and `drive:` with Drive's modified time)
5. Stages and commits changes

### Google's request limit

The Sheets API allows 60 reads a minute per user, and reading one spreadsheet
takes one request plus two per tab. `services/google-drive/sheets-quota.ts`
sends at most 50 requests a minute per sync. After a 429 it waits (Google's
`Retry-After`, or 2 to 32 seconds) and tries again, up to 3 minutes of waiting
in one sync. When that is not enough, the spreadsheets still to read are
**deferred**: the sync succeeds, prints how many cards it left, and the next
sync reads them. A card deferred for more than 6 hours is reported as an error.
The pacing is per sync, so boxes that share a Google account share the quota
without seeing each other. A spreadsheet of about 100 tabs or more does not fit
in one sync's waiting time and cannot be synced.

### Data Format

Each tab is a JSON file with one row per line:

```json
[
["Name", "Amount", "Total"],
["Alice", 100, {"f": "=SUM(B2:B3)", "v": "250"}],
["Bob", 150, ""]
]
```

- Plain cells are bare values (strings, numbers, booleans, null)
- Formula cells are objects: `{"f": "=SUM(...)", "v": "computed result"}` -- both the formula and the display value
- When pushing edits, formula strings are sent with `USER_ENTERED` so Google Sheets parses them

### Editing Spreadsheets

Edit the JSON file directly and commit. For plain cells, change the value. For formula cells, edit the `f` field. On next sync, the connector detects the change (via content hash) and pushes it to Google Sheets.

**Do NOT hand-edit the `.gsheet.card` frontmatter** -- it is managed by the connector.

## CLI Commands

| Command | Description |
|---------|-------------|
| `bbx drive inspect <url-or-id>` | Preview Drive metadata (title, tabs, owner) |
| `bbx drive add <url-or-id> <path>` | Sync a Doc or Sheet at a local path |
| `bbx drive mount <url-or-id> <dir>` | Mirror a Drive folder into a directory |
| `bbx drive link <url-or-id> <path>` | Keep a pointer to any Drive item |
| `bbx drive unmount <dir-or-card>` | Stop mirroring a folder (children stay) |
| `bbx drive sync` | Sync every Drive card |
| `bbx drive status` | Show every Drive card, its kind, and its state |
| `bbx drive list [folder-url]` | Browse spreadsheets (or files in a folder) |

`bbx drive status` names each card's kind -- `file` (synced two-way), `folder`
(mirrored), or `link` (a pointer, nothing copied) -- and prints a synced file's
conflict, and a folder mount's last sync time and its error when that sync
failed.

The `<url-or-id>` argument accepts:
- Full Google Sheets URL: `https://docs.google.com/spreadsheets/d/FILE_ID/edit`
- Full Drive URL: `https://drive.google.com/file/d/FILE_ID/view`
- Drive folder URL: `https://drive.google.com/drive/folders/FOLDER_ID`
- Drive open URL: `https://drive.google.com/open?id=FILE_ID`
- Bare file ID

## Folder Mounts

A folder mount is a **card**, not config. `bbx drive mount <folder-url> <dir>`
writes a `.gfolder.card` inside `<dir>` and mirrors the Drive folder there
immediately:

```bash
bbx drive mount https://drive.google.com/drive/folders/FOLDER_ID _content/drive/recipes
```

The box's settings page runs the same operation over tRPC
(`webapp/trpc/routers/drive.ts`, `components/settings/DriveSection.tsx`): it
lists every mount with its last sync, any error, and child counts, and its "Mirror a folder" /
"Add a pointer" forms are `mount` and `link` — so the page and the CLI cannot
hold different ideas of what a mount is.

```
_content/drive/recipes/Recipes.gfolder.card      # the mount
_content/drive/recipes/Sourdough.gdoc.card       # a Doc child, synced two-way
_content/drive/recipes/Scan_2024.glink.card      # a PDF child, pointed at
_content/drive/recipes/desserts/Desserts.gfolder.card   # a subfolder, mirrored
```

**The directory is the mount.** There is no mount table -- the card's own
location is the configuration. `<dir>` is required and never guessed. One
directory holds one mount; a second `mount` into the same directory is refused,
as is mounting a folder some other live card already claims. `bbx mv` of the
directory moves the mount with its children; `bbx mv` of the card alone re-homes
the mirror to the card's new directory.

**What the mirror promises.** Membership follows Drive one-way, on every sync:
Docs and Sheets become synced cards, subfolders become subdirectories with their
own `.gfolder.card`, shortcuts resolve to their target, and everything else --
PDFs, Slides, images -- becomes a `.glink.card` **pointer**: its Drive name as `title`, and
`drive:` with its id, link and mime type, with nothing copied and a body for whoever wants to write down what it
is for. Recursion is bounded (8 levels, 500 folders per pass) and the folder
card carries its Drive name as `title`, `drive:` with the folder's id and link,
plus `error` when the last pass failed. When each pass ran is kept in the
gitignored Drive state (`folders` in `_bookkeeping/connectors/google-drive.state.json`),
not on the card, so a pass that found nothing new changes no tracked file and
makes no commit. `bbx drive status` prints a synced file's `drive.modified` as
"Modified on Drive" and a folder's last pass as "Last synced".

**Pointers on their own.** `bbx drive link <url> <path>` writes a pointer to any
Drive item -- folders included -- with `origin: manual` (a mirror's pointers
carry `origin: mirror`). The path gets `.glink.card` appended if you leave it
off. The connector re-stamps a pointer's Drive metadata on each sync and never
touches its body.

**Unmounting.** `bbx drive unmount <dir-or-card>` is exactly `bbx rm` on the mount
card: it moves to `_bookkeeping/trash/` and **every child stays where it is** -- synced
cards keep syncing on their own, pointers keep pointing, nothing is deleted. The
trashed card also acts as a tombstone, so a parent mirror will not re-create the
mount. Pass either the mount directory or the card itself; a directory holding
two mount cards is refused rather than guessed at.

**A child trashed on Drive** has its card moved to `_bookkeeping/trash/` too. A child
that merely left the folder (moved elsewhere, or access lost) is left alone and
keeps syncing; the sync reports it as `not-in-folder`.

### Automatic conversion from the old config

Boxes set up before folder mounts were cards carry a `folders` array in
`_config/connectors/google-drive.json`. The **first sync converts it**: each entry
becomes a `.gfolder.card` in its `localPath` (mirrored on the same pass), and the
config is rewritten without the entry, in the same commit. It is idempotent, and
nothing needs to be run by hand.

One case is refused rather than converted: an entry whose `localPath` already
holds a `.gfolder.card` for a *different* Drive folder. That entry is logged and
left in the config -- converting it would put two mirrors in one directory --
until someone trashes the card or repoints the entry.

## Architecture

The connector uses a **type handler registry** (`drive-types.ts`) so new file types can be added later (Google Docs as markdown, regular file downloads, etc.) without changing the core connector logic.

Current handlers:
- **Sheets** (`drive-handler-sheets.ts`) -- exports as JSON per tab, with formulas
- **Docs** (`drive-handler-docs.ts`) -- exports as markdown

A Drive item with no handler is not an error: the folder mirror emits a
`.glink.card` pointer for it (`schemas/glink.tsx`), and a folder mount itself is
a `.gfolder.card` (`schemas/gfolder.ts`) driven by `drive-folder-sync.ts`.

## Limitations

- **Regular files** (PDFs, images) are pointed at, not downloaded -- a
  `.glink.card` records what and where, and nothing is copied
- **No new file creation** -- the connector only syncs existing Drive files
- **Export size** -- Google Sheets API has a 10MB response limit per request
- **Comments/formatting** -- JSON export preserves computed values but not formatting or comments. Edit in Google Sheets for formatting; edit JSON for data.

## Troubleshooting

### "Google auth not configured"

Connect Google on the Admin page (Google Services section).

### "Calendar service not enabled" (but you want Drive)

Enable Drive separately: set `googleServices.drive: true` in `_config/box.json`.

### Sync doesn't detect local changes

The connector compares content hashes stored in transient state (`_bookkeeping/connectors/google-drive.state.json`). If this file is missing (e.g., new machine), the connector treats all files as fresh pulls. Re-sync to establish hashes.
