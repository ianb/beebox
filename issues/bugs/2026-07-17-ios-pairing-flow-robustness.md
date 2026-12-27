---
title: "iOS pairs with a box from an opened link without asking \"Add this box?\" first"
workstream: unknown
needs: [manual-testing]
area: beebox
filed-by: agent
discovered-in: 2026-07-17 iOS companion review — beebox/docs/plans/ios-companion-review-2026-07-17.md
priority: backlog
---

When a person taps a `beebox://pair` link outside the app (in a message or on
a web page), the iOS app pairs at once. It sends the link's ticket to the
address in the link, stores the device token that comes back, and shows that
address inside the app. No screen says which address it is, and nothing asks
the person first. Someone else's link can therefore put their page inside an
app the person trusts.

The path: `BeeBoxApp.swift` `.onOpenURL` and the app delegate both feed
`PairingURLInbox`, and the inbox handler calls `PairedBoxStore.pair(from:)`
with no confirmation. A QR code scanned inside the app takes the same `pair`
call from `PairBoxView.pairScannedCode`; there the person has just asked to
pair.

The Mac app asks before it redeems. [The Mac app
plan](../../beebox/docs/plans/mac-app-shell.md) left the iOS step until the iOS
pairing screen next changes.

## Question for the boxholder (2026-12-26)

A pairing link is the `beebox://pair` address that adds a box to the phone.
When such a link is opened from outside the app, should the iOS app first show
the box's name and web address and ask "Add this box?"

- Yes: a person who taps a link sees one extra screen, and can refuse a link
  they do not know. Scanning the QR code inside the app stays one step.
- No: pairing from a link stays one tap. A stranger's link can still add a box
  that looks like the person's own.

Cost: one alert in the app and a device build. Lean: yes, for opened links
only.

## Resolved

- Two redeems for one link: both URL callbacks feed one inbox, and a ticket is
  redeemed once (2026-10-17).
- Silent failures: the app shows "Pairing Failed" with the reason (2026-10-17).
- Plain `http` to a public address: refused before redeem
  (`apple-shared/Sources/BeeBoxShared/PairingTransport.swift`). The Mac app did this
  from 2026-10-17. The iOS app did not, although this file said so; it does since
  2026-12-26.
- The ticket lost to an idle stop, on a hosted box: checked 2026-12-26. A
  ticket lives 10 minutes in the server's memory. A hosted box now sleeps only
  after 30 minutes without a request (`beebox/deploy/systemd/beebox-box@.service`,
  `--idle-exit 1800000`), and making the ticket is a request. The dev router
  still stops an idle box after 5 minutes, and a server restart still drops a
  ticket. In both cases a new QR code works.

## Manual testing

The agent took the lean above: an opened link asks "Add this box?" with its name and
address before anything is sent. A code scanned in the app is still one step.

1. With the app closed, tap a pairing link in Messages. One question appears. Cancel adds nothing.
2. Make a new link and tap it with the app open. Add pairs the box.
