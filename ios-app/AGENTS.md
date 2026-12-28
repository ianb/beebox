# iOS development

This directory is the native iOS companion app. Read this file before changing
Swift code or `BeeBox.xcodeproj`; read `README.md` for the current product
surface and simulator-pairing shortcut.

## Architecture boundary

- The app is a native SwiftUI shell around the existing web chat. `RootView`
  embeds `ChatWebView` and adds native pairing, composition, speech, and capture.
  It opens on the native box screen and creates `ChatWebView` only when the web
  app is first shown (`Models/RootSurface.swift`).
- The webview is still the chat client: it owns transcript/session state, target
  busy/queue state, dispatch, and server-rendered pending messages. Do not build
  parallel native models for those concerns.
- Native input crosses the bridge as the shared mobile contract documented in
  `../beebox/docs/mobile-contract.md`. When the wire shape changes, update
  Swift encoding/decoding, the TypeScript bridge parser, that reference doc, and
  the shared fixtures under
  `../beebox/test/mobile-contract/fixtures/` in the same change.
- The iOS input-plane parity work is designed in
  `../beebox/docs/plans/ios-input-plane-parity.md`. Native capture has a
  separate lifecycle in `../beebox/docs/plans/ios-native-capture-mode.md`;
  do not route ordinary composer attachments through capture staging.
- There are no third-party iOS dependencies. The deployment target is iOS 18
  (raised from 17 on 2026-11-11 so the web app can rely on Safari 18; see
  `beebox/frontend.md`, "Browser support"); newer APIs require availability
  checks and an older-system fallback.

## Toolchain check

Full Xcode is required, not only Command Line Tools. Confirm the selected copy
and inspect the project before diagnosing source code:

```sh
xcode-select -p
xcodebuild -version
xcodebuild -list -project ios-app/BeeBox.xcodeproj
xcrun simctl list devices available
```

If `xcode-select -p` does not point inside `/Applications/Xcode.app`, select the
installed Xcode with `sudo xcode-select --switch /Applications/Xcode.app` and
accept the license/startup components in Xcode. Simulator names and OS versions
drift; discover them with `simctl` instead of copying an old destination.

Open the project for interactive work:

```sh
open ios-app/BeeBox.xcodeproj
```

## Build and test

From the monorepo root, a signing-free simulator compile is:

```sh
xcodebuild \
  -quiet \
  -project ios-app/BeeBox.xcodeproj \
  -scheme BeeBox \
  -configuration Debug \
  -destination 'generic/platform=iOS Simulator' \
  CODE_SIGNING_ALLOWED=NO \
  build
```

`bin/apple-test --ios` runs the shared package's `swift test`
(`../apple-shared/`, pairing link and redeem; no simulator) and then this
suite on a simulator it picks; the finish preflight runs it for changes here.
By hand, run XCTest against an installed simulator selected from `simctl`:

```sh
xcodebuild \
  -quiet \
  -project ios-app/BeeBox.xcodeproj \
  -scheme BeeBox \
  -configuration Debug \
  -destination 'platform=iOS Simulator,id=<SIMULATOR-UDID>' \
  test
```

The `BeeBoxTests` target includes speech/mobile-contract and native capture
tests. Some mobile-contract tests read the monorepo fixture directory through
the test source's `#filePath`; run them from this checkout and keep the relative
`ios-app/` + `beebox/` layout intact.

Bridge and server changes also need the corresponding beebox checks. At a
minimum, run the directly affected test(s), then the normal checks required
by the beebox pre-commit hook. The broad test command is:

```sh
pnpm --dir beebox test
```

## Xcode project file

`BeeBox.xcodeproj/project.pbxproj` is manually enumerated. It does not use
folder-synchronized groups and there is no project generator. Adding a `.swift`
file on disk is insufficient: it must also have all of these entries in the
project file:

1. `PBXFileReference`
2. `PBXBuildFile`
3. Membership in the correct `PBXGroup`
4. Membership in the app or test target's `PBXSourcesBuildPhase`

The app and the share extension link the local Swift package `../apple-shared`
(`BeeBoxShared`): an `XCLocalSwiftPackageReference` in the project's
`packageReferences`, and per target an `XCSwiftPackageProductDependency` in
`packageProductDependencies` plus a `PBXBuildFile` in its Frameworks phase.
Code both iOS and the Mac app use goes there; see `../apple-shared/` and
`bin/apple-test`.

Prefer adding files through Xcode when practical. If editing `project.pbxproj`
directly, use unique 24-character IDs consistent with the file, keep app/test
target membership separate, and immediately run `xcodebuild -list` followed by
a simulator build or test. Do not rewrite or reformat the whole project file.

Assets are similarly explicit through `Assets.xcassets`. User-specific Xcode
state, workspaces' `xcuserdata`, `DerivedData`, and `ios-app/build/` are ignored;
do not commit them. The shared scheme under
`BeeBox.xcodeproj/xcshareddata/xcschemes/` is tracked.

## Running against a local box

The shared monorepo router serves main at:

```text
http://127.0.0.1:3210/main/test1
```

For a worktree, replace `main` with the worktree name. The router is shared
across sessions; do not restart or stop it from an agent worktree. Ask the
boxholder when it is not running.

After the app has been built and installed on a simulator, bypass camera/QR
pairing with:

```sh
ios-app/scripts/pair-simulator-box
```

Arguments are `device base-url label session-id`; `device` defaults to
`booted`. The script writes the DEBUG paired-box store inside the simulator app
container, so installation must happen first. Re-run it after deleting the app,
because uninstalling removes that container.

That shortcut writes box metadata, not an authentication credential. For an
authenticated worktree test box, the existing `BBX_BROWSE_API_KEY` can act as
the owner when the box has `agentBrowsing: "owner"` (the test1 clone does).
Use it as the `bbx_browse_key` cookie to create a ticket with
`POST /<worktree>/test1/api/trpc/pairing.createTicket`, then pair through the
normal `beebox://pair?...&pairingToken=...` link (the app asks "Add this box?"
first, which needs a tap). DEBUG builds also accept a
`beebox://pair?...&authToken=...` link containing the redeemed device credential,
with no `pairingToken` or `token` parameter, to skip ticket redemption. This uses existing
test-box authority and does not require the boxholder's password. After
re-pairing the same box, relaunch the simulator app if the webview still shows
its earlier login page. Use a normal simulator build for runtime pairing; the
signing-free command above is a compilation check, not proof of Keychain access.

The simulator can reach the Mac through `127.0.0.1`. A physical iPhone cannot
use that simulator URL: pair it to a reachable hosted or LAN box using the QR
flow. Real-device signing uses Xcode's automatic signing; choose the connected
device and development team in Xcode rather than committing machine-local
signing changes.

## Bridge discipline

- `BeeBox/Views/ChatWebView.swift` is the native transport and navigation
  boundary. Keep allowed-origin checks, delivery deduplication, receipt
  timeouts, and navigation reload behavior explicit.
- `beebox/src/frontend/src/components/chat/everywhere/InteractiveChat/native-emission.ts` and the
  hooks beside it are the web side. Native must submit an `Emission` to the
  visible web session; it must not call chat-send APIs behind the webview.
  The one exception is a quick chat submission from the box screen, where no
  web session is mounted: `QuickChatAPI` calls `quickChat.submit` and the
  server routes and delivers it (contract §5.11).
- Web-to-native traffic uses named `WKScriptMessageHandler` channels. Validate
  every message body before mutating state. Native-to-web queues are
  authoritative; DOM events are wake signals.
- Add or update shared JSON golden fixtures for every wire-shape or compatibility
  change. TypeScript and XCTest must consume the same fixture, including
  malformed and legacy cases.
- Preserve stable message IDs across retries. Receipts can arrive late, twice,
  or out of order; match by emission ID and never overwrite a newer draft.

## Native testing boundary

Simulator coverage is appropriate for reducers, persistence, bridge delivery,
layout fixtures, and most picker-independent UI. A change is not fully verified
when it depends on camera hardware, iCloud Photos, microphone/speech models,
audio interruptions, background execution, QR pairing, signing, or physical
keyboard/safe-area behavior until it passes on a real phone. `simctl` has no
tap; for gestures the fixtures below cannot cover, post `CGEvent` mouse events
from a small Swift helper.

For deterministic composer layout checks, launch a DEBUG build with
`--composer-fixture=<state>`. Supported states are `empty`, `typing`,
`multiline`, `many-attachments`, `uploading`, `failed-upload`,
`selection-detail`, `recording`, `starting-dictation`, `hq-preparation`, `two-pending`,
`sending`, `interrupted`, `rejected-send`, `stuck-pending`,
`expired-attachment`, `keyboard-shown`, `paused-for-speech`, `quick-chat` (the composer with the
quick chat submit target and a new-thought draft, as the box screen hosts it),
and `control-registry` (which reads back the native control registry the web's
`scan-controls` command answers from — see `../beebox/docs/mobile-contract.md`
§4.8 — and offers every action per control so the refusals are as visible as the
successes). Add `--composer-point=<control-id>:<action>` beside it to perform one
pointer action as soon as the anchors have registered, so a plain screenshot
captures the ring or the refusal without anything having to drive a tap; the ring
lasts ~2s, so take the screenshot within it. The fixture uses
the production composer with isolated stores and no web/server dependency.
After installing the build, `ios-app/scripts/capture-composer-fixtures` captures
the complete state set for a simulator and restores its status-bar override.
Use `simctl ui <device> appearance` and `content_size` to repeat representative
states in dark mode and accessibility sizes. The `keyboard-shown` reference
requires the simulator's hardware-keyboard connection to be disabled.

The box screen has its own fixture: `--box-screen-fixture=<state>`, where state
is `empty`, `multi-box`, `needs-choice`, `not-delivered`, `waiting-to-send`,
`sent`, `refresh-failed`, `box-closed`, `checking`, or `asleep`. It uses
isolated stores and a fake server.

For user-facing composer or capture work, record which of these were actually
tested. Do not describe a simulator-only pass as device verification.

## Runtime diagnostics

Diagnostic coverage is part of an iOS feature, not follow-up cleanup. When a
change adds a native workflow, bridge interaction, media path, or background
operation, identify the failure boundaries and state transitions needed to
diagnose it after the phone is disconnected from Xcode. Add metadata-only
`BoxLog` entries in the same change, or state explicitly in the plan/review why
the feature introduces no new runtime state or failure boundary.

- Use `BoxLog.error`/`warn` for failures and selected `info` transitions for
  context. When the call site knows the box, use the targeted overload so a box
  switch cannot misattribute the entry.
- Log stable names plus bounded metadata: state/role names, operation names,
  counts, status codes, and labeled platform error values. A bare numeric enum
  value is not diagnostic; include its symbolic label. Never log transcripts,
  composer/message text, credentials, device tokens, request bodies, media
  content, or full box URLs.
- Repeated callbacks must log transitions rather than retries. An offline reload
  loop must not fill the queue with identical lines.
- Add focused coverage for new formatting, queue, or deduplication behavior.

Native entries are uploaded through `Services/BoxLog.swift` and
`Services/LogForwarder.swift` to the paired box's rolling
`.beebox/client-debug.log`, alongside browser diagnostics. Start runtime
debugging there; `[ios]` identifies native entries and `[ios@<timestamp>]`
preserves the device event time after a delayed/offline flush. See
`../beebox/docs/client-debug-log.md` for locations and interpretation and
`../beebox/docs/mobile-contract.md` §5.7 for the wire/durability contract.
