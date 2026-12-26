---
title: "bbx chat screenshot can print an HTML error page, and a retry asks the person a second time"
workstream: bug-burn-down
area: beebox
labels: [production]
filed-by: agent
discovered-by: agent
discovered-in: production box field report (2026-11-29)
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The server answered 'no answer in time' with status 504, and Cloudflare replaces 502 and 504 bodies with its own HTML page, so the agent never saw the reason and asked again. These answers now use 409, also for `bbx chat ui`, `open` and `get-last-audio`. The cause is inferred; the original status was not recorded.

On a production box, the first `bbx chat screenshot` call printed an HTML error page instead of a short error. The agent then retried, and the retry asked the person for a screenshot again; the person declined that second request.

Where the HTML comes from: when the server body is not JSON, the command prints it whole (`beebox/src/cli/commands/chat/command.ts:241`: `error: server returned ${result.status}: ${result.body}`). The same line shape sits at `:277` for an unknown error code, and in the sibling commands at `:95` and `:154`. An HTML body (a proxy or hub error page, for example) fills the agent's context and hides the cause.

Cause not found. The report does not say which status the first call got. The first request may have reached the person (so a request was already pending) while the error came from the hub or a timeout. Check whether the 45-second long-poll (`command.ts:178-190`) can fail at a proxy after the server already prompted the person.

Wanted: a failure message of one line (status and a short reason, body truncated and stripped of markup), and no second prompt for a request the person already saw, or an error text that tells the agent the person may already have been asked.

## Status 2026-11-29

The HTML-page part is fixed in 4d72d2250 (`nonJsonError`). The cause of the second prompt is still unknown; server logs had nothing. Leave open for that.

## Likely cause, and fix, 2026-12-26

On production a box agent reaches the server through its public URL
(`listenBaseUrl` in `beebox/src/webapp/server/serve-publish.ts`), so the request
goes through Cloudflare. The server answered "nobody responded in time" and "no
chat tab is open" with status 504, and "the tab could not capture" with 502.
Cloudflare replaces the body of a 502 or 504 from the origin with its own HTML
page ([its documentation](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-502-504/)).
So the agent did not see `timeout: the request was seen but not answered`. It saw
an HTML page, and it asked again.

These answers now use 409, as `declined` already did
(`BROWSER_UNANSWERED_STATUS` in `beebox/src/webapp/routes/chat/helpers.ts`). The
same change covers `bbx chat ui`, `bbx chat open` and `get-last-audio`, which had
the same fault. The cause is inferred from the code and Cloudflare's
documentation; the original call's status was never recorded.
