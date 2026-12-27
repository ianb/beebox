---
title: "Calendar setup surfaces a raw host error and box.json instruction"
workstream: bug-burn-down
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-journey-walk — F newcomer journey
priority: normal
resolution: implemented
---

**Closed (implemented, 2026-12-26):** Settings and Admin say in plain words what is missing, who adds it and where, and what connecting asks Google for.

The Settings path gives a boxholder implementation details without a usable
setup explanation. Calendar setup can point at `_config/box.json` and
`googleServices.calendar: true`, while Admin can only say “Google OAuth is not
configured on this host”. The boxholder cannot tell what access is requested,
which calendar is selected, or which operator must configure the host.

## Research (2026-09-21)

- `beebox/src/frontend/src/components/settings/CalendarSection.tsx:73-83`
  renders the query error and a link to Admin; lines 98-106 describe `.ics`
  pulls during `bbx wakeup`.
- `beebox/src/frontend/src/components/admin/GoogleServicesSection/view.tsx:79-81`
  renders the literal host-configuration error.
- `beebox/src/core/box/config.ts:56-61,130-137` confirms that missing
  `googleServices` disables the service and that `calendar: true` is the box
  policy gate.
- F's `_config/box.json` has only `agentBrowsing: "owner"`; it has no
  `googleServices` key. Screenshot 07 matches the host error. No calendar
  event or reminder was created.

This report does not claim that scheduled work cannot run while the page is
closed. It records the setup and explanation gap only.

Evidence: [journey F report](../../../beebox/test/user-stories/journeys/F-newcomer/reports/2026-09-21.md).

## Re-encounter 2026-10-08 (journey walks)

Still present. [C-reconnecting](../../../beebox/test/user-stories/journeys/C-reconnecting/reports/2026-10-08.md) (row 44) and [F-newcomer](../../../beebox/test/user-stories/journeys/F-newcomer/reports/2026-10-08.md) (row 62): the Google Calendar text in Settings tells the person to edit `_config/box.json` "when the boxholder asks" and to use "box settings" from inside Settings. The priority may be stale given the recurrence.

## Re-encounter 2026-10-09 (journey walks)

Seen again in [F](../../../beebox/test/user-stories/journeys/F-newcomer/reports/2026-10-09.md) (row 44, shot 15): the Google Calendar text tells the person to set `googleServices.calendar: true` "when the boxholder asks". Same as 2026-10-08 row 62. The priority may be stale given the repeat.

## Re-encounter 2026-10-22 (journey walks)

Still present in [F-newcomer](../../../beebox/test/user-stories/journeys/F-newcomer/reports/2026-10-22.md) (row 27). Settings > Google Calendar shows "Set `googleServices.calendar: true` in `_config/box.json` (you may do this when the boxholder asks for Calendar), or enable it in box settings." The text is `serviceNotEnabledMessage` (`beebox/src/google/access.ts:31-37`), written for the agent and shown to the person; "box settings" is the page it appears on. Admin > Google services then says "Not set up on this host". The priority may be stale.

## Fixed 2026-12-26

- The `_config/box.json` text no longer reaches the person (`6ac019795`,
  2026-11-10). Settings says that the service is off and where to turn it on.
- When Google is not set up, Settings now says so in one sentence and points to
  Admin. It showed secret names and `bbx` commands before.
- Admin > Google services now says what is missing (the Google OAuth client id
  and client secret), who adds it and where, and that connecting asks Google for
  Calendar, Gmail and Drive together.
- Settings says that new events arrive the next time the box syncs, not "during
  `bbx wakeup`".
