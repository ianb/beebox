---
title: "Hand-copied lists and constants found by a duplicate scan"
workstream: unattached
area: beebox
labels: [duplication]
filed-by: agent
discovered-by: agent
discovered-in: main session — a Coherence Mirrors scan of the repo
---

A Coherence Mirrors scan (duplicated values and hand-kept lists) found these
copies. Each was checked against the code. Fix each one by importing or
deriving from one source, or record why the copy differs on purpose.

- [ ] **Asset-path regex.** `beebox/src/webapp/server-box-scope.ts:51` and
  `beebox/src/webapp/server-root/root-routes.ts:45` hold the same
  `ASSET_EXTENSIONS` regex.
- [ ] **User-story groups.** The same 15 group names are in
  `beebox/src/scripts/user-stories/render/core.ts` (`GROUP_TITLES`,
  `GROUP_ORDER`), `validate-discovery.ts` (`GROUPS`), and
  `discover.workflow.ts` (`GROUPS`).
- [ ] **Issue categories.** `beebox/src/dev/doc-check/frontmatter.ts`,
  `bin/commit-provenance.ts`, `workstreams-app/src/server/main/issue-domain.ts`,
  and `schedules/manual-tests/check.ts` each list the issue directories. Some
  leave out `deferred`; check whether each omission is deliberate.
- [ ] **Voice map.** `OPENAI_TO_GEMINI` in `beebox/src/core/tts/voices.ts` is
  a `Record<string, string>` over the voices in
  `beebox/src/shared/voice-models.ts`. Type it as a record over the voice
  model type so the compiler requires every voice.
- [ ] **Accessibility role sets.** `WIDGET_ROLES`
  (`beebox/src/frontend/src/lib/ui-scan/live-dom/roles.ts`),
  `INTERACTIVE_ROLES` (`browse/src/controls.ts`), and `ACTIVATION_ROLES`
  (`beebox/src/core/views/advice/ime-enter.ts`,
  `personal-vibe-check/rules/ime-safe-enter.ts`) differ by a few roles. Some
  differences are intended. Share what is the same; name what differs.
- [ ] **Tracked compiled file.** `dev/journeys/figures.js` is committed next to
  `dev/journeys/figures.ts`. The repo writes code in TypeScript. Remove the
  `.js` or make it a thin loader, and make sure what serves the page still
  works.

Not actionable from the same scan: exhaustive `switch (n.kind)` visitors in
`canvas-loop/src/gpu/`, per-tool tables keyed by tool name, and generated
files that copy their source.
