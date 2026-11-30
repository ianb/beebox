---
title: "bbx chat screenshot can print an HTML error page, and a retry asks the person a second time"
workstream: unattached
area: beebox
labels: [production]
filed-by: agent
discovered-by: agent
discovered-in: production box field report (2026-11-29)
---

On a production box, the first `bbx chat screenshot` call printed an HTML error page instead of a short error. The agent then retried, and the retry asked the person for a screenshot again; the person declined that second request.

Where the HTML comes from: when the server body is not JSON, the command prints it whole (`beebox/src/cli/commands/chat/command.ts:241`: `error: server returned ${result.status}: ${result.body}`). The same line shape sits at `:277` for an unknown error code, and in the sibling commands at `:95` and `:154`. An HTML body (a proxy or hub error page, for example) fills the agent's context and hides the cause.

Cause not found. The report does not say which status the first call got. The first request may have reached the person (so a request was already pending) while the error came from the hub or a timeout. Check whether the 45-second long-poll (`command.ts:178-190`) can fail at a proxy after the server already prompted the person.

Wanted: a failure message of one line (status and a short reason, body truncated and stripped of markup), and no second prompt for a request the person already saw, or an error text that tells the agent the person may already have been asked.

## Status 2026-11-29

The HTML-page part is fixed in 9d518d970 (`nonJsonError`). The cause of the second prompt is still unknown; server logs had nothing. Leave open for that.
