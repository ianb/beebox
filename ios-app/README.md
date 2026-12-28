# Bee Box iOS App

Native iOS companion app for Bee Box. This project is intentionally thin
at first: the conversation view stays in the box's web chat via `WKWebView`,
loaded with `?nativeComposer=1`, while native code owns pairing, native input
controls, and the paired-box shell.

Agent and contributor build/test guidance lives in [`AGENTS.md`](AGENTS.md).

## Current Setup

- SwiftUI app target: `BeeBox`
- Minimum iOS: 18.0
- No external dependencies
- Pairing: scan/open a `beebox://pair?...&pairingToken=...` URL from a
  box Settings QR code. The app redeems that token for a per-device mobile
  auth token. A link opened from outside the app asks "Add this box?" before
  anything is sent; scanning the QR code inside the app does not ask.
- Manual/dev pairing is still available from the app and URL scheme. In release
  builds, raw `authToken=` URL imports are ignored; use a pairing token instead.
- **Quick chat** above the native composer opens a separate web sheet for routed
  messages. Its web composer sends without changing the original chat or native
  draft; Done returns to that chat. Cold-start behavior is unchanged.
- Native text, photo, and speech input is delivered into the embedded web chat
  via a small same-origin `WKWebView` bridge. Keep that bridge in sync with the
  frontend native-emission handler.
- Speech input uses Apple's on-device `SpeechAnalyzer` and `SpeechTranscriber`
  on iOS 26. `DictationTranscriber` covers unsupported iOS 26 hardware/locales,
  and `SFSpeechRecognizer` remains the iOS 18–25 fallback. The first use of a
  locale may download its system-managed model. A recorded WAV is kept in
  parallel for the HQ pass at send time. On iOS 26 with `SpeechTranscriber`
  available, that pass runs on the phone and the box is not called; otherwise,
  and always when the box's HQ service labels speakers, the box transcribes it
  (`../beebox/docs/mobile-contract.md` §4.4a).
- A floating chevron on the webview's leading edge appears whenever the page
  has history to go back to, and disappears on the chat itself. The shell has
  no browser chrome, so before it the only way out of a card or the browse view
  was the invisible edge-swipe. The web app bar carries its own contextual
  "back to chat" chip; the native control is the floor under it, for a page
  that offers nothing.
- Native speech uses the web chat's earcon files, volumes, and timing for
  recording start/stop/failure, send/wait feedback, and idle listening.

Once Xcode is installed, open:

```sh
open ios-app/BeeBox.xcodeproj
```

## Simulator Pairing Shortcut

After building and installing the app on a simulator, pair the local test box
without typing in iOS by writing the dev store directly:

```sh
ios-app/scripts/pair-simulator-box
```

Optional arguments are `device base-url label session-id`.

The app also supports a URL-scheme import, but iOS shows a first-time
confirmation dialog when it is opened from outside the app:

```sh
xcrun simctl openurl booted 'beebox://pair?label=Local%20test%20box&baseURL=http%3A%2F%2F127.0.0.1%3A3210%2Fmain%2Ftest1'
```

In DEBUG builds, the empty state also shows a "Use Local Test Box" button.

## Composer Layout Fixtures

A DEBUG build can render the production native composer without a live box:

```sh
xcrun simctl launch --terminate-running-process booted app.beebox.ios \
  --composer-fixture=many-attachments
```

Capture every deterministic composer state after installing the app with:

```sh
ios-app/scripts/capture-composer-fixtures booted /tmp/composer-fixtures
```

The full state list and simulator/device verification boundary are documented
in [`AGENTS.md`](AGENTS.md#native-testing-boundary).

## Runtime Diagnostics

Native failures and selected state transitions are regularly uploaded to the
paired box's `.beebox/client-debug.log`, alongside browser diagnostics.
Entries tagged `[ios]` came from the native app; `[ios@<timestamp>]` records the
device event time when an offline queue arrived later. See
[`client-debug-log.md`](../beebox/docs/client-debug-log.md) for log
locations and interpretation. Contributor requirements for instrumenting new
iOS features live in [`AGENTS.md`](AGENTS.md#runtime-diagnostics).
