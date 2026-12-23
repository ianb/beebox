---
title: "A page you have open shows \"404 Not Found\" when the box moves its file"
workstream: unattached
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: journey K-dentist, 2026-12-23
priority: normal
---

A person had an email open beside the chat. They asked the box to keep it, and the
agent moved it to another folder with `bbx mv`. The open page then said "Not up to
date. Failed to load: 404 Not Found", as if the email were lost.

Expected: the tab follows the file to its new place, or says it moved, with a link.
The client debug log has `refresh-failed … surface=card-body kind=not-found`.
Evidence: [report](../../beebox/test/user-stories/journeys/K-dentist/reports/2026-12-23.md), row 3.
