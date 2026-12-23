---
title: "mobile-contract.md lacks capture rows"
workstream: skill-review
area: beebox
filed-by: agent
discovered-in: worktree-skill-review — codex review of the new bbx-ios-overlap skill
priority: normal
---

`docs/mobile-contract.md` presents itself as the canonical Contract Surface
Index (§7) with a same-commit sync rule, but it lags shipped code:

- No capture rows at all, while `src/webapp/routes/capture.ts` (moved to `beebox/src/webapp/routes/capture/register.ts`) ↔
  `ios-app/BeeBox/Services/CaptureAPI.swift` is a live contract surface.
- The hook anchor block (§11) omits `capture/register.ts`, `CaptureAPI.swift` and
  `CaptureUploadCoordinator.swift`, so the commit tripwire never fires for
  changes to those files.

The `bbx-ios-overlap` skill carries a caveat about this gap; drop it once the
index and anchor block cover capture.

The bulk-upload half of this issue ended 2026-12-23, when bulk upload was removed.
