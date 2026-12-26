---
title: "`bbx chat ui` returned no-client for an iPhone-app chat, and why the phone did not answer is not known"
workstream: bug-burn-down
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: main — production box feedback triage (bbx feedback)
priority: normal
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The scan listed no native controls because the composer never received the control registry; it now lists them. The no-client answer comes from an app in the background, and the message says so. That this was the original report's cause is inferred.

On a chat session with `channel="ios-native"`, `bbx chat ui` returned
`no-client: no client is attached to this chat session`. The agent could not
see any on-screen control, so it could not tell the iPhone user which button
attaches a photo. This was one report, from feedback on a production box.

## What the code does

`bbx chat ui` posts to `/api/chat/ui/request`
(`beebox/src/webapp/routes/chat/ui-routes.ts`). The server sends a
`ui-scan-request` event and waits 2 seconds for a page to acknowledge it. With
no acknowledgment it answers `no-client`.

The iPhone app is meant to answer. Its web view runs the same page code, and
`ui-scan-request-handler.ts` (under
`beebox/src/frontend/src/components/chat/everywhere/InteractiveChat/`)
acknowledges first, then asks the native app for its controls
(`ios-app/BeeBox/Models/NativeControlRegistry.swift`) and adds them to the
answer. If the native part fails, the answer says so
(`dom-native-unavailable`). So `no-client` means that the page did not
acknowledge at all.

## Open: why the page did not answer

Checked 2026-12-26 by reading the code. Any of these gives `no-client`:

- The phone was locked or the app was in the background, so iOS had suspended
  the page. This is the ordinary state when a person dictates a message and
  puts the phone away.
- The app was on its native box screen, where the web view may not exist
  (`ios-app/BeeBox/Models/RootSurface.swift`).
- The page showed a different session: the handler needs an exact match.
- The page's event connection was down at that moment.

Settled 2026-12-26 on a simulator with the worktree's test box. With the chat
on screen the page answered. After the app had been in the background for 20
seconds the same request returned `no-client`. So the event does reach the page on iOS,
and a suspended app is enough to explain the report. The message now says that
a phone that is locked, or on another app or screen, cannot answer.

The same run found a second defect, which alone made the scan useless for the
photo button: the app answered with zero native controls, because the composer
never received the control registry (`RootView.webContent`). Fixed the same
day.

The earlier note said what would settle it: with the iPhone app open on a chat and the screen on, ask
the agent to run `bbx chat ui`. If it lists the native controls, the report was
one of the first three states. The remaining work is then the message, which
could say that the phone may be locked or on another screen. If it returns
`no-client`, the event does not reach the page on iOS, and that is a bug.
