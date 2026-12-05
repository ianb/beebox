---
title: "Hand-copied lists and constants found by a duplicate scan"
workstream: mirrors-cleanup
area: beebox
labels: [duplication]
filed-by: agent
discovered-by: agent
discovered-in: main session — a Coherence Mirrors scan of the repo
resolution: implemented
---

**Closed (implemented, 2026-12-05):** Resolved on worktree-mirrors-cleanup (9fbd58625..677d15f6e); cross-model review fixes in 042708101 and 40abf9972.

A Coherence Mirrors scan (duplicated values and hand-kept lists) found these
copies. Each was checked against the code. Fix each one by importing or
deriving from one source, or record why the copy differs on purpose.

- [x] **Asset-path regex.** `beebox/src/webapp/server-box-scope.ts:51` and
  `beebox/src/webapp/server-root/root-routes.ts:45` hold the same
  `ASSET_EXTENSIONS` regex. Done: both import `STATIC_FILE_PATH` from
  `beebox/src/webapp/static-file-path.ts`.
- [x] **User-story groups.** The same 15 group names are in
  `beebox/src/scripts/user-stories/render/core.ts` (`GROUP_TITLES`,
  `GROUP_ORDER`), `validate-discovery.ts` (`GROUPS`), and
  `discover.workflow.ts` (`GROUPS`). Done: `user-stories/groups.ts` holds
  the titles in catalog order; the render and the validator import it. The
  workflow cannot import, so `test/scripts/user-stories/groups.test.ts`
  checks its `GROUPS` and `GROUP_DEFS` against `groups.ts`.
- [x] **Issue categories.** `beebox/src/dev/doc-check/frontmatter.ts`,
  `bin/commit-provenance.ts`, `workstreams-app/src/server/main/issue-domain.ts`,
  and `schedules/manual-tests/check.ts` each list the issue directories. Some
  leave out `deferred`; check whether each omission is deliberate. Done: all
  four import `beebox/src/dev/doc-check/issue-categories.ts`. `deferred/` is
  a holding directory, not a category (a deferred issue names its category
  in frontmatter), so each omission is deliberate: the doc check matches
  `deferred/` with its own pattern, `commit-provenance.ts` adds it so an
  `Issue:` trailer can name a deferred issue, the issues browser lists open
  and closed category issues but not deferred ones, and the manual-test
  triage appends only to open category issues. A fifth copy, the
  `issueRelPathSchema` pattern in `workstreams-app/src/shared/documents.ts`,
  now checks the category through the same module. The frontend's image
  renderer used its own image-extension pattern; it now uses
  `isImageFileName`.
- [x] **Voice map.** `OPENAI_TO_GEMINI` in `beebox/src/core/tts/voices.ts` is
  a `Record<string, string>` over the voices in
  `beebox/src/shared/voice-models.ts`. Type it as a record over the voice
  model type so the compiler requires every voice. Done: typed
  `Record<VoiceModel, GeminiVoice>`.
- [x] **Accessibility role sets.** `WIDGET_ROLES`
  (`beebox/src/frontend/src/lib/ui-scan/live-dom/roles.ts`),
  `INTERACTIVE_ROLES` (`browse/src/controls.ts`), and `ACTIVATION_ROLES`
  (`beebox/src/core/views/advice/ime-enter.ts`,
  `personal-vibe-check/rules/ime-safe-enter.ts`) differ by a few roles. Some
  differences are intended. Share what is the same; name what differs.
  Done: `INTERACTIVE_ROLES` no longer exists in `browse/`. `WIDGET_ROLES`
  (roles the UI scan reports as controls) and `ACTIVATION_ROLES` (roles where
  Enter activates, so an Enter handler needs no IME check) mean different
  things: a `textbox` is a control but not an activation role. The two
  `ACTIVATION_ROLES` copies are a deliberate port (a box cannot import the
  preset at runtime); the shared `ime-safe-enter.cases.ts` now has one case
  per activation role and one non-activation role, so the copies cannot
  drift.
- [x] **Tracked compiled file.** `dev/journeys/figures.js` is committed next to
  `dev/journeys/figures.ts`. The repo writes code in TypeScript. Remove the
  `.js` or make it a thin loader, and make sure what serves the page still
  works. Done: removed. Nothing loads it; it was `tsc` output committed with
  the original. `overview.md` embeds the SVGs under `figures/`.

Not actionable from the same scan: exhaustive `switch (n.kind)` visitors in
`canvas-loop/src/gpu/`, per-tool tables keyed by tool name, and generated
files that copy their source.
