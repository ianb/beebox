# Box Layout

The on-disk shape of a beebox. This is the canonical reference for beebox developers; agents working *inside* a box see a different summary in `.beebox/agent-guide.md`.

> **Keeping this in sync:** the canonical directory list is `BOX_LAYOUT` in `src/lib/paths/box-layout-spec/core.ts` — `BOX_DIRS` (`src/lib/paths/core.ts`) and the in-box agent guide (`src/core/agent-guide/guide/box-shape.ts`) both derive from it. When you add, remove, or rename a standard directory, edit `box-layout-spec/core.ts`, then update the `_content/`/`_bookkeeping/`/`_config`/`_publish`/`_tmp`/`tricks`/`.claude` tables below to match — `test/lib/paths/box-layout-spec/core.test.ts` fails if this doc's tables drift from the spec.

## What a box is

A box is a directory whose tracked `package.json` declares the `beebox` dependency, with `_config/` beside it (`isBoxRoot` in `src/lib/box-identity.ts`), so a `git clone` of a box is a box. It's a git repository (`bbx init` initializes one), and the working tree is the entire state of the system — there is no separate database. Boxes live outside this repo (typically `~/src/boxes/<name>/`) so agents operating inside a box don't inherit this repo's AGENTS.md.

A box has **one root**, and everything about the box lives under it:
the npm package (`package.json`, `src/`, `node_modules/` — which is also where the
installed `beebox` package's own reference docs live), the git
repository, the agent's own configuration (`AGENTS.md`, `.claude/`), the
runtime marker and agent guide (`.beebox/`), and every operational area
holding the boxholder's content and the machine's working state. There is no
second root to find or pass around — `boxRoot` means this directory,
everywhere in the codebase and in every path an agent sees.

## The closed root vocabulary

The box root is a **closed vocabulary**: a fixed set of top-level names, plus
the npm/git/agent namespaces above. Everything else at the root is a
`bbx validate`/`bbx status` error. The operational areas are marked with a
leading underscore — `_content/`, `_config/`, `_bookkeeping/`, `_publish/`,
`_tmp/` — so a box path is recognizable *as* a box path on sight: an agent
also handles ordinary filesystem-absolute paths in the course of its work,
and the underscore is the visible marker that keeps `/_config/box.json` from
being mistaken for something like `/etc/hosts`. Below the underscore areas
the vocabulary opens up — `_content/` in particular is where the boxholder
and the agent freely create whatever directories and cards the box needs;
only the root itself is closed. See `docs/implemented-plans/one-root-box-layout.md` for
the full design rationale (the "closed vocabulary at the root, open below
`_content/`" criterion, and the underscore-as-checksum argument).

One reservation carries below the root: the area names themselves. A nested
`_content`, `_config`, `_bookkeeping`, or `_publish` (directory or file) is
refused — by the CLI path guard, the HTTP namespace fence, `bbx validate`,
and the edit hook (`src/lib/box-reserved-segments.ts`). `_tmp` is the one
area name that may nest: it acts the same at any depth (the box `.gitignore`
ignores `_tmp/` unanchored). `_config/_template-updates/` is exempt as a
subtree — it mirrors box-relative destination paths. Other underscore names
below the root (`_unsure`, say) are ordinary names, not reserved.

The box records its shape in the same `package.json`, as
`"beebox": { "shapeVersion": 3, "created": "<ISO date>" }`. `shapeVersion` 3 is
the only shape this engine understands (`getBoxShape`/`boxCodePaths` in
`src/lib/box-shape.ts`); a newer one is refused with "requires a newer beebox".
`created` is the box's birth date, shown on the dashboard. `bbx init` writes the
block, and the `box-shape-record-2026-10` migration copied it from the older
gitignored marker `.beebox/box.json`. Until
`issues/code-quality/2026-10-20-drop-box-marker-fallback.md` lands, the engine
still reads that marker when the block is absent and still writes one on a
fresh init, so an older engine can open the box. A box
created before this layout landed (shapeVersion 2, retired) had two roots — a
package root and a nested `content/` operational root — and is the reason
this layout exists: `getBoxShape` on a v2 box throws rather than silently
resolving the wrong directory. The error no longer points at a conversion — the
v2→v3 migration was deleted on 2026-09-14 once the v2 population reached zero,
so a v2 box can only come from an old backup and cannot be opened. See
`docs/implemented-plans/one-root-box-layout.md` for that history.

The `beebox` dependency is `"link:.beebox/engine"`, the same value on every
machine. `.beebox/engine` is a gitignored symlink to the engine this machine
runs the box with: `bbx init` points it at the running engine, deploy at a
box-owned shim of `/opt/beebox/beebox` beside the box (the box's user cannot
chmod the engine's bins, which `pnpm install` does; see
`deploy/server-bin/bbx-box-install`), worktree setup at the worktree's `beebox/`, and the
docker entrypoint at `/app/node_modules/beebox`. Each install path runs
`bin/box-engine-link` to make the link before `pnpm install` and to check
`node_modules/beebox` after. A clone needs the link before its first install
(`ln -sfn <engine checkout>/beebox .beebox/engine`); without it `pnpm install`
succeeds with no usable engine, and the `engine-link` health check names the
repair. The `engine-link-spec-2026-10` migration converted the older
machine-local `link:` specs; a pinned engine (a `file:` tarball) is left as
it is. See `docs/implemented-plans/portable-engine-dependency.md`.

`getBoxShape` recognizes a box when `<root>/package.json` declares a `beebox`
dependency beside `<root>/_config/` and records `shapeVersion: 3` (or, during
the transition, `<root>/.beebox/box.json` does). A box with neither record is
refused with `MissingShapeRecordError`, which names the recovery.

The agent-configuration entries (`AGENTS.md`, `.claude/`,
`.agents/`, `.codex/`) are guidance surfaces; [box guidance](box-guidance.md)
says which the engine writes, which the box owns, and when each is refreshed.

```
<box-root>/                        THE box root — one root, closed vocabulary
├── package.json                   { "dependencies": { "beebox": "link:.beebox/engine" } }, private
├── pnpm-lock.yaml, tsconfig.json  npm namespace
├── node_modules/                  gitignored; beebox resolves here
├── .git/                          git repository
├── AGENTS.md                      root agent instructions for this box (Claude Code and Codex)
├── .claude/                       agent configuration (rules, skills, memory symlink, settings)
├── .agents/                       Codex-facing mirror of .claude/skills/
├── .codex/                        Codex-facing hook config (mirrors .claude/settings.json)
├── .beebox/                       runtime: dbs, logs, agent guide (and the transitional box.json marker)
├── src/
│   ├── schemas/                    box-local card-type definitions
│   ├── views/                      custom view definitions
│   └── tricks/                     agent-authored scripts (keeps its own nested package.json)
│                                                       ── box namespace (underscore) ──
├── _content/                      ONLY user content — the layout below
├── _config/                       meta-content: connectors, procedures, schedules, guides
├── _bookkeeping/                  the machine's paper trail: jobs, output, archive, trash, usage
├── _publish/                      staged public bundles
└── _tmp/                          scratch space (not committed)
```

Every path an agent sees (URLs, card refs, git trailers) is relative to this
one root. Paths come in two string forms (a leading `/` means
root-relative, not filesystem-absolute; see `src/shared/box-path.ts` for the
authoring vs. internal forms and where each is expected).

A box's URL slug (the `bbx serve`/`bbx hub` path prefix) is derived from the
root directory's own basename (see `boxSlug`/`boxSlugFromShape` in
`src/lib/box-slug.ts`) — stable, since there is only one root to name.

## Top-level layout (`_content/`)

```
_content/
├── briefing.briefing.card   top-level briefing card (bbx init installs)
├── briefing.md
├── Box.landmark.card        root landmark (chat can be scoped to the box root)
├── MAP.md
├── inbox/                   incoming items awaiting triage
├── incoming/                pages and captures sent to the box, not filed yet (git-ignored)
├── chat/                    chat-thread cards
├── docs/                    box-specific docs (optional, agent-authored)
├── people/                  person cards
├── places/                  place cards (named locations)
├── recipes/                 recipe collection
├── todos/                   active todo lists
├── calendar/                two-way Google Calendar sync
├── drive/                   two-way Google Drive sync
└── reviews/retro/           retrospective run reports
    └── tmp-capture/         in-flight capture-mode media: one session dir
                             per capture (chunks/photos + session.json),
                             swept when abandoned (partial delivery); lives
                             inside the relevant chat's context area, not
                             literally under `reviews/`
```

Prepared captures land in a `tmp-capture/` directory inside the target
chat's context area — `_content/tmp-capture/` for a chat scoped to the whole
box, since the root is a closed vocabulary — (tracked and committed, unlike `_tmp/`) as a
capture-session card + attach scope; the chat agent annotates and files
them out — `tmp-capture/` must not accumulate. Flow reference:
`docs/implemented-plans/capture-mode.md`; agent duties:
`node_modules/beebox/box-docs/card-capture-session.md`.

A bulk file-upload batch (dozens of items / ~100 MB dropped at once — camera-roll
batches, document folders) lands the same way, as a sibling `tmp-upload/`
directory inside the target chat's context area: an `upload-batch` card + attach
scope, delivered to chat as a first-class `<upload doc="..." files="N" bytes="..."
failed="M">` message. The chat agent files each item out (destination card attach
scope, or `_content/inbox/`) and deletes the card + attach dir once
everything is placed — there is no terminal "filed" status, deletion *is* the
completion signal, and `tmp-upload/` must not accumulate either. Plan:
`docs/implemented-plans/bulk-file-upload.md`; agent duties:
`node_modules/beebox/box-docs/card-upload-batch.md`.

## Marker and runtime files (root)

| File | Purpose |
|------|---------|
| `.beebox/engine` | Gitignored symlink to this machine's engine; the `beebox` dependency links through it (see above). |
| `.beebox/box.json` | Transitional, gitignored shape marker (`shapeVersion`, `created`). Read only when `package.json` has no `beebox` block; see above. |
| `.bbx-reactor.lock` | Reactor lock. JSON with `pid` and `startedAt`. Removed on clean exit. |
| `.bbx-serve.pid` | Web-server PID file when `bbx serve` is running. |
| `.beebox/serve-endpoint.json` | Machine-owned live server URL and PID, replaced after each successful bind; removed on clean shutdown and possibly stale after a crash. |

## `_content/` — working state and user content

The only open-vocabulary area — everything a boxholder or agent authors.
Items move through the `inbox/` directories as they're processed. **Location
is state** — a card's directory determines its lifecycle stage. From
`BOX_DIRS`:

| Directory | Purpose |
|-----------|---------|
| `_content/inbox/` | Incoming items awaiting triage. Created by connectors, `bbx create`, `bbx scan-import`. (Composer captures don't land here — they deliver to chat; see below.) |
| `_content/inbox/unhandled/` | Items with no clear destination after triage. Pre-existing catch-all; predates the formal triage pipeline (its lifecycle is `docs/triage.md` Open Question #9). |
| `_content/inbox/intake/` | Items being prepared before triage (transcription, OCR, filename normalization). See `docs/triage.md`. |
| `_content/inbox/staged/` | Intake-complete; waiting for the triage agent. |
| `_content/inbox/triaged/` | Per-category holding spots (`<category>/`), plus `_unsure/` for low-confidence items paired with a question card. |
| `_content/inbox/triaged/_unsure/` | Low-confidence triage results; paired with a question card. |
| `_content/incoming/` | Pages sent from the Clerk and phone captures with words, waiting for the chat that quick chat chose to file them. Git-ignored by its own `.gitignore`; a card enters git when it is filed. Not triaged. |
| `_content/recipes/` | Recipe collection (free-form subdirectory tree). |
| `_content/todos/` | Active todo lists — human action items. |
| `_content/drive/` | Google Drive sync (spreadsheets as JSON, docs as markdown). |
| `_content/calendar/` | `.ics` files for two-way Google Calendar sync. |
| `_content/chat/` | Chat-thread cards, one directory per connector/thread (`_content/chat/<connector>/<slug>/`); web chat sessions live under `_content/chat/web/`. |
| `_content/reviews/retro/` | Retrospective run reports (`<runId>.md`): what sessions were examined, what was observed, what belief edits were made. Written by `bbx retro scan`, finalized by the `process-retrospective` procedure. Committed — this is the boxholder's audit trail for retrospective learning. |
| `_content/people/` | Person cards — referenced from briefings, useful for relationship-aware processing. |
| `_content/places/` | Place cards — named locations (Home, Office) the box recognizes; `bbx location get` names the place the boxholder is in, `bbx location mark` stamps a place's coordinates. |

## `_bookkeeping/` — the machine's paper trail

Working state, archives, and usage tracking — machine-owned, distinct from
user content.

| Directory | Purpose |
|-----------|---------|
| `_bookkeeping/jobs/` | Pending job cards for the reactor. Filename pattern: `<timestamp>.<type>.job.card`. |
| `_bookkeeping/output/` | Outbound cards staged for delivery (push notifications, replies). Flushed by `bbx finalize`. |
| `_bookkeeping/resources/` | Connector-synced external state that doesn't belong in the inbox. |
| `_bookkeeping/questions/` | Open questions awaiting a user answer. |
| `_bookkeeping/archive/done/` | Completed items archived after a successful pipeline run. |
| `_bookkeeping/archive/failed/` | Items that errored and were moved out of the working set. |
| `_bookkeeping/archive/processed/` | Items consumed by a procedure step (e.g., raw inputs after digestion). |
| `_bookkeeping/trash/` | Soft-deleted items (`bbx rm` moves here, not to `/dev/null`). |
| `_bookkeeping/usage/` | Usage tracking output — session manifest (`session-manifest.jsonl`) mapping agent sessions to tasks, read by `bbx usage`. |
| `_bookkeeping/procedure/runs/` | Procedure run state. A recent cache, not an archive — no-op runs never persist and `bbx procedure gc` deletes expired runs (git history retains everything). |
| `_bookkeeping/connectors/` | Per-connector sync state (`<name>.state.json`) — machine-owned, split from `_config/connectors/` (which keeps `<name>.json` config and the gitignored `<name>.secret.json`). |

## `_publish/` — staged public bundles

| Directory | Purpose |
|-----------|---------|
| `_publish/` | Staging area for content exported out of the box: the public-site exporter (`site/box-export.ts` in the monorepo) reads a staged card graph from `_publish/public-site/`. Server-managed publications do not use it: each is a `publication` card whose source files live in the card's attach folder (`<Name>.attach/static/` or `<Name>.attach/project/`). |

## `_tmp/` — scratch

| Directory | Purpose |
|-----------|---------|
| `_tmp/` | Scratch space: chat file uploads and other transient staging, swept by wakeup housekeeping. Not committed. |

Housekeeping (`src/core/housekeeping.ts`) removes entries a week old; its
header says which areas age per file, per directory, or are left to their
owner. A new sweep that deletes inside a directory checks it with `lstat`
first, as the `_tmp/figure-stills/` branch does, so it never deletes through a
symbolic link; the `_tmp/browser/` sweep has no such check yet. `bbx figure run`
replaces a card's previous `out/` under `_tmp/figure-run/` once the new run
writes its transcript; output kept across runs goes in a new folder elsewhere
under `_tmp/` (`--out`), staged beside it and published by one rename
(`src/cli/commands/figure/out-path.ts`).

## `_config/` — configuration

Mostly hand-edited by humans, but `bbx init` installs templates.

| Path | What it holds |
|------|---------------|
| `_config/box.json` | Per-box settings: timezone, allowed emails, `agentEngine`/`agentModel` (see `docs/model-policy.md`), `search.areas` and `search.kindWeights` (folders held back from default `bbx search`, and card-type rank weights; see `box-docs/bbx-commands.md`), etc. |
| `_config/connectors/` | Per-connector config: `<name>.json`. Connector credentials live in the machine secret store (`docs/secrets.md`), not in the box; the connectors not yet moved there still keep a gitignored `<name>.secret.json`, as do Google/Gmail OAuth token records. Sync state lives separately, in `_bookkeeping/connectors/`. |
| `_config/schemas/` | Legacy-location check only: schemas live at `src/schemas/` now. A `.ts` file left in `_config/schemas/` is invisible to the loader — `findLegacySchemaFiles` flags it. |
| `_config/procedures/` | Procedure cards (`*.procedure.card`). `bbx init` installs default templates. |
| `_config/schedules/` | Scheduled-script cards (`*.scheduled-script.card`). Fresh `bbx init` boxes enable map refresh and procedure-run cleanup; other seeded schedules require opt-in. |
| `_config/sources/` | Source cards (`*.source.card`): websites read on a schedule. |
| `_config/*.guide.card` | Guide cards (intake, calendar, chat) — agent-facing handling rules. |
| `_config/main.personality.card` | Personality card — voice and behavior tuning for the box's agent. |
| `_config/transcription.json` | Transcription settings. |
| `_config/tts.json` | Which backend speaks chat replies (`openai` or `gemini`); see `docs/plans/tts-backend-selection.md`. |

`*.orig-*.card` and `*.bak` files are pre-edit snapshots, kept for diffing.

## `.beebox/` — runtime artifacts

Generated and managed by beebox itself; not hand-edited. Most contents are gitignored (logs, dbs); the agent guide and event database are the noteworthy exceptions.

| Path | What it is |
|------|------------|
| `box.json` | The transitional shape marker (see above). |
| `agent-guide.md` | Agent-facing overview, regenerated by `generateDocs()` (`bbx init`, chat start, `bbx wakeup`, `bbx docs refresh`). The in-box equivalent of the repo's root AGENTS.md plus this layout doc. Source: `src/core/agent-guide/`. |
| `client-debug.log` | Browser console errors and tagged native iOS diagnostics. See `docs/client-debug-log.md`. |
| `docs-generated-at` | Timestamp of last `generateDocs()` run. |
| `events.db`, `events.db-shm`, `events.db-wal` | SQLite event bus database. |
| `logs/` | Per-run agent session logs (`<sessionId>.log`). |
| `memory/` | The serve process's memory samples and threshold heap profiles, size-capped. See `docs/server/operations.md` (Memory probe). |
| `box-growth-health.json` | Latest box file/directory/Git measurement, acknowledged size baseline, and explicit ongoing-rate expectations used by the growth health warning. Machine-written and schema-validated; use the dashboard actions instead of editing or deleting it. |
| `scheduler.jsonl` | One JSONL line per scheduler tick. Records which scripts ran/skipped/errored. |
| `usage.db` | Token-usage tracking database. |
| `chat-session-history.json`, `chat-session-id.json` | Active chat session state. |
| `chat-sessions.json`, `chat-thread-sessions.json` | Left by the retired Telegram thread sessions; read only by the retrospective walker to attribute old transcripts. |
| `chat-models/<sessionId>.json` | One chat's own model choice. Absent means the chat follows the box default (`docs/model-policy.md`). |
| `retro/state.json`, `retro/observations.jsonl` | Retrospective walker state (which sessions were observed) and the append-only observation ledger that recurrence judgments draw on. Survives transcript clearing. |

## `.claude/` — agent configuration

| Path | Purpose |
|------|---------|
| `.claude/rules/` | Card-handling rules generated from schemas by `generateDocs` (so: `bbx init`, a chat-session start, a `bbx wakeup` cycle, or `bbx docs refresh`). Every generator here is listed in [box guidance](box-guidance.md). |
| `.claude/memory/` | Symlinked to `~/.claude/projects/<box>/memory/` so auto-memory becomes git-tracked. |
| `.claude/settings.json`, `.claude/agents.json` | Standard Claude Code config. |

## `src/` — box-owned code

| Path | Purpose |
|------|---------|
| `src/schemas/` | Box-local card-type definitions (Zod + `beebox/cards`). Has its own AGENTS.md, which points at the [schema-authoring doc](box/schemas.md). |
| `src/views/` | Custom view definitions (rendering customization). |
| `src/tricks/scripts/` | Agent-authored scripts. The agent can write small helpers here. |
| `src/tricks/lib/` | Shared helpers used by `src/tricks/scripts/`. |

Box code imports the engine only through the `exports` map in
`beebox/package.json`, whose targets are under `dist/`. A new public subpath
needs its `exports` entry and a build that emits the target, usually an
`entryPoints` build in `src/scripts/build-cli/build/bundle.ts`. A typed
subpath also needs its declarations (`tsconfig.declarations.json` `files`, or a
copied `.d.ts` as for `view-widgets`); one that plugin bundles import needs a
row in `publicExportsExternal` (`build/plugins.ts`). Check the export from
`dist/` after `pnpm build`: a test box linked to the source tree can hide a
missing step.

## What's *not* in a box

- **No Bee Box application/server code.** A box stores state and config and may contain authored publication source in a `publication` card's attach folder; those site projects build to static files and never run inside the Bee Box server.
- **No plugin code.** A plugin ships inside the engine package (`beebox/plugins/<name>`); the box holds only its activation (`plugins` in `_config/box.json`) and the small stubs under `src/schemas/` and `src/views/` that import and extend it. See [plugins](plugins.md).
- **No global secrets file inside a box.** Connector credentials live in the machine-level secret store (`docs/secrets.md`), outside every box tree, with a per-box grant deciding who may resolve what; secrets do not commute between boxes without an explicit grant. A handful of not-yet-migrated connectors still keep a box-local `_config/connectors/*.secret.json`.
- **No cross-box references.** Boxes are self-contained — one box never reads from another's filesystem.

## Verifying

- `bbx status` summarizes the current pipeline contents.
- `bbx validate` validates every card against its schema.
- `git status` shows uncommitted state — useful when something feels off after a partial wakeup.

## Canonical interface cards

`_config/interface/dashboard.card`, `_config/interface/settings.card`, and
`_config/interface/browse.card` are the required interface anchors. Their bare
filenames infer their types. Frontmatter title and markdown notes are editable;
live instrument state is not stored in the cards. Browse keeps its directory
and selected detail in view state. With no directory in its state, Browse
opens on `_content/`, where a person's time goes; the box root with its five
areas is one step away through the "Whole box" row at the bottom of the
content listing, or a direct link to directory `""`. In the content listing,
a seeded template folder that holds no cards folds behind "N more" until it
does; a folder the person made never folds (`docs/implemented-plans/front-door.md`,
Track D).

Fresh initialization seeds these files before recording migrations; every
existing box already has them (the seeding migrations are retired). After completion, full validation checks
the working tree and commit validation checks the Git index. Before completion,
missing anchors are allowed, but a commit cannot remove an anchor already in
HEAD. Restore accidental removals from Git; administrative migration enrollment
requires the complete valid set and never creates files.
