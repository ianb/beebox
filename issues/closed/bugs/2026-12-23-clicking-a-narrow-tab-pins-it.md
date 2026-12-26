---
title: "Clicking the middle of a narrow tab pins it instead of opening it"
workstream: bug-burn-down
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: journey K-dentist, 2026-12-23
resolution: implemented
---

**Closed (implemented, 2026-12-26):** On a narrow tab that is not active, hover no longer shows the pin, so a click in the middle opens the tab. The pin shows once the tab is active or has keyboard focus.

With about five tabs open beside the chat, each shrinks to its minimum width
(`min-w-[5.5rem]`, `SidecarTabStrip/view.tsx`). On hover the pin and close buttons
appear, and at that width the pin covers the middle of the tab. A click there pins the
tab and does not open it. It happened twice in one walk, and the first time the
person did not know what they had done.

The walker's tool clicks the exact center, so a person may hit it less often. Not
measured in a browser.

Possible fix: show no pin on a tab that is not the active one when tabs are at
minimum width.
Evidence: [report](../../../beebox/test/user-stories/journeys/K-dentist/reports/2026-12-23.md), row 4.
