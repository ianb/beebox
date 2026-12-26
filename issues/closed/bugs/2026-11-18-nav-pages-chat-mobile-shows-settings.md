---
title: "nav-pages: phone \"chat\" checkpoint captures the Settings page"
labels: [tours]
workstream: tour-check
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-tour-check — weekly tour check run 20261118-161345
priority: normal
resolution: implemented
---

**Closed (implemented, 2026-12-23):** Not reproduced on 2026-12-16 or 2026-12-23: the phone chat checkpoint shows chat. No specific fix was identified.

The `chat` checkpoint's mobile screenshot shows the Settings page (the system
theme grid), the same view as `settings.mobile.png`; the desktop screenshot
shows chat. The checkpoint's expectations did not fail, so either the phone
pass lands on the previously open tab or the expectations do not tell chat from
settings. The tour check found no landing that explains it.

## Evidence

- Tour `nav-pages`, checkpoint `chat`, mobile:
  `beebox/test/tours/.artifacts/nav-pages/2026-11-18T22-44-40-162Z/chat.mobile.png` (compare
  `settings.mobile.png`).

## 2026-12-16 (tour check run 20261216-162850)

The screenshot review of `nav-pages/2026-12-16T22-32-52-764Z/chat.mobile.png`
saw the chat view, not Settings. If the next run shows the same, close this.

## 2026-12-23 (tour check run run-20261223-164004)

`beebox/test/tours/.artifacts/nav-pages/2026-12-23T22-44-17-403Z/chat.mobile.png`
shows the chat view again, the second run in a row.
