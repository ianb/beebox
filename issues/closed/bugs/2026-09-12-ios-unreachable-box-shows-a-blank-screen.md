---
title: "The iOS app offers no retry when a box cannot be reached, and shows the dev router's plain-text 503 as the whole page"
workstream: bug-burn-down
area: ios-app
priority: important
labels: [ios, error-reporting, pairing]
filed-by: agent
discovered-by: Ian
discovered-in: main session — a local box opened fine in the browser and showed nothing on the phone
resolution: implemented
---

**Closed (implemented, 2026-12-26):** When a box cannot be reached, or answers a page load with 502-504 or 520-530, the app shows a reason and a Try Again button. It also retries on return to the app and every 60 seconds. Not yet tried on a phone.

Two gaps remain from a report that an unreachable box showed a blank screen.

**No retry on the "Can't reach" view.** When a page load fails, `RootView`
covers the web view with `UnreachableBoxView`
(`ios-app/BeeBox/Views/RootView.swift`). The view gives the reason and advice,
but no button. It goes away only when a later load finishes, and nothing on it
starts one.

**The dev router's plain-text page.** When a phone opens a box through the dev
router, the router first asks the box for a session cookie. If the box answers
503, for example while it is closed for maintenance, the router tries twice
more, 600 ms apart. Then it answers with one line of plain text
(`workstreams-app/src/router/server/proxy.ts`, "Mobile session bootstrap
failed: …"). The app shows that line as the whole page, with "Waiting for the
conversation." under the composer. On 2026-10-16 the boxholder saw this, and
relaunching the app gave the same page. A load that ends in a 503 is not a
failed navigation, so `UnreachableBoxView` does not appear.

A hosted box does not have the second gap: the hub answers a page navigation
with a "closed" page that reloads itself
(`beebox/src/hub/server/box-unavailable.ts`). The dev router cannot simply do
the same, because a reload that WebKit starts carries no device token, and the
session cookie was never made. The app has to start the retry with the token.
One retry in the app, used by both the "Can't reach" view and a 5xx answer to
the page load, would close both gaps.

## History

2026-09-12: the app showed a blank screen when a box could not be reached, for
example with Tailscale down. Fixed in `a1075d5f3`: `UnreachableBoxView` names
the host, and it tells a person who paired from a `localhost` address to pair
again. Its look was not checked on a device.

Checked 2026-12-26: the app does keep a local record of the failure.
`LogForwarder` writes each log line to a queue file on the phone before it
sends it, and sends it when the box answers again.
