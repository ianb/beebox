# Cross-Platform Mobile Contract

**What this document is.** The living wire/behavioral contract between a beebox (its
frontend and server) and every native mobile client that embeds it — today the iOS companion
app, tomorrow a planned Android app. It is not a point-in-time report: it is the specification
that all three sides implement and must be kept true.

**The sync rule.** Any commit that changes a contract surface listed here — a URL scheme param, an
auth-token carrier, a webview query param, a bridge channel name, a JSON field, an HTTP
request/response shape, or a server-side mobile-awareness branch — **must update this document in
the same commit.** The Contract Surface Index (§7) and the mirrored-constants list (§8) are the
artifacts an agent diffs a change against; if your change touches a row there, it touches this
doc. The process that enforces this — how iOS and Android are kept in parity, who reviews a
contract change — is defined in `docs/implemented-plans/mobile-parity-sync.md`.

**Path conventions.** Box code paths are relative to `beebox/`; iOS paths are under
`ios-app/BeeBox/`. Anchors name a file plus the identifier (function/struct/const) inside it —
never line numbers, which rot. Box-relative wire values (landmark/share-destination `dir`s,
uploaded-file `path`s) are opaque tokens iOS round-trips unmodified; under the one-root box
layout (shapeVersion 3, `docs/implemented-plans/one-root-box-layout.md`) they land in underscore areas
(`_content/…`, `_tmp/…`) — the wire shape is unchanged, only the values moved. A paired box's `baseURL` already includes the hub slug
(e.g. `http://127.0.0.1:3210/main/test1` in dev, `https://host/<slug>` in prod), so every native
HTTP path below is `<baseURL>/api/...`.

**Drift legend.** For each surface, drift is either **LOUD** (a mismatch produces a visible
error / 4xx / 5xx / status message) or **SILENT** (the mismatch is swallowed — message lost,
composer not suppressed, wrong attribution — with no error surfaced).

---

## 1. Pairing

### 1.1 `beebox://pair` deep link

- **Direction:** external (QR scan / deep link / `simctl openurl`) → native.
- **Wire shape:** `beebox://pair?baseURL=<url>&label=<name>&pairingToken=<token>` (all
  form-encoded: the box builds it with `URLSearchParams`, which writes a space as `+`, so a
  native parser decodes `+` as a space; fixture `pairing-url/label-form-encoded.json`). Query params:
  | param | aliases | required | notes |
  |---|---|---|---|
  | `baseURL` | `url` | yes | box base URL incl. slug; must have scheme+host or URL is rejected |
  | `label` | — | no (default `"Bee Box"`) | display name |
  | `pairingToken` | `token` | no | short-lived ticket, redeemed for a device token |
  | `session` | — | no | initial chat session id |
  | `authToken` | — | **DEBUG builds only** | raw device token imported directly, no redeem |

  The box generator emits **only** `baseURL`/`label`/`pairingToken` — never `session` or `authToken`.
- **Anchors:**
  | side | anchor |
  |---|---|
  | iOS scheme registration | `ios-app/BeeBox/Info.plist` — `CFBundleURLSchemes = ["beebox"]`, name `app.beebox.ios.pairing` |
  | native parser | `apple-shared/Sources/BeeBoxShared/PairingLink.swift` — `PairingLink.parse(_:allowDirectAuthToken:)` (requires `scheme == "beebox"` AND `host == "pair"`); tested against `test/mobile-contract/fixtures/pairing-url/` by `apple-shared/Tests/BeeBoxSharedTests/PairingLinkTests.swift` |
  | iOS entry | `ios-app/BeeBox/Storage/PairedBoxStore.swift` — `PairedBoxStore.pair(from:)` → `PairingOutcome` (`ios-app/BeeBox/Models/PairingOutcome.swift`) |
  | box link generator | `src/frontend/src/components/settings/CompanionPairingSection.tsx` — `pairingDeepLink(token)`, `boxBaseUrl()`, `qrSvg()` |
  | box render site | `src/frontend/src/pages/SettingsPage.tsx` — `<CompanionPairingSection />` |
- **Drift:** CLEAR. A bad `beebox://pair` link returns `.notAPairingLink`, and a failed redeem
  returns `.failed(…)`; the QR scanner and the deep-link path both show the message.
- **Duplicate dispatch:** both `BeeBoxApp.onOpenURL` and `BeeBoxAppDelegate.application(open:)`
  feed `PairingURLInbox`, whose handler is the only caller of `pair(from:)`. `PairedBoxStore`
  remembers pairing tickets in flight and tickets it redeemed, so a second delivery of one link
  returns `.duplicate` without a second POST.

### 1.2 Pairing-ticket mint (any box access)

- **Direction:** box web UI (Settings) → box server. **Not called by native code.**
- **Wire shape:** output `PairingTicket { token: string; expiresAt: string /* ISO */ }`. Token is
  `crypto.randomBytes(32).toString("base64url")` (256-bit), stored only as a SHA-256 hash in an
  in-process `Map` keyed by `tokenHash`. TTL `DEFAULT_PAIRING_TTL_MS = 10 min`, single-use.
- **Anchors:**
  | side | anchor |
  |---|---|
  | box endpoint | `src/webapp/trpc/routers/pairing.ts` — `pairing.createTicket` (`authedProcedure`) |
  | box impl | `src/core/mobile/pairing.ts` — `createMobilePairingTicket(boxRoot, { createdBy })`, `pendingPairings`, `DEFAULT_PAIRING_TTL_MS`, `pruneExpiredPairings` |
- **Who may mint:** anyone with access to the box, not the owner alone — you pair your OWN
  device (changed 2026-09-12; it was `ownerProcedure`). The ticket records `createdBy`, and the
  device then acts as that person, so a non-owner's phone gets exactly that person's access.
  `pairing.devices` and `pairing.revokeDevice` follow the same rule (§1.4): if you can pair a
  phone you can see it and unpair it.
- **Drift:** LOUD (tRPC error surfaces in Settings).

### 1.3 `POST /api/pairing/redeem`

- **Direction:** native → box (unauthenticated; the ticket IS the credential).
- **Request (native `PairingRedeemRequest`):**
  ```json
  { "pairingToken": "<string>", "deviceLabel": "<UIDevice.current.name>" }
  ```
  Headers: `Content-Type: application/json`, `User-Agent: BeeBox-iOS/0.1`.
- **Server body schema (`RedeemBody`):** `{ pairingToken: string.min(1), deviceLabel?: string.min(1) }`;
  `deviceLabel` defaults to `"iOS companion"` when absent.
- **Response 200:**
  ```json
  { "boxSlug": "<slug>", "label": "Bee Box", "deviceId": "<uuid>",
    "deviceLabel": "<label>", "token": "<deviceToken>" }
  ```
  iOS reads **only** `token`. The device token is `crypto.randomBytes(32).toString("base64url")`,
  returned once in cleartext, then only its SHA-256 hash is persisted.
- **Errors:** 400 `{ error }` (bad body); 401 `{ error: "Pairing code is invalid or expired." }`
  (bad/expired/used/wrong-box). The native redeemer maps a non-2xx to
  `PairingError.rejected(status:message:)`, with `message` from the `error` field when present.
- **Anchors:**
  | side | anchor |
  |---|---|
  | native caller | `apple-shared/Sources/BeeBoxShared/PairingRedeemer.swift` — `PairingRedeemer.redeem(baseURL:pairingToken:deviceLabel:)`, types `RedeemRequest`/`RedeemResponse`; tested against `test/mobile-contract/fixtures/redeem/` by `apple-shared/Tests/BeeBoxSharedTests/PairingRedeemerTests.swift` |
  | box endpoint | `src/webapp/routes/pairing.ts` — `POST /api/pairing/redeem`, `RedeemBody` |
  | box device store | `src/core/mobile/pairing.ts` — `MobileDevice { id,label,tokenHash,createdAt,createdBy,lastUsedAt?,revokedAt?,apns? }` (`createdBy` is the pairer, and null only for devices paired before it was recorded — see §1.4), `writeDeviceStore` (`<boxRoot>/.beebox/mobile-devices.secret.json`, mode `0o600`) |
  | hub wall allowance | `src/hub/server/core.ts` — `isMobilePairingRedeem` |
  | box-scope allowance | `src/webapp/server-box-scope.ts` — `isPairingRedeemUrl` |
- **Drift:** LOUD server-side (401/400); SILENT on iOS (maps to `false`, no toast).
- **Benign field drift:** iOS ignores `boxSlug`, `label`, `deviceId`, `deviceLabel`. A platform may
  begin honoring these without a server change.

### 1.4 Device listing / revocation (box UI only, not native)

- `pairing.devices` (query) → `listMobileDevices`; `pairing.revokeDevice` (mutation) →
  `revokeMobileDevice`. Both `authedProcedure`, scoped by `mayManageMobileDevice` (changed
  2026-09-12; both were `ownerProcedure`, which left a member unable to unpair their own lost
  phone). UI in `CompanionPairingSection.tsx`. No native participation.
- **Scope:** the owner reaches every device on the box; anyone else reaches the devices they
  paired (`createdBy === ctx.user.email`). A device with `createdBy: null` — paired before the
  pairer was recorded — belongs to nobody and stays owner-only; the rule requires a real address
  on both sides, so a machine credential that cleared the auth wall as nobody reaches nothing.
  `devices` returns `{ scope: "box" | "own", devices }` so the UI names the list it got rather
  than implying a short one is the whole box. `revokeDevice` answers NOT_FOUND, not FORBIDDEN,
  for somebody else's device: a distinct refusal would confirm the id exists on this box.
- **Projection:** `listMobileDevices` strips `tokenHash` and the APNs token. A device's push
  registration (§5.9) appears as `push: { environment, registeredAt } | null`; the raw APNs token
  never leaves the server process. `notificationsOff` is the person's per-box switch, set from
  Settings in the app by `pairing.setThisDeviceNotificationsOff`. It survives re-registration, and
  the box skips the phone while it is on. The native app does not read it.

---

## 2. Auth — device-token carriage

The redeem step (§1.3) yields a durable device token. It is **header-only on the wire**: it must
never appear in a URL. Because a device token has no expiry (`MobileDevice` tracks only
`revokedAt`), any copy that lands in an access log, a `Referer`, or WebKit history is replayable
until a human manually revokes the device — so a URL carrier turns a routine leak into an
unbounded one.

Ordinary requests therefore carry the durable token in an `Authorization` header, and everything
the browser sends on its own — navigations it initiates itself, and the tRPC WebSocket upgrade,
which the browser `WebSocket` API cannot attach headers to — rides a **short-lived `bbx_mobile`
cookie** minted from that token.

### 2.1 Carriers

| carrier | wire shape | who sets it | who reads it |
|---|---|---|---|
| localStorage | key `beebox.mobileAuthToken` = `<token>` | native startup `WKUserScript` (`ChatWebView.swift`) writes it, gated on `origin === allowedOrigin`, `forMainFrameOnly:true` | web `mobile-auth.ts` — `getMobileAuthToken()`, `mobileAuthHeaders()`, `withMobileAuth()` |
| `Authorization: Bearer <token>` header | HTTP header | native `ChatAPI.applyAuth`; web `mobileAuthHeaders()` (applied to `/chat/send`, `/chat/transcribe-audio`) | box `verifyMobileBearer` |
| `bbx_mobile` cookie | `Set-Cookie: bbx_mobile=<signed>; HttpOnly; Secure; SameSite=Lax; Path=/<slug>; Max-Age=3600` | box `webapp/mobile-cookie.ts` — issued on any mobile-authenticated response, and by `POST /api/pairing/session` | box `core/mobile/mobile-session.ts` · `verifyMobileSession` |

- **Mirrored key:** `beebox.mobileAuthToken` is defined native-side inline in the
  `ChatWebView.swift` startup script and box-side as `MOBILE_AUTH_TOKEN_STORAGE_KEY` in
  `src/frontend/src/lib/mobile-auth.ts` (comment-linked).
- **The initial webview navigation** (`ChatWebView.request()`) sets `Authorization` on the
  `URLRequest` and loads a plain URL. The response's `Set-Cookie` seeds WebKit's own cookie
  store, which is what carries every later request. The cookie is deliberately NOT written via
  `WKHTTPCookieStore.setCookie` before loading — that API's completion handler is
  documented-unreliable and can hang (WebKit bug 185483).
- **Cookie lifetime and revocation.** The cookie lives one hour and is re-issued on any
  authenticated response past its halfway point; renewal re-reads the device store
  (`isMobileDeviceActive`), so once a revoke is committed and visible the next renewal declines
  to re-issue and actively clears the existing cookie. That revocation-check read is **lock-free
  and outside `withDeviceStoreLock`** (to keep the renewal path filesystem-cheap): a renewal that
  reads the pre-revoke store *concurrently* with an in-flight revoke can still mint one more
  full-TTL cookie, so the precise guarantee is **no cookie is issued more than one TTL (one hour)
  after a revoke commits** — not that renewal stops on the same instant the revoke lands. A signed
  cookie also cannot be invalidated before its own `exp`. Both effects collapse to the same bound:
  **revocation takes effect within at most one hour** on an active session. That bound is the
  deliberate trade for a verification path that costs no per-request lock. An *unreadable* store
  (as opposed to genuinely empty) fails closed — the renewal check treats the device as inactive.
- **Recovery.** A WebKit-initiated reload re-issues the bare URL with no `Authorization` header,
  so a lapsed cookie 401s. The web layer then calls `POST /api/pairing/session` with the token
  from localStorage and retries once (`lib/trpc/index.ts` · `trpcFetch`). This is why the
  localStorage carrier still exists.

### 2.2 Verification (box)

| anchor | role |
|---|---|
| `src/core/mobile/pairing.ts` — `verifyMobileBearer(boxRoot, authHeader)` | parses `Bearer ` prefix, delegates |
| `src/core/mobile/pairing.ts` — `verifyMobileToken(boxRoot, token)` | SHA-256 + timing-safe compare vs non-revoked devices; writes `lastUsedAt` back |
| `src/core/mobile/pairing.ts` — `isMobileDeviceActive(boxRoot, deviceId)` | read-only revocation check, used when renewing a cookie |
| `src/core/mobile/session.ts` — `verifyMobileSession(boxRoot, cookie)` | per-box HMAC + `exp` check; no filesystem access |
| `src/core/mobile/request-auth.ts` — `resolveMobileRequestAuth(boxRoot, headers)` | **the one resolver every mobile gate uses** — cookie first, then bearer |
| `src/webapp/server-box-scope.ts` — `addBoxAuthHook` | box auth preHandler: accepts agent bearer or `resolveMobileRequestAuth`; renews the cookie |
| `src/webapp/server-box-scope.ts` — `createContext` | tRPC context: `mobileOk` → `authed:true` |
| `src/webapp/server-root/root-routes.ts` — `listMobileAuthorizedBoxes` / `isMobileAuthorizedForBox` | real verify for `/api/boxes` box list |

### 2.3 Identity: a device acts as whoever paired it

A mobile request resolves to the person recorded in the device's `createdBy`
(`server-box-scope.ts` — `createContext` reads `resolveMobileRequestAuth`, not just its
truthiness). So `user` is that person and `isOwner` is true only when that person is the owner.
A session identity on the same request still wins; the device credential fills in when there is
no session.

The device is valid only while that person can still open the box (`canAccessBox`, checked in
`resolveMobileRequestAuth` on every request, for the bearer and the cookie alike). When the owner
removes a member from `allowedEmails`, that member's phones get the same 401 an unknown device
gets, at once and with no revoke step; the device record stays, so adding the member back
restores the phone. A device with `createdBy: null` is not affected. A refused cookie does not refuse the
request: a valid device token on the same request still authenticates it. Changed 2026-10-22.

Changed 2026-09-12. Previously a pure mobile request set `authed: true` but left `user: null` and
`isOwner: false`, so native chat sends attributed to nobody and a paired phone could never be its
owner — nor correctly fail to be, when a non-owner paired it.

### 2.4 Failure semantics

- Box API/WS unauth → 401 `{ error: "Not authenticated" }`.
- HTML nav unauth: standalone → redirect `/auth/login`; behind hub → 401 with a spoof-explanation
  detail (`server-box-scope.ts`).
- LOUD to the client, but native surfaces most as generic errors.

---

## 3. Webview embedding

### 3.1 The URL the app loads

- **Wire shape:** `<baseURL>/chat?nativeComposer=1[&session=<id>]`.
- **Contract param:** `nativeComposer=1`. Mirrored: native
  `PairedBox.chatURL` builds `nativeComposer=1` (with an in-code "keep in sync" comment); web
  `ChatPage` reads it and the router schema declares it.
- **Anchors:**
  | side | anchor |
  |---|---|
  | native URL build | `ios-app/BeeBox/Models/PairedBox.swift` — `PairedBox.chatURL`; `ios-app/BeeBox/Views/ChatWebView.swift` — `authenticatedRequest(for:page:)` (sets `Authorization`; the URL carries no credential, §2); `PairedBox.url(forBoxPath:)` for notification-tap paths |
  | web parse | `src/frontend/src/pages/ChatPage.tsx` (reads `nativeComposer`); `src/frontend/src/main/router.tsx` (route schema `nativeComposer`) |
- **Notification-tap navigation.** A tapped notification (§5.10) loads a box-relative path in the
  same chat webview: `ChatWebView.authenticatedRequest(for:page:)` with `.path(<path>)`, built by
  `PairedBox.url(forBoxPath:)`. The chat page keeps `nativeComposer=1` there too (inserted first,
  as `chatURL` does); other pages (`browse/…`, `views/…`, the dashboard) load as the box renders
  them. The request authenticates by header like the initial load and carries no credential in
  the URL.
- **Drift:** SILENT (wrong/missing param → web composer not suppressed, bridges never enabled).

### 3.2 What `nativeComposer` changes web-side

- `InteractiveChat.tsx` — `usesNativeComposer = nativeComposer === true`;
  `usesNativeShell = isEmbedded || usesNativeComposer`.
- `InteractiveChat/view.tsx` — suppresses the web composer when `embedded || nativeComposer`.
- `InteractiveChat.tsx` — enables `useNativeEmissionBridge({ enabled: usesNativeShell })` and
  `useNativeLocationBridge({ enabled: usesNativeShell, boxSlug })`.
- `InteractiveChat/voice.ts` — the web screen wake lock (`useDebouncedWakeLock`) is **not** requested;
  the device idle timer is native property under the native composer (§4.11).
- **Viewport/safe-area is owned by native, not the web contract** — `NativeComposerView`,
  `RootView` (safe-area insets), `ChatWebView` (inline media playback).

### 3.3 Script-message channels (web → native)

The following channels are web→native. On iOS they are `WKScriptMessageHandler` names registered on the
`userContentController`; the transport is platform glue (§10), the channel names and payloads are
the contract.

| channel name | payload (web → native) | native handler |
|---|---|---|
| `beeboxSession` | `window.location.href` (string) | `Coordinator.userContentController` → `onSessionChange(visibleSessionID)` |
| `beeboxEmissionReceipt` | `Receipt` object (§4.2) | → `receiveEmissionReceipt` |
| `beeboxLocationResult` | `{ id, success, message }` | → `receiveLocationResult` |
| `beeboxHqDictationState` | `{ enabled: true, diarized }` | → `receiveHqDictationState` (reads `diarized` only) |
| `beeboxComposerCommand` | V1 or V2 composer command (§4.7, §4.8) | → `receiveComposerCommand` |
| `beeboxLastAudioRequest` | V1 last-audio request (§4.9) | → `receiveLastAudioRequest` |

- Native-side registration: `ChatWebView.swift` (`userContentController.add(_, name:)`, one per
  `NativeBridgeChannel`).
- **Every channel accepts only the box's own main frame.** WebKit exposes `webkit.messageHandlers` to
  every frame, so `Coordinator.receiveBridgeMessage` refuses a message unless the frame is the main
  frame and its `frameInfo.securityOrigin` equals the box's origin. A sandboxed page (opaque origin) is
  refused even when its URL is on the box. Web code must post from the top document. Handlers stay in
  the page content world because the web app runs there; a dedicated `WKContentWorld` would hide them
  from the app. An app page with the box's real origin (including the shared-browser dashboard, if
  opened in the webview) passes this guard; the guard separates frames, and same-origin script is
  inside the box's trust boundary.
- Session reporting: the native-authored startup script wraps `history.pushState`/`replaceState` +
  `popstate` and posts `location.href` on every nav; native extracts `?session=` via
  `visibleSessionID`. Origin-checked at both post and receipt time.
- **Web posts via the platform-neutral `window.beeboxNativePost(channel, payload)`** (since
  2026-07-17, Track 0 of `docs/plans/android-companion-app.md`): each shell's document-start script
  defines the function; payloads always cross the neutral path as **strings** (`Receipt` and
  location-result objects are `JSON.stringify`-ed; the session href is passed through as-is). Web
  side: `src/frontend/src/components/chat/native-post.ts` · `postNativeMessage`, called from
  `use-native-bridge.ts` (`postNativeReceipt`, `postNativeLocationResult`). **Transitional
  fallback:** when the neutral function is absent (an installed iOS build that predates it), the web
  falls back to the legacy `window.webkit.messageHandlers.<channel>.postMessage(<object>)` form;
  remove once the neutral iOS build is the installed floor. iOS-side, the startup script in
  `Views/ChatWebView.swift` defines `beeboxNativePost` (routing to
  `webkit.messageHandlers[channel]`), and the native handlers accept **both** the legacy object form
  and the neutral JSON-string form (`ChatWebView.dictionaryPayload(from:)`).

### 3.4 Navigation policy

- `ChatWebView.swift` — `decidePolicyFor`: main-frame loads off `allowedOrigin` (and not `about:`)
  are cancelled and handed to `UIApplication.shared.open` (external browser).
  `allowsBackForwardNavigationGestures = true`.
- On provisional nav start, inflight location/screenshot/composer-command state clears and
  `pageLoaded=false`. Inflight *emission* IDs clear later, on `didCommit` — the old document can
  still deliver a real receipt while a provisional navigation is pending — and `didFinish`
  redelivers the same persisted emission IDs into the new page.

### 3.5 The box screen navigation (web → native, by URL)

- **Wire shape:** a main-frame navigation to `<baseURL>/box` (the web box screen). The web
  landmark menu's box row is a plain document navigation to that URL, not a router link and not a
  bridge command: the command envelope cannot report an unknown kind back to the web (§4.8), so a
  command would fail silently on an older build.
- **Native behavior:** `decidePolicyFor` checks the URL before the same-origin allow (§3.4),
  cancels the navigation, and shows the native box screen. The web view stays mounted and hidden
  behind it. The match compares origin and path against `baseURL` plus `/box`, because the box is
  served under a path prefix (`/main/test1/box` matches, `/main/test1/browse` and
  `/main/test2/box` do not); a query or trailing slash does not change the match.
- **Fallback:** a build without the check loads the web box screen in its web view, which works
  without the native bridge.
- **Anchors:** native `ios-app/BeeBox/Views/ChatWebView.swift` — `isBoxScreenURL(_:boxBaseURL:)`,
  `Coordinator.mainFramePolicy(for:)`, `onOpenBoxScreen`; test
  `ios-app/BeeBoxTests/ChatWebViewRequestTests.swift` —
  `testBoxScreenNavigationUnderAPrefixIsInterceptedAndOtherPagesLoad`. Web: the route `/<box>/box`
  and the landmark menu's box row.
- **Drift:** SILENT-degraded. A renamed route on either side loads the web box screen in the web
  view instead of the native one.

---

## 4. Bridge channels — emission, location, and composer mutation

### 4.1 Emission (native → web)

- **V2 content wire shape** (native → `window.beeboxNativeReceive(<json>)`):
  ```json
  { "version": 2, "id": "<UUID string>", "text": "<string>",
    "origin": "typed"|"voice", "diarized": <bool>,
    "images": [ { "id": <int>, "mimeType": "<string>", "dataBase64": "<base64>", "path"?: "<_tmp/...>" } ],
    "files": [ { "id": <int>, "path": "<_tmp/...>", "originalName": "<string>",
      "size": <number>, "mimetype": "<string>" } ],
    "selections": [ { "id": <int>, "ref": "<string>"?, "text": "<string>",
      "position": "<string>", "anchor": <string|null>, "spokenWords": <number|null>,
      "figure": <figure point, §4.8; absent for quoted text> } ] }
  ```
  A selection's `ref` is absent or null when the text was quoted from the chat transcript (no file
  behind it); web normalizes both to `null`.
  An image's `path` is the box path of its **original** file, uploaded through §5.4 beside the
  reduced inline copy (`dataBase64`); web lists it in the message's `<attachments>` block as
  `[image#N]: <path>` (§4.1a). Optional: absent when the original's upload failed or from a build
  that predates it. When present it must be a string, or the payload is malformed (V2 rule).
- **V3 destination binding:** updated iOS sends the same V2 content fields with
  `version: 3`, `bindingRevision`, and immutable
  `binding: {boxSlug, target, attention}`. Target is either
  `{kind:"session", sessionId, contextDir}` or
  `{kind:"start", clientConversationId, contextDir, engine, model?, seedFeatures?}`.
  Capture happens at the send gesture before HQ processing, and survives native
  pending/voice-preparation persistence. Native remains the only durable content
  queue. Older saved messages require explicit conversation selection before
  delivery, retaining their IDs for deduplication.
- **Composer binding negotiation:** web posts `beeboxComposerBinding` with
  `{version:1, kind:"selection", revision, boxSlug, selection, attention}`.
  Selection is ready (target/label), resolving (requestId/contextDir), or
  unavailable (contextDir/reason). Attention carries surface, optional in-box
  focusedRef, and visible/hidden transcript. Native acknowledges valid publication
  through `window.beeboxComposerBindingVersion = 1` and the
  `beebox:composer-binding-ready` event. Until a binding is ready iOS retains its
  draft and names the state it is actually in — no publication yet, resolving, or
  unavailable-with-reason — rather than blaming host version skew: the web side
  always publishes, and its first publication on every load is `resolving`.
  URL-derived session state is only the pre-negotiation fallback; ordinary route
  movement never retargets.
- **Workspace attention:** phone layouts display one card or the transcript.
  Showing the transcript preserves cards and browser Back returns to the card.
  Desktop panes can show two cards with ambient chat. Hidden mounted cards do not
  publish focusedRef; when no card is visible it is absent. Move/focus/restore
  actions change attention, never the selected recipient or a captured send binding.
- **Canonical interface cards:** Dashboard, Settings, and Browse use the existing
  card attention representation (`surface: "card"`) and their canonical refs
  under `_config/interface/`. Browse's represented directory comes from its
  parsed view state, not the anchor card's parent directory. The existing
  attention enum still accepts legacy `dashboard` and `browse` values. Opening
  these cards does not change the binding version, bridge channels, native
  draft/recording lifetime, or captured send destination; no native protocol
  migration is required.
- **Assignment-only publication:** the same channel accepts
  `{version:1, kind:"assigned", boxSlug, clientConversationId, sessionId, contextDir}`.
  Native saves this alias without selecting it. Its atomic per-box startup ledger
  records the first emission ID and attempted/accepted/assigned state. Later
  emissions for that start wait for the alias, including after relaunch; they
  never become independent fresh starts. Receipts are backend acceptance only.
- **Definitive refusal:** rejected receipts may add `definitive: true` for an
  explicit HTTP 4xx refusal. This resets only the designated first-start record
  to prepared, retaining its emission ID for safe retry. Network/5xx/malformed
  outcomes remain uncertain. A new send gesture after definitive refusal can
  replace the first ID; native freezes that permission before async preparation
  in the optional local `replacesFirstEmissionID` field (not a bridge field).
  Already-held follow-ups never become first sends. Web alias waits have a
  30-second awake-time ceiling; expiry keeps the uncertain first identity and
  exposes the follow-up for recovery instead of creating another conversation.
- **Mixed-version delivery:** new web accepts V2 only from visible chat. Outside
  chat it rejects with update guidance; navigating cannot change the cached receipt
  of that rejected ID. Return to chat and Restore before submitting anew.
- **Transport globals + event (native-authored startup script):**
  `window.beeboxNativeReceive(detail)` pushes onto `window.beeboxNativeQueue` and
  dispatches `CustomEvent('beebox:native-emission', { detail })`. The **queue is authoritative**;
  the event is only a wake signal (its `detail` is never read).
- **Web drain/handle:** `use-native-bridge.ts` — `useNativeEmissionBridge` drains
  `beeboxNativeQueue` on mount + each event → `handleNativeEmission` →
  `parseNativeEmissionDetail` (`native-emission.ts`, including V3 binding) → `createTypedEmission`/`createVoiceEmission`
  (native `id` preserved via `withNativeId`) → dispatched to `/chat/send`.
- **Legacy image parse:** malformed image entries are dropped individually; V2 rejects the whole
  payload when any image is malformed.
- **V2 validation:** `native-emission.ts` · `parseNativeEmissionDetail` requires every V2 field
  and rejects the whole payload when an image, file, or selection is malformed. Unknown versions
  reject with a reason naming that version. `hqText:true` and `hqFallback:true` are mutually
  exclusive; malformed or contradictory provenance rejects the whole payload, though
  `hqFallback` no longer changes what is sent (Field mapping, below). File metadata is
  retained on the `Emission` value even though current chat assembly needs only `id` and `path`.
- **Legacy compatibility (intentional boundary leniency):** a payload with no `version` keeps the
  shipped decoder policy: a missing/invalid `id`
  is replaced with a generated emission id (`withNativeId` keeps the native id only when it is a
  non-empty string); an unknown/absent `origin` coerces to `"typed"`; `diarized` is `true` only for
  a literal `true`, else `false`; malformed `images` entries are dropped **individually**; and a
  synthetic rejection (a `null` parse) occurs **only when neither text nor any valid image
  survives**. Fixtures (`docs/implemented-plans/mobile-parity-sync.md`) pin both policies separately.
- **Field mapping:** V2 is a complete projection of web
  `Emission { id, origin, text, images, files, selections, diarized, hqText?, hqService?,
  hqFallback? }`. A native frontend that runs its own HQ pass says so with `hqText:true` and
  `hqService`; every other voice emission is live text, which the assembler persists as
  `<speech stt="live">` (`docs/implemented-plans/hq-always.md`). `hqFallback:true` is still accepted and
  means the same as its absence; older builds send it. `hqService` names the engine and is
  stamped as `<speech stt-service="…">`: a box HQ service from §5.2, or
  `apple-speech-transcriber` when iOS ran the HQ pass on the device (§4.4a). Web passes the value through without a closed set. Legacy payloads produce empty `files` and `selections`.
- **Anchors:**
  | side | anchor |
  |---|---|
  | native payload | `ios-app/BeeBox/Models/NativeComposerContract.swift` — `NativeEmissionV3`, `NativeEmissionV2`, `NativeEmissionFile`, `NativeEmissionSelection`; `ios-app/BeeBox/Views/ChatWebView.swift` — `NativeChatEmission` |
  | web parse | `src/frontend/src/components/chat/everywhere/InteractiveChat/native-emission.ts` — `parseNativeEmissionDetail`, `nativeEmissionFromDetail`; `src/frontend/src/components/chat/everywhere/InteractiveChat/use-native-bridge.ts` — `useNativeEmissionBridge`, `drainNativeEmissionQueue` |
- **Drift:** LOUD for V2 (a rejected receipt carries the validation reason); legacy coercion remains
  SILENT except when no usable text or image survives.

### 4.1a Attachment tokens (shared vocabulary, no wire of its own)

An attachment is anchored *in the message text* by a token, so a photo can sit
mid-sentence rather than being appended in an arbitrary order. Both composers
mint them independently; the ids are per-emission and per-kind.

- **Current form:** `[image#1]`, `[file#2]`, `[selection#3]`.
- **Legacy form:** `[image1]`, without the `#`, used before 2026-08-25. Every
  message already in a box's transcript, every draft persisted before the
  change (browser `localStorage` and on-device alike), and every installed iOS
  build until it updates still speak it.
- **Rule: write the current form, read both.** A reader that matches only one
  form drops the other's attachment on the floor — the token stops resolving,
  and either the photo vanishes from the turn or the bare token shows up in the
  bubble as text the user never typed.
- **Within one message the token and whatever resolves it always agree**: a
  body that says `[file1]` gets an `<attachments>` line that says `[file1]`.
  The agent reads either form and is never asked to reconcile two.
- **An inline image's original file** is listed in the same block, `[image#N]:
  <path>`, when the emission image carries `path` (§4.1). Readers that expand
  or strip `[image#N]` stop at the trailing `<attachments>` block
  (`shared/composer-tokens.ts` · `attachmentsBlockStart`), so the line is never
  taken for a second anchor. No line means no file.
- **Anchors:**
  | side | anchor |
  |---|---|
  | web | `src/shared/composer-tokens.ts` (the writer + the reader roster it lists) |
  | native | `ios-app/BeeBox/Models/ComposerToken.swift`; `Models/ComposerDraft.swift` — `insertToken`, `removeToken` |
- **Drift:** SILENT. Nothing validates a token against its attachment list, on
  either side.

### 4.2 Emission receipt (web → native)

- **What a receipt means:** durable acceptance — the box has recorded the message and will run it.
  `/api/chat/send` responds when the message and its dedup claim persist, before the engine spawns;
  a run that then fails to start reports on the turn stream, never by revoking the receipt.
- **Ownership:** native owns the durable pre-POST queue and redelivery (`PendingEmissionStore`);
  web owns dispatch and settles receipts from the POST outcome; the server owns acceptance, the
  claim registry, and delivery to the engine.
- **Wire shape** (web posts the dispatch `Receipt` verbatim on the `beeboxEmissionReceipt`
  channel):
  ```
  { disposition: "sent";     emissionId: string; deduplicated: boolean }
  { disposition: "queued";   emissionId: string }
  { disposition: "rejected"; emissionId: string; reason: string; definitive?: boolean }
  ```
- **Anchors:**
  | side | anchor |
  |---|---|
  | web post | `src/frontend/src/components/chat/everywhere/InteractiveChat/use-native-bridge.ts` — `postNativeReceipt`; `src/frontend/src/input/targets/receipts.ts` — `Receipt` union, `expectReceipt` |
  | native decode | `ios-app/BeeBox/Views/ChatWebView.swift` — `receiveEmissionReceipt`, `NativeEmissionReceipt.Disposition { sent, queued, rejected }` |
- **Ack/dedup semantics:** native `deliver` only sends emissions not already in
  the inflight map (`inflightEmissionGenerations` — id → per-attempt generation), marks them
  inflight, and on an `evaluateJavaScript` error reports a synthetic `rejected` — but only when the
  erroring attempt's generation is still current, so a stale completion from an abandoned attempt
  cannot reject a fresh one. Receipts stay ID-only by design: the dedup registry answers any
  attempt truthfully, so whichever attempt provoked a receipt, it settles the emission. Delivery is gated on
  `pageLoaded` (items typed during nav are held, re-delivered on `didFinish`). On any receipt
  `RootView` clears the emission from `pendingNativeEmissions`;
  `NativeComposerView` restores text+images on `rejected`. Neither web nor native manufactures a
  rejection from elapsed time. Transport, bridge-evaluation, malformed-response, and backend
  failures still reject explicitly. Navigation clears native inflight state (`didCommit`, §3.4)
  and redelivers the same persisted emission ID; server dedup retains the claimed ID for seven
  days, which makes navigation, crash-recovery, and backoff retries safe.
- **In-session redelivery (native):** a `pending` emission whose receipt has not arrived
  redelivers on a wall-clock backoff (10s/30s/60s after attempts 1-3, then every 120s, no cap):
  `RootView` publishes a `NativeEmissionRedeliveryRequest`, the coordinator abandons the inflight
  attempt (drops its inflight generation) and delivers again. A late receipt from an
  abandoned attempt is dropped by the inflight guard; the new attempt's receipt settles. Past 30s
  pending, the composer row offers Restore/Discard — the state stays `pending`; no verdict is
  manufactured. Re-evaluation runs only while the scene is active (5s ticker + foregrounding).
- **Drift:** a missing outcome remains visibly pending (with a user exit after 30s); retries
  always carry the same emission ID.
- **Benign field drift:** native ignores `deduplicated` on `sent` receipts.

### 4.3 Location preference toggle (native → web) + state/result (web → native)

- **Request wire shape:** `window.beeboxNativeShareLocation("<requestId UUID>", "toggle")` pushes
  `{ id, action: "toggle" }` onto `window.beeboxNativeLocationQueue` and dispatches
  `CustomEvent('beebox:native-share-location', { detail })`.
- **Result wire shape** (web → native on `beeboxLocationResult`):
  `{ id: string, success: boolean, enabled: boolean, message: string }`.
- **State wire shape** (web → native on `beeboxLocationState`): `{ enabled: boolean }`.
  The web posts this when the native bridge mounts so the native menu reflects the persisted
  per-box preference without initiating a location capture.
- **Consent semantics:** toggle-on captures and stores a fix before returning `enabled:true`;
  toggle-off persists disabled without reading location. The web-owned localStorage preference
  remains the single source of truth for both composers.
- **Anchors:**
  | side | anchor |
  |---|---|
| native request + state/result decode | `ios-app/BeeBox/Views/ChatWebView.swift` — `beeboxNativeShareLocation` script, `receiveLocationState`, `receiveLocationResult` (15s timeout) |
  | web handle | `src/frontend/src/components/chat/everywhere/InteractiveChat/use-native-bridge.ts` — `useNativeLocationBridge`, `handleNativeLocationRequest` (→ `captureAndStore(boxSlug, Date.now())`), `postNativeLocationResult`, `drainNativeLocationQueue` |
- **Drift:** request → SILENT→LOUD (15s native timeout); result → LOUD (status message shown).

### 4.4 Narration state (web → native)

- **Wire shape:** `{ enabled: boolean }` on `beeboxNarrationState`.
- **Semantics:** the web chat posts the current session's narration flag whenever it changes.
  Native decodes it but no longer acts on it: narration once chose the HQ pass for native voice
  sends, and every conversation voice send now gets that pass (§4.4a).
- **Anchors:** web `use-native-bridge.ts` — `useNativeNarrationBridge`; native
  `Views/ChatWebView.swift` — `receiveNarrationState`.
- **Drift:** none observable — native ignores the value.
- **Keyword detection is per-side, not bridged.** Each surface detects spoken keywords over its own
  transcript (`Services/SpeechKeywords.swift` natively; `lib/audio/speech-keywords.ts` +
  `input/voice-intent.ts` on web) and only the resulting tagged text crosses the bridge as ordinary
  emission content. The implementations deliberately diverge where their pipelines differ: native
  holds a detected keyword's tag substitution until the composer's send lock accepts it (a refusal
  restores the pre-keyword transcript) and refuses to match inside an existing markup tag; web never
  re-feeds composer text to detection, so it needs neither guard. Neither side may assume the
  other's detector fired.
- **Shared vocabulary and tags.** Both detectors accept the same phrases, check actions in the
  same order, and take the longest phrase at the earliest position. The tags are `send-message`
  (send, and `clean up and send`, which is now a plain send), `send-close-message` (sign-off; mic stays closed),
  `send-checkpoint-message` (a plain send that marks the message partial), `cancel-message`,
  `mic-off`, and `erase-message`. When the HQ text does not reproduce the send keyword the live
  pass heard (no keyword, or a different command's), both sides keep the HQ text and append the
  live tag with `heard="live"`; a blank HQ result counts as a failed pass
  (`<send-message phrase="…" heard="live" />`). The golden vectors in
  `test/mobile-contract/fixtures/speech-keywords/` pin both sides.

### 4.4a HQ dictation state (web → native)

- **Wire shape:** `{ enabled: true, diarized: boolean }` on `beeboxHqDictationState`.
  `diarized` is true when the box's HQ service labels speakers (`voxtral-diarized`,
  `mai-diarized`; `isDiarizedHqService` in `src/shared/transcription-services.ts`). Web reads it
  from `transcription.config`, posts true while that query is loading or refetching (fail
  closed, which covers the moment after the HQ service is switched), and re-posts on change.
- **Semantics:** every dictated conversation message gets the HQ pass (`docs/implemented-plans/hq-always.md`):
  the native Send button and every spoken-send keyword enter the durable HQ audio preparation
  path, whatever this channel says. Typed messages remain direct sends. The quick chat composer
  (§5.11) runs only the on-device pass below (no recording reaches the box) and sends
  `hqService` with the thought, or its live transcript when the pass does not run. Web always posts
  `enabled: true`; current native ignores `enabled` and reads only `diarized`. Builds from before
  this change read `enabled` and so keep running HQ.
- **Cost:** one HQ call per dictated minute when the box pass runs — about $0.006/min on `whisper`
  or `whisper-llm`, $0.003/min on `whisper-llm-mini` (OpenAI list prices). The on-device pass
  costs nothing.
- **On-device HQ pass (iOS 26+):** the preparation first runs Apple's `SpeechTranscriber` over the
  recording (`Services/OnDeviceHqTranscriber.swift`). When it returns text, that is the HQ result:
  the emission carries `hqText:true`, `hqService:"apple-speech-transcriber"`, `diarized:false`,
  and §5.2 is not called. It is skipped, and §5.2 runs as before, when any of these hold: the
  preparation was staged with `diarized:true` (captured at the send gesture and persisted, so a
  relaunch resumes with the value the user sent under); iOS is older than 26;
  `SpeechTranscriber` is unavailable (including every simulator) or lacks the locale
  (`DictationTranscriber` does not count); the language assets are not installed; or the pass
  errors, returns no text, or exceeds twice the recording's length (30 s minimum). Native starts
  the one-time asset download in the background when the web reports a box without diarization;
  a send never waits on it.
- **Anchors:** web `use-native-bridge.ts` — `useNativeHqDictationBridge`; native
  `Views/ChatWebView.swift` — `receiveHqDictationState`, `hqDictationState(from:)`;
  `Views/NativeComposerView.swift` — `send`, `sendKeywordIntent`, `transcribeOnDevice`;
  `Services/OnDeviceHqTranscriber.swift`. Fixtures: `hq-dictation-state/`.
- **Drift:** fail-local — `enabled` is ignored; a non-boolean `diarized` drops the whole message; an absent `diarized` (older web) reads false, so
  such a box gets the on-device pass even with a diarized HQ service. If HQ transcription later
  fails (no key on the box, a revoked key, an error), the durable preparation visibly falls back
  to its live transcript, which the web marks `stt="live"`. Native holds one bounded UIKit background-task assertion around the
  on-device pass and the one-shot request. A preparation reached while the application is
  already non-active stays staged until foregrounding; this is best-effort foreground transport,
  not a background `URLSession`.

### 4.5 Speech playback state (web → native)

- **Wire shape:** `{ playing: boolean }` on `beeboxSpeechPlaybackState`.
- **Semantics:** the web posts changes to its actual speech playback state. An active native
  continuous-dictation turn pauses while `playing:true` and resumes when the final queued speech
  segment reports `playing:false`; an explicit stop or `send and close` prevents the later resume.
  The pause covers only the **automatic** reopens — after speech ends, after a send that keeps the
  microphone, after an erase — because none of those is the user asking to speak now. An explicit
  press of the record button does the opposite: it barges in (§4.10), matching the web composer,
  where `START_DICTATION` stops speech and opens the microphone at once. Native resumes on
  `playing:false` only for a microphone it actually deferred, so a barge-in's own stop does not
  restart the dictation the press already began.
- **Anchors:** web `use-native-bridge.ts` — `useNativeSpeechPlaybackBridge`; native
  `Views/ChatWebView.swift` — `receiveSpeechPlaybackState`; `Views/NativeComposerView.swift` —
  `applyVoiceTurn`.
- **Drift:** fail-local — absent or malformed state does not alter native microphone state.

### 4.6 Response generation state (web → native)

- **Wire shape:** `{ active: boolean }` on `beeboxResponseState`.
- **Semantics:** `active:true` means the chat machine is streaming an agent response;
  `active:false` means it is not. Native starts its send/wait earcon loop locally, ignores a stale
  initial false, observes the following true, and stops the loop when streaming transitions to
  refreshing and the web posts false. This matches the web voice composer's tick boundary.
- **Anchors:** web `use-native-bridge.ts` — `useNativeResponseBridge`; native
  `Views/ChatWebView.swift` — `receiveResponseState`; `Services/NativeEarcons.swift` —
  `NativeEarconState`.
- **Drift:** fail-local — absent or malformed state leaves the bounded 30-second tick loop to stop
  itself.

### 4.7 Companion selection command (web → native) + durability acknowledgement

- **Command wire shape** (web posts on `beeboxComposerCommand`):
  ```json
  { "version": 1, "id": "<UUID string>", "kind": "add-selection",
    "selection": { "ref": "<card path>"|null, "text": "<selected text>",
      "position": "<source position>" } }
  ```
  V1 is strict: every field is required and `kind` has only `add-selection`. `ref` is `null` for
  text quoted from the chat transcript; `position` then names it (`chat transcript; assistant
  message`). An iOS build that predates the null `ref` rejects such a command visibly.
- **Acknowledgement wire shape** (native → web): accepted is
  `{ "version":1, "id":"<same id>", "accepted":true }`; rejected is
  `{ "version":1, "id":"<same id>", "accepted":false, "reason":"<user-visible reason>" }`.
  Rejection without a non-empty `reason` is malformed.
- **Transport globals + event:** `window.beeboxNativeComposerCommandAck(detail)` pushes the
  acknowledgement onto `window.beeboxNativeComposerCommandAckQueue` and dispatches
  `CustomEvent('beebox:native-composer-command-ack', { detail })`. The queue is authoritative;
  the event is a wake signal.
- **Durability and dedup:** native acknowledges acceptance only after the box-scoped draft manifest
  is saved. It persists a bounded history of processed command IDs, so retrying before or after app
  relaunch returns accepted without adding a second selection or inline token. Rejection leaves the
  draft unchanged. Web waits 15s, then shows a dismissible error and lets the user add again.
- **Composition semantics:** typed companion selections have `anchor:null` and `spokenWords:null`,
  so native inserts `[selection#N]` at the current UTF-16 caret. During active native dictation,
  native instead snapshots the last eight recognized words and total spoken-word count as
  `anchor`/`spokenWords` and does not insert an inline token. Both forms reach Emission V2.
- **Anchors:**
  | side | anchor |
  |---|---|
  | web command + ack | `src/frontend/src/components/chat/native-composer-command.ts`; `use-native-composer-commands.ts`; `use-companion-selection.ts`; `InteractiveChat/view.tsx` |
  | native decode + durable mutation | `ios-app/BeeBox/Models/NativeComposerContract.swift` — `NativeComposerCommand`, `NativeComposerCommandAcknowledgement`; `Storage/ComposerDraftStore.swift` — `applySelectionCommand`; `Views/ChatWebView.swift` — `receiveComposerCommand` |
- **Drift:** LOUD (native rejection or web 15s timeout is user-visible).

### 4.8 Command envelope V2 (web → native) + command result (native → web)

The V1 envelope in §4.7 cannot carry a command that has no selection — native decodes `selection`
unconditionally — and the acknowledgement has no room for an answer. V2 fixes both, and is what the
UI scan (`docs/plans/agent-points-at-ui.md`, Track 5) rides.

- **Command wire shape** (web posts on the same `beeboxComposerCommand` channel):
  ```json
  { "version": 2, "id": "<UUID string>", "kind": "scan-controls" }
  { "version": 2, "id": "<UUID string>", "kind": "add-selection",
    "payload": { "ref": "…", "text": "…", "position": "…" } }
  { "version": 2, "id": "<UUID string>", "kind": "point-at-control",
    "payload": { "id": "bbx-composer-mic", "action": "point" } }
  ```
  `kind` discriminates the payload; a kind that carries none omits `payload`. `id` is required and
  non-empty in **every** version — that is what lets an older build's failed decode answer with a
  rejection (§4.7) instead of returning silently. An unknown `kind` is refused on both sides rather
  In `point-at-control` the payload's `id` is the **control's** `bbx-` address, not the command id
  (the envelope carries that separately), and `action` is closed to `point|focus|reveal`. Both are
  strict: an empty address and an unrecognized action each fail the whole decode, because the web
  degrades an unknown `action=` in a `control:` href to `point` before it ever builds a command, so a
  fourth value arriving here is a bundle skew — and acting on the interface on a guess is the one
  thing this feature must not do. An unknown `kind` is refused on both sides rather
  than guessed at — and note *how* native refuses it: the kind is a closed enum decoded before a
  command object exists, so an unknown one fails the whole decode and produces **only** the §4.7
  rejection acknowledgement, never a result. The web's wait is what covers that case, which is why
  no-result and refusal must stay indistinguishable to it. **V1 remains what the web sends for `add-selection`**, because installed iOS
  builds decode that shape and nothing else; V2's `add-selection` exists so the migration is
  expressible, not because the web has moved.
- **Result wire shape** (native → web, on its own global):
  ```json
  { "version": 2, "id": "<same id>", "kind": "scan-controls", "ok": true,
    "controls": [ { "id": "bbx-composer-mic", "role": "button", "label": "Start dictation",
      "does": "…", "container": "Composer", "disabled": false } ] }
  { "version": 2, "id": "<same id>", "kind": "scan-controls", "ok": false, "reason": "<reason>" }
  { "version": 2, "id": "<same id>", "kind": "point-at-control", "ok": true }
  { "version": 2, "id": "<same id>", "kind": "point-at-control", "ok": false, "reason": "<reason>" }
  ```
  `role` is closed to `button|textbox`. `does` is **omitted** when absent (Swift's encoder drops a
  nil optional); the web reads absent and null identically. `ok` is the discriminant rather than the
  presence of a field, so a successful **empty** inventory (`controls: []`) cannot be read as a
  failure. A successful `point-at-control` carries **nothing else**: the ring is already drawn on
  the phone, so the only thing to return is that it happened.
  `actions` on a control entry is closed to `point|focus|reveal` and says what the shell can
  actually do with that control. An installed build older than `point-at-control` **omits the key
  entirely**, and absent reads as **none** — never as `point` — because such a build can enumerate a
  control and cannot act on one; the dump then prints it `(not pointable)` rather than handing the
  agent a link that would break on click.
- **`add-figure-selection`** adds a point in a figure. Its payload is the `add-selection` payload plus
  a required `figure`: `{x, y, width, height, tapError|null, targets: [string], embed, host: {ref|null, position}|null,
  state, stateFile|null}` (`beebox/src/shared/figure-point.ts`; Swift `FigurePoint`). Native keeps
  `figure` in the draft and returns it on the Emission V2 selection (§4.1); it does not interpret it.
  An absent `host`, `host.ref`, `tapError` or `stateFile` means null, because Swift omits nil fields. It is a
  separate kind so that a build without `FigurePoint` refuses the command instead of dropping the
  point; the web then asks the person to update the app. Text selections stay on V1.
- **Result is separate from the acknowledgement, on purpose.** The ack (§4.7) says whether native
  *took* the command; the result says what the command *answered*. Native emits both for a V2
  command that *has* an answer — `scan-controls` and `point-at-control`. V2 `add-selection` is
  decodable but is **acknowledgement-only**: it has no result member on either side, because the
  web still sends selections as V1 (§4.7) and the V2 form exists so the migration is expressible,
  not because anything sends it. For a command native could not decode (an unknown kind, an unknown
  `action`, or an old build meeting V2 at all) only the rejection ack exists to emit. Keeping them apart is what makes "refused, and here is why"
  and "succeeded, and the answer is empty" two different facts.
- **Transport globals + event:** `window.beeboxNativeCommandResult(detail)` pushes onto
  `window.beeboxNativeCommandResultQueue` and dispatches
  `CustomEvent('beebox:native-command-result')`. The queue is authoritative; the event is a
  wake signal — same discipline as the emission and acknowledgement queues.
- **`scan-controls` semantics.** Native answers from a registry populated by the `.controlAnchor`
  view modifier, which registers `(id, label, does, container, disabled, frame)` while a view is on
  screen and deregisters it on disappear, and sets the view's `accessibilityIdentifier` to the same
  `id` in the same call. The `bbx-` ids are **shared with the web** (Track 4's table): the same string
  names the same control on both surfaces, so renaming one is a contract migration. Registration is
  by view-instance token, so the composer's mic → send → stop swap cannot leave a stale entry, and
  the inventory is coalesced by `id` so an in-flight swap cannot report two mutually exclusive
  controls at once.
- **`point-at-control` semantics.** Native looks the address up in the same registry and answers
  from it, so the scan and the pointer can never disagree about what exists. `point` draws a ring at
  the registered frame for ~2s — an overlay with `allowsHitTesting(false)`, no mask and no modal
  layer, static under Reduce Motion — and that is the *whole* effect: it never scrolls, focuses or
  operates anything. `focus` and `reveal` run only where the anchor supplied a handler for them, and
  `NativeControlEntry.actions` is **derived from** those handlers rather than declared beside them,
  so the list the agent reads cannot promise something the view has no way to do. In this build that
  is `focus` on `bbx-composer-input` (make the composer text field first responder) and `reveal` on
  `bbx-composer-add` (present the actions sheet) — and nothing else.
  Every gap answers with a sentence rather than doing nothing: an unregistered address, a frame the
  registry has no real layout for (refused rather than ringing the wrong place — the accepted
  lower-fidelity trade; such a control is also reported by `scan-controls` with **no actions**, so
  the inventory never advertises a pointer the dispatch would refuse), an action this control has no
  handler for, and any non-`point` action asked
  of a control that is on screen but disabled. The reason crosses back as the refusal's `reason` and
  the web renders it as the pointer's broken-link tooltip. **Known imprecision:** the ring is drawn
  by `RootView`, so a control inside a sheet a child view raised (the actions sheet's Capture row)
  would be ringed *under* that sheet — bounded, because the webview holding the link is covered by
  the same sheet, so the link cannot be tapped then.
- **Native refuses when its own chrome is covered.** A full-screen native surface (the lock screen,
  the pairing sheet) can sit over the chat while the composer beneath stays mounted and therefore
  stays registered. Answering from the registry then would describe controls the user cannot reach
  *and* claim the dump covers native chrome while the thing actually on top is absent from it, so
  `RootView.obstructedNativeSurface` refuses with a reason instead. **Known imprecision:** a sheet a
  child view raises — the attach menu, capture — is not visible to `RootView`, so a scan during one
  still answers from the composer registry. Bounded: those sheets are composer chrome themselves and
  the entries under them are real, just occluded. Recorded here rather than fixed, in the same class
  as the web scan's `offscreen` clipping imprecision.
- **The result queue is shared and non-destructive.** A subscriber puts back what it did not claim
  (`native-control-scan.ts` · `windowNativeControlBridge`), so two overlapping scans — or, next, a
  `point-at-control` answer — cannot swallow each other's results. Unclaimed results are capped at
  the most recent 10.
- **Web wait semantics.** The scan and the pointer each wait 1.5s for a result matching **both**
  their command id and their kind — the kind check is not redundant, since a shell answering the
  wrong question under the right id would otherwise be read as the right answer. No result, an
  `ok:false` result, and an old build that cannot decode the envelope at all are treated
  **identically**: the dump reports `coverage: "dom-native-unavailable"` and names the native
  controls that are therefore missing from it, rather than presenting a short list as complete. For
  a pointer, a refusal and a silence are also one outcome to the person tapping — the link takes the
  broken treatment either way — but they read differently: a refusal shows the shell's own sentence,
  a timeout says the app did not answer in time, because the shell may well have drawn the ring and
  lost the reply.
- **Anchors:**
  | side | anchor |
  |---|---|
  | web command + result + merge | `src/frontend/src/components/chat/native-composer-command.ts`; `native-command-bridge.ts`; `native-control-scan.ts`; `native-control-point.ts`; `ui-scan-request-handler.ts`; `src/frontend/src/components/markdown-link/ControlPointer.tsx` |
  | native registry + answer | `ios-app/BeeBox/Models/NativeComposerContract.swift` — `NativeComposerCommand`, `NativeComposerCommandResult`, `NativeControlEntry`; `Models/NativeControlRegistry.swift` — `controlAnchor`, `perform`; `Views/RootView.swift` — `handleComposerCommand`; `Views/NativeControlRingView.swift`; `Views/ChatWebView.swift` — `deliverComposerCommandResults` |
- **Drift:** LOUD in the dump (a coverage line the agent reads), silent to the user — nothing in the
  UI depends on it.
### 4.9 Last-audio request (web → native), answered by direct HTTP

The relay that lets a box agent retranscribe a message dictated in the **native** composer. Design:
`docs/implemented-plans/ios-audio-retranscription.md`.

- **Why it exists:** `bbx chat retranscribe --message <id>` is answered by whoever holds the
  recording. Web tabs answer from an in-memory store keyed by emission id
  (`src/frontend/src/lib/audio/last-audio.ts`). A natively-dictated recording never enters the page,
  so without this relay the phone's recordings are unreachable and every such message answers
  `no-audio`.
- **Request wire shape** (web posts on `beeboxLastAudioRequest`):
  ```json
  { "version": 1, "requestId": "<pending request id>", "messageId": "<emission id>",
    "sessionId": "<relaying tab's session id, or null>" }
  ```
  Both ids are required and non-blank. `requestId` is the answer's URL segment; `messageId` must be
  echoed on the answer or the server discards it (see below). `sessionId` is the **relaying tab's**
  own, and is null before the tab has been assigned one — but it is a **fallback**, not the answer:
  native stores the session each recording was dictated INTO and echoes that instead when it has
  one. The echoed session addresses the retranscription report
  (`cli/commands/chat-audio-report.ts` → the `chat-retranscription` bus event, which the web
  matches against its own session), so answering with the phone's currently-visible session would
  post the correction to whichever conversation the user happens to be looking at.
- **No acknowledgement channel.** Native answers the box directly over HTTP:
  `POST /api/chat/last-audio/:requestId`, multipart with `file` (audio/wav), `recordedAt` (ISO 8601),
  `text` (the committed transcript, capped — §8), `messageId`, and `sessionId` when non-null; or
  `Content-Type: application/json` with `{"none": true}` when this device does not hold that
  recording. Device-token auth as §2. Megabytes of WAV would have to be base64-ed to come back
  across a script message, so they do not.
- **Two server properties this depends on** (`src/core/last-audio-pending.ts`), both load-bearing:
  **(1)** a `none` answer does not settle the request — each request's grace window defaults to its
  own `timeoutMs`, so an instant chorus of "none" from tabs that lack the recording cannot cut off a
  slower answerer, which is exactly what the phone is; **(2)** echo-and-verify — an answer whose
  echoed `messageId` does not match the target is ignored without settling, so a phone holding a
  different recording cannot win. A `404` back to the phone is the ordinary multi-answerer outcome
  (another answer won, or the request timed out) and is not an error.
- **Both answer.** In a native shell the tab relays AND answers from its own store: a recording made
  by the *web* composer inside the same webview is legitimately the page's.
- **Retention:** native keeps the last five recordings per box on disk, keyed by emission id
  (`Storage/VoiceAudioRetentionStore.swift`) — the same bound as the web store (§8), but durable
  across app relaunch and the WKWebView content-process reload. Unpairing a box drops its
  recordings.
- **Anchors:**
  | side | anchor |
  |---|---|
  | web relay | `src/frontend/src/components/chat/native-last-audio-request.ts`; `src/frontend/src/lib/audio/last-audio.ts` — `fulfillLastAudioRequest` |
  | box server | `src/webapp/routes/chat/last-audio-routes.ts`; `src/core/last-audio-pending.ts` |
  | native decode, retention, answer | `ios-app/BeeBox/Models/NativeComposerContract.swift` — `NativeLastAudioRequest`; `Storage/VoiceAudioRetentionStore.swift`; `Services/ChatAPI.swift` — `answerLastAudio`; `Views/ChatWebView.swift` — `receiveLastAudioRequest`; `Views/RootView.swift` — `answerLastAudioRequest` |
- **Drift:** QUIET — a phone that stops answering looks identical to a phone that is asleep, and the
  agent sees the same "no recording is cached" either way. The fixture family `last-audio-request`
  and `VoiceAudioRetentionTests` are what catch it.

### 4.10 Speech control (native → web)

Barge-in. The native composer owns its microphone but not the speech it would talk over — the page
plays that (`lib/audio/tts-client.ts`), so only the page can stop it.

- **Direction:** native → web.
- **Wire shape:** `window.beeboxNativeSpeechCommand(<detail>)` pushes the detail onto
  `window.beeboxNativeSpeechCommandQueue` and dispatches
  `CustomEvent('beebox:native-speech-command')`. The queue is authoritative; the event is a
  wake signal (its detail is never read). Detail:
  ```json
  { "version": 1, "action": "stop" }
  ```
  V1 is strict: an unversioned payload is a pre-contract sender and an unknown `action` a newer one,
  and neither may be guessed at — there is no channel to report a guess through, so a payload that
  does not validate is dropped rather than stopping speech nobody asked to stop.
- **When native sends it:** on an explicit press of the record button while `playing:true`, and
  only then. Every automatic reopen (§4.5) keeps waiting instead: interrupting the box's reply to a
  message the user just sent is the opposite of what was asked. There is no keyword-initiated start
  to consider — native detects keywords over an already-live recognizer.
- **Web handling:** `use-native-bridge.ts` · `useNativeSpeechCommandBridge` drains the queue and
  sends the composer machine `STOP_SPEECH` — deliberately not `START_DICTATION`, whose `beginTurn` +
  `startMic` would open the *web* microphone inside a native shell and leave web turn-taking to
  reopen it after the next speech. The page is the speaker; native is the listener. One transition
  is worth knowing: `STOP_SPEECH` in the machine's `pausedForSpeech` state also `resumeMic`s, which
  would open the web microphone. It is unreachable in a native shell — that state is entered only
  from web recording, and the web composer is suppressed under `nativeComposer` (§3.2) — but a
  surface that ever starts the web mic inside the native shell would make this row unsafe.
- **No acknowledgement channel.** §4.5's `{playing:false}` already reports the stop, and native does
  not wait for it: the microphone opens on the press. A command that never lands costs the tail of
  one utterance overheard by the mic, which is strictly better than the turn it would otherwise cost.
- **Anchors:**
  | side | anchor |
  |---|---|
  | native decide + send | `ios-app/BeeBox/Services/SpeechDictation.swift` — `NativeVoiceTurnState`, `NativeVoiceTurnCommand.startDictationInterruptingSpeech`; `ios-app/BeeBox/Views/NativeComposerView.swift` — `applyVoiceTurn`; `ios-app/BeeBox/Views/ChatWebView.swift` — `deliverSpeechStopRequest`; `ios-app/BeeBox/Models/NativeComposerContract.swift` — `NativeSpeechCommand` |
  | web handle | `src/frontend/src/components/chat/everywhere/InteractiveChat/native-speech-command.ts` — `nativeSpeechCommandFromDetail`; `src/frontend/src/components/chat/everywhere/InteractiveChat/use-native-bridge.ts` — `useNativeSpeechCommandBridge`; `src/frontend/src/machines/composerMachine.ts` — `STOP_SPEECH` |
- **Drift:** SILENT-degraded — against a web build without the handler the microphone still opens and
  the speech keeps playing into it. A page load is the same outcome: a request is **settled on the
  spot** if no document is loaded, and **abandoned** on a provisional navigation or a box/session
  change, never parked and replayed. A stop aimed at an utterance that no longer exists would land
  on whatever the next document says next, which is worse than the press already being honored
  natively — the microphone opened on the press regardless.

### 4.11 Screen wake — native owns the idle timer (no wire)

Not a channel: nothing crosses the bridge. It is here because it is a **split of responsibility**
that both sides must honor, and honoring it web-side means *not* acting.

iOS sleeps the display on a system idle timer that only user interaction resets, and a screen lock
suspends an app with no background-audio mode — so an open microphone in a silent room looks like an
abandoned phone, and the recording dies. Only the native layer can prevent that
(`UIApplication.isIdleTimerDisabled`); the Screen Wake Lock API requested from inside a `WKWebView`
is not a substitute for it.

- **Native holds the screen awake for**, and only for:
  - a composer voice turn — the microphone open or opening, *plus* the gaps inside the turn: the
    pause while the box speaks (§4.5) and the reply streaming in before that speech starts. Those
    gaps are exactly when nobody is speaking or touching, and the turn will reopen the microphone at
    the end of them. The turn ends — and the hold with it — when the microphone closes, the message
    is sent and closed, dictation fails (denied permission, audio-engine failure, a phone call, a
    route change), or dictation simply goes idle with no start pending, because in each of those
    the microphone is already down. That last case exists because not every stop announces itself
    — an audio session that never associates, a start cancelled below the turn — and without it the
    turn held the screen awake indefinitely for a recording that was not happening
    (`NativeVoiceTurnEvent.dictationWentIdle`). The deliberate pause while the box speaks is idle
    too, and is excluded by name: it is the one idle the turn intends to reopen from.
  - page speech playing (§4.5 `{playing:true}`), which a screen lock would cut off mid-sentence.
  - native capture recording audio — the same open-microphone break on a different surface.
- **Native does not hold it for** an idle foregrounded chat, or a turn streaming in outside a voice
  turn. A reader who is not touching the screen is what the idle timer is for.
- **Release is primarily by re-derivation.** Each holder states its reason as a condition computed
  from current state — with `scenePhase == .active` folded into that condition — so backgrounding, a
  failed or interrupted dictation, and the microphone closing all release by the same path rather
  than by remembering to undo something. The one case re-derivation cannot cover is a surface that
  has gone away, so each also releases *its own* reasons on disappearance. A leaked hold is a phone
  that never sleeps, which is worse than the bug being fixed.
- **A reason is a role, and each has one live surface** — one composer for the selected box, one
  capture cover. Reasons are not instance-scoped, so a platform that can show two of the same surface
  at once needs an owner token per hold; two *different* reasons already coexist safely.
- **Web side: do not claim it under `nativeComposer`.** The page can see only the speech half of a
  native voice turn, so a web wake lock there would hold through the box talking and drop through the
  listening it cannot observe — the shape of the original bug. `useWakeLock` remains correct for the
  ordinary browser client, where the web *does* own the microphone.
- **Anchors:**
  | side | anchor |
  |---|---|
  | native hold | `ios-app/BeeBox/Services/ScreenAwake.swift` — `ScreenAwakeReason`, `ScreenAwakeState`, `ScreenAwakeHold`; `ios-app/BeeBox/Views/NativeComposerView.swift` — `screenAwakeReasons`; `ios-app/BeeBox/Views/NativeCaptureController.swift` — `NativeCaptureScreen.applyScreenAwake` |
  | web abstention | `src/frontend/src/components/chat/everywhere/InteractiveChat/voice.ts` — `useDebouncedWakeLock(nativeComposer ? false : …)`; `src/frontend/src/hooks/useWakeLock.ts` |
- **Drift:** SILENT both ways. A native build without the hold sleeps under an open microphone (the
  filed bug); a web build that re-acquires its own lock under the native shell breaks nothing —
  native still holds the whole turn — but leaves two mechanisms claiming the screen, which is how
  this stayed confusing. The web half is deliberately **not** in the §11 anchor list for that reason:
  its failure is comprehensibility, not behavior.

### 4.12 Call state (web → native)

- **Wire shape:** `{ active: boolean }` on `beeboxCallState`.
- **Semantics:** `active:true` means the page holds a WebRTC call. Native takes the call audio role
  (`playAndRecord`, `voiceChat`, speaker default, Bluetooth HFP) and releases it on `active:false`,
  web content termination, or the web view going away. While held, native dictation, capture
  recording and voice notes refuse to start, their stop paths leave the session active, and the
  composer microphone button is disabled. The page's `getUserMedia` is granted by
  `webView(_:requestMediaCapturePermissionFor:…)` only for the box's own main-frame origin.
- **Anchors:** web `lib/call/native-call-state.ts` — `reportCallActive`; native
  `Views/ChatWebView.swift` — `receiveCallState`, `mediaCaptureDecision`;
  `Services/AudioSessionRouting.swift` — `SystemAudioSession.setCallActive`.
- **Drift:** SILENT-degraded — a build without it keeps the default audio session, so a call may
  lose its microphone to a native dictation start.

---

## 5. Direct HTTP calls from native code

The main app and its Share Extension use the endpoints below. Ordinarily `/chat/send` is called by
the **web layer inside the webview**; the Share Extension is the deliberate native exception.

### 5.1 `POST /api/pairing/redeem`

See §1.3 (full request/response/errors).

### 5.2 `POST /api/chat/transcribe-audio` — HQ audio transcription

- **Direction:** native → box. On iOS 26+ this is the fallback behind the on-device HQ pass
  (§4.4a), and the only HQ path for a box whose HQ service labels speakers.
- **Request:** `POST`; `Content-Type: multipart/form-data`; `User-Agent: BeeBox-iOS/0.1`;
  `Authorization: Bearer <token>`. Multipart body: text field `session=<resolved session id>`; file
  field `file`, filename `segment.wav`, content-type `audio/wav`.
- **Response 200:** `{ text: string, diarized: boolean, service?: string }`, where
  `service` is the backend resolved by the box (not the client's requested intent).
  Clients accept its absence for compatibility with older boxes.
- **Errors:** 400 `{ error: "No audio uploaded" }`; 500 `{ error: <msg>, permanent: boolean,
  code?: string }` → iOS `ChatAPIError.server(...)` (surfaces in composer status). `permanent:
  true` with a `code` (e.g. `missing_openrouter_key`) means the configured HQ service cannot
  run on this box until its configuration changes — every later segment fails the same way, so
  a client should say so once rather than retry per segment. The web client shows it on the
  voice chip; iOS preserves `status`, `permanent`, and `code` for its fallback diagnostic while
  continuing to show the server's `error` as the localized description.
- **Anchors:**
  | side | anchor |
  |---|---|
  | native caller | `ios-app/BeeBox/Services/ChatAPI.swift` — `ChatAPI.transcribeAudio(fileURL:)`, `applyAuth`, `HqTranscriptionResult { text, diarized, service? }` |
  | box handler | `src/webapp/routes/chat/audio-routes.ts` — `POST /api/chat/transcribe-audio` (→ `transcribeAudioHq({ audioBuffer, filename, boxRoot })`) |
- **Drift:** LOUD for provider rejection (5xx surfaced). A provider HTTP 200 with unusable text would
  be SILENT. Float32 WAV compatibility was verified against every selectable HQ path on 2026-08-06.

### 5.3 `GET /api/chat/default` — session resolution

- **Direction:** native → box (only when `box.sessionID` is empty).
- **Response:** `{ sessionId?: string }` (most-active session, or absent).
- **Anchors:**
  | side | anchor |
  |---|---|
  | native caller | `ios-app/BeeBox/Services/ChatAPI.swift` — `ChatAPI.resolvedSession()`, `DefaultSessionResult { sessionId? }` |
  | box handler | `src/webapp/routes/chat/register.ts` — `GET /api/chat/default` (→ `getMostActive(boxRoot)`) |
- **Drift:** LOUD (non-2xx `resolvedSession` throws; a transient 5xx does not silently fork a new
  session).

### 5.4 `POST /api/chat/upload-file` — composer file upload

- **Direction:** native → box.
- **Request:** `POST`; `Content-Type: multipart/form-data`; `User-Agent: BeeBox-iOS/0.1`;
  `Authorization: Bearer <token>`. An optional text field `batch` (`[A-Za-z0-9_-]{8,64}`, minted
  once per draft by the composer, the same value for every attachment of one message) written
  BEFORE the one file field named `file` with the original filename and MIME type — the route reads
  text fields off the file stream and sees only those ahead of it. Native reports `URLSession` byte
  progress while uploading.
- **Response 200:** `{ path: string, originalName: string, size: number, mimetype: string }`; `path`
  is `_tmp/chat/<batch>/<name>` (the name as given, `-2`, `-3`… on a repeat within the batch), or
  `_tmp/<timestamp>_<name>` when no `batch` was sent. It becomes the Emission V2 file `path`, or
  the image `path` when the upload is an inline image's original (§4.1). Housekeeping removes a
  batch directory whole once its newest file is 7 days old. Before 2026-09-16 the route answered
  `tmp/<file>` while writing to `_tmp/`; native round-trips the value unmodified either way.
  A HEIC (detected by its bytes) is stored as WebP: `path` ends `.webp`, and `size` and `mimetype`
  (`image/webp`) describe the stored file. A HEIC the box cannot convert keeps its bytes under a
  `.heic` name. Native must use `path` as returned, never rebuild it from the name it sent.
- **Response 413:** the file is over the upload limit (§8), as `{ error }` naming the limit. Nothing
  is stored. A proxy can answer 413 first, with a body that is not JSON.
- **Anchors:**
  | side | anchor |
  |---|---|
  | native caller | `ios-app/BeeBox/Services/ChatAPI.swift` — `uploadFile`, `uploadFileRequest` |
  | box handler | `src/webapp/routes/chat/uploads.ts` — `registerChatUploadRoutes` |
- **Drift:** LOUD (non-2xx, malformed metadata, interruption, and timeout produce retryable native
  attachment failure; incomplete files block send).

### 5.5 (web layer, for completeness) `POST /api/chat/send`

> **A `"new"` send may now carry `engine` and `model`** — the engine and model
> chosen in the web picker before a chat's first message
> (`docs/model-policy.md`). Both are optional and absence means the box's
> defaults, so the native path is unaffected: `ChatAPI.resolvedSession()` returns
> a session id or the literal `"new"` and never sends a choice. A chat created by
> a native-originated first message therefore takes the box defaults, which is
> correct — no choice was made. The picker itself lives in the webview.

- **Direction:** the webview's own JS → box, on every native emission (§4.1).
- **Request:** `{ "Content-Type": "application/json", ...mobileAuthHeaders() }`; body
  `{ session, message, messageId, images?, contextDir?, seedFeatures?, openCard?, channel? }`.
  A question beside the chat travels as `openCard`, like any card (`docs/questions.md`, "Surfacing");
  the retired `openQuestion`, `cardActivity` and `cardState` fields are stripped by the schema if an old client sends them (activity goes through `activity.record`).
  `channel` is the client's own reading of the surface — `web-desktop | web-mobile | ios-native`
  (`src/shared/chat-channel.ts`), sent because the WebView's User-Agent cannot be told from mobile
  Safari's. A body without it (an old web bundle, or the Share Extension's S3 send) falls back to
  the server's User-Agent classification, so `ios-native` is reported only by a webview that sees
  the native bridge.
  Image schema `{ id: number, mimeType: string, dataBase64: string.min(1) }`, byte cap in
  `validateImages`.
- **Response:** `{ turnId? } | { queued: true } | { deduplicated: true }` (dedup keyed on `messageId`).
- **Anchors:**
  | side | anchor |
  |---|---|
  | web caller | `src/frontend/src/api-chat.ts` (`chatTurnStartSchema`, `ChatImageAttachment`) |
  | box handler | `src/webapp/routes/chat/send-routes.ts`; `src/webapp/routes/chat/helpers.ts` — `sendBodySchema`, `validateImages` |
- **Drift:** LOUD (400) / SILENT dedup.

### 5.6 Bulk file-upload batch (`/api/bulk/...`)

- **Direction:** native → box (also driven by the web overlay). The server contract is
  uploader-agnostic and carries bearer auth like every other native call; there are now two
  implementations of these rows — the web overlay and the iOS uploader
  (`docs/plans/chat-photo-batch-upload.md`, the Track 3 that
  `docs/implemented-plans/bulk-file-upload.md` §4 deferred). Neither may assume it is the only
  client. Auth: cookie OR `Authorization: Bearer
  <token>`, owner-scoped per session (same `authorizeCaptureSessionOwner` ownership as capture).
- **Endpoints:**
  - `POST /api/bulk/sessions` — create a batch. Req `{ targetSessionId: string /* required */,
    items?: BulkItem[] }` where `BulkItem = { id: string, name: string, size?:
    number, mimetype?: string }`. Res `{ sessionId, startedAt, capabilities: { acceptedUploadEncodings:
    ["raw-body-v1"] } }`. A missing/empty `targetSessionId` is **400** (a batch with no chat to
    deliver into is invalid at creation). The batch's context dir is derived **server-side** from
    `targetSessionId` (via the session→directory history binding) — the client never supplies a box
    path (a client-supplied dir would be a path-traversal vector), and any `contextDir` in the body is
    ignored. Item id/name/mimetype are length-capped (512); a duplicate id in the request, or more
    than 500 items, is **400**.
  - `POST /api/bulk/sessions/:id/items` — append to the item registry. Req `{ items: BulkItem[] }`.
    Res `{ registered: number }`. A duplicate id in the request, a new id colliding with one already
    registered, or exceeding the 500-item registry cap is **400**. **409** once the session is sealed
    (finalize froze the registry). Re-sending an existing id is idempotent.
  - `POST /api/bulk/sessions/:id/items/:itemId/upload` — stream one item's bytes. `Content-Type:
    application/octet-stream` (raw body, **streamed** to disk — never multipart); headers
    `X-Upload-Filename` (required; the staged idempotency key), `X-Upload-Original-Name`,
    `X-Upload-Mime-Type`, `X-Upload-Uploaded-At`. Res `{ success, filename, itemId, size, sha256 }`
    (size + sha256 **server-computed** while streaming). An unregistered `itemId` is **400**; a byte
    over the staging cap **413**; a same-filename/different-bytes retry **409**; a commit that races
    finalize (session sealed under the lock, or an item unregistered under the lock) **409**; a second
    concurrent stream for the same item, or more than 8 concurrent streams for the session, **409**
    (retry shortly).
  - `GET /api/bulk/sessions/:id` — resume/status: `{ sessionId, state, targetSessionId, registered:
    BulkItem[], received: [{ itemId, name, size }] }`.
  - `DELETE /api/bulk/sessions/:id` — cancel and discard the batch. Accepted only while the batch is
    `open` (still uploading) or `failed:*` (dead, retryable); **409** once finalize has sealed it,
    because the background worker owns it from then on and deleting the staging directory under that
    worker makes it read `null` and silently return — no `<upload>` message, while the client that
    already saw finalize succeed reports success. The state check and the delete run together under
    the staging lock, so a cancel cannot race the seal. Uploaders must disable their cancel/close
    affordances once finalize is in flight.
  - `POST /api/bulk/sessions/:id/finalize` — seal + fire the background prepare→deliver worker. Req
    `{ failedItems?: [{ id?, name, reason }], note?: string }`. Res `{ sessionId, staged: true }`.
    **503** if the box has no chat runtime. Returns immediately; the batch lands an `upload-batch`
    card under the chat's `tmp-upload/` (`_content/tmp-upload/` for a chat scoped to the whole box)
    and an `<upload>` message is injected.
    A HEIC item is stored as WebP, and the card's `received` entry names the `.webp` with
    `mimetype: image/webp`.
    **A 200 here means SEALED, not DELIVERED** — prepare→deliver runs in the background afterwards
    and can still fail (`failed:prepare` / `failed:deliver`).
    **The seal is the hand-off.** Before it, the uploader is the only thing that can recover the
    batch, so a failed finalize means the uploader keeps the user's text and lets them retry. After
    it, the box holds both the bytes and the `note`, and owns recovery: a batch that ends `failed:*`
    sends the boxholder a `quiet` notification to the target chat at once (`markBulkPreparationFailed`),
    and is surfaced to its chat agent by the sweep (`core/bulk-upload/sweep.ts`, `notifyStranded`) with
    the introduction and the received/failed/registered counts, so the agent can tell the boxholder
    and offer to place the files. An uploader therefore **MUST NOT** mount its own retry for a sealed
    batch — two recovery paths for one batch is how it gets delivered twice — and MAY release its
    local copies and the composer text once finalize returns 200.
    Polling `GET /sessions/:id` after the seal is for UX only (reporting success promptly), not
    correctness. Terminal reads: `delivered`, `delivering` (queued to a busy agent), or **404**
    (staging is torn down only after delivery) all mean delivered; `failed:*` means the box could not
    add the batch to the chat and will hand it to the agent. An uploader **MUST** show `failed:*` as a
    failure, not as "still processing" — the person otherwise believes the upload worked — while still
    mounting no retry of its own.
    `note` is the batch's **introduction** — the uploader sends the composer text the user submitted
    the files with, verbatim. **Read it at finalize time, not when the batch starts.** A large batch
    takes minutes and the natural way to caption one is to pick the files and then write about them,
    so an uploader that snapshots the composer up front can only ever carry text typed *before* the
    picker opened — which is how the first prod run shipped with no note at all (2026-07-31). For the
    same reason an uploader **must not lock its text surface while a batch uploads**; gate the send
    action, not typing. It rides in the same atomic seal as `failedItems`, lands in the card's
    `note` frontmatter, and renders as the first paragraph of the `<upload>` message body (above the
    generated summary, separated by a blank line). Capped at 10,000 chars (**400** over); a
    whitespace-only note is stored as absent, and a batch with no note produces an `<upload>` message
    byte-identical to the pre-`note` form. **An uploader that has composer text MUST send it** —
    without it every batch is "unintroduced" and the agent asks what the files are instead of filing
    them (`src/schemas/upload-batch.tsx` duty 1).
- **Anchors:**
  | side | anchor |
  |---|---|
  | box handler | `src/webapp/routes/bulk-upload/register.ts` — `registerBulkUploadRoutes`; streaming write in `src/core/capture/staging-stream.ts` — `addFileStreamed` |
  | native caller | `Services/BulkUploadAPI.swift` — request shaping; `Services/BulkUploadCoordinator.swift` — bounded queue (3 in flight), per-item retry, resume via `GET /sessions/:id` |
- **Drift:** LOUD (400/409/413/404 all surface; incomplete uploads leave the item in the registry's
  missing list, which finalize reports).

### 5.7 `POST /api/trpc/debugLog.submit` — native log forwarding

- **Direction:** native → box. Non-batched tRPC mutation: no transformer is configured on the tRPC
  stack, so per the tRPC v11 HTTP-RPC spec this is a plain `POST <baseURL>/api/trpc/debugLog.submit`
  with the input object as the raw JSON body (not the batch-link envelope).
- **Request:** `{ source?: string, entries: [{ level: "error"|"warn"|"log"|"info", message: string,
  at?: string }] }`. `source` is a slug (`^[a-z][a-z0-9-]{0,15}$`, ≤16 chars); iOS sends `"ios"`.
  `at` is an RFC 3339 datetime with an offset (`z.string().datetime({ offset: true })`) — the
  device-side time the entry describes, since a queued entry can flush long after the incident (the
  forwarder persists entries on-device and only flushes on launch/foreground/best-effort-background).
  `message` is capped at 4000 chars server-side; iOS enforces the identical cap client-side before
  persisting, so a conforming client's batch can never 400 for size. Up to 100 entries per batch.
  Auth: `Authorization: Bearer <device token>` like every other native call (§2).
- **Native level policy:** iOS sends `error`, `warn`, and selected `info`
  transitions. Its offline queue evicts the oldest info entry before an
  error/warn entry at both per-box and global bounds. Info currently covers app
  scene phase, selected box, web-view navigation, speech/response activity, and
  audio-session role. This is behavior within the existing wire enum; no request
  field changed.
- **Response 200:** the tRPC HTTP-RPC envelope `{"result":{"data":{"ok":true}}}` — the procedure
  returns `{ ok: true }`, but the raw bytes a native client reads are wrapped (the native side only
  checks the status code, so it never unwraps this). A 2xx means the batch is **durably written** — the route's file
  append goes through a strict variant (`appendRollingLogStrict`) that rejects on filesystem failure,
  unlike the lenient one every other rolling-log writer uses. The forwarder relies on this: it only
  clears a batch from its local queue once it sees 2xx, so a swallowed disk error would otherwise be
  a silent, unrecoverable loss of the client's only copy.
- **Rendering:** appended to `<boxRoot>/.beebox/client-debug.log` as
  `<receiptISOTime> [level] message`; a `source` adds a `[source]` tag, and once `at` drifts more than
  ~5s from receipt time the tag becomes `[source@<at>]` — so a stale-flushed entry still shows the
  incident's own time. Control characters (including CR/LF) in `message` are normalized to single
  spaces before the line is written, for every source including web — a crafted or multiline message
  can't forge extra log lines. The 200-entry in-memory ring (`debugLog.get`) bakes the same tag into
  its `message` field; its `{ts,level,message}` shape is otherwise unchanged.
- **Forward-compat:** the input schema is a plain (non-strict) `z.object` — unknown top-level or
  per-entry keys are stripped rather than rejected, so an old server against a client sending fields
  it doesn't know yet still accepts the batch (untagged, degrading to today's web-only rendering).
- **Errors:** 400 (Zod validation — bad `level`, oversized `message`, batch over 100 entries, bad
  `source` shape); 500 if the strict append itself fails (disk full/permissions — rare, but the point
  of the strict variant is that it's never silent).
- **Anchors:**
  | side | anchor |
  |---|---|
  | native caller | `Services/LogForwarder.swift` — `flushBox`/`send` |
  | box handler | `src/webapp/trpc/routers/debug-log.ts` — `submit` |
  | box durability | `src/lib/rolling-log.ts` — `appendRollingLogStrict` |
- **Drift:** fail-local. A forwarding failure must never break the feature it's logging — entries are
  retained client-side on any network failure or 5xx and simply wait for the next flush trigger; there
  is no retry loop that could itself become a second unreliable upload. A 401/403 (revoked device)
  drops that box's queued batch rather than retrying forever against a device that will never regain
  access.

### 5.8 Share Extension — textual destinations and delivery

- **Shared pairing state:** the main app writes every paired box's non-secret metadata (id, label,
  base URL, lock requirement), plus its selected box id, to App Group
  `group.app.beebox.ios`. The Share Extension initially selects that box, always names the
  current box, and offers a box picker when more than one box is paired. Choosing a box in the
  extension is local to that share action and does not change the main app's selected box. The
  extension reloads destinations for the chosen box and ignores a stale response from an earlier
  choice. A protected box's device-owner authentication gate runs before destination loading,
  which gates submission; provider classification may happen first so unsupported input can fail
  without an unnecessary authentication prompt. The device token is never written to UserDefaults;
  it is a generic-password Keychain item shared through access group
  `44AJ3D25ZD.group.app.beebox.ios` (the resolved access group for the app's signing team), service
  `app.beebox.ios.device-token`, account `<box UUID>`. Both targets carry both entitlements.
- **`GET /api/trpc/share.destinations`:** bearer-authenticated query. The tRPC envelope's `data` is
  `{ chats, saves }`; `chats` contains at most two fresh resumable landmark chats, each
  `{sessionId,label,lastActivity,landmark:{dir,label,symbol}}`. `saves` starts with Inbox and then
  landmarks advertising `destinations: [{for:[share]}]` as
  `{destination:{kind:"inbox"}|{kind:"landmark",dir},label,symbol}`.
- **`POST /api/chat/send`:** a URL or text sent to chat uses
  `{message,messageId,session,exactSession:true}`. Exact mode rejects `new` and missing/archived
  sessions; it never creates the requested id or falls back to another chat. The URL is the message.
- **`POST /api/trpc/share.saveTextual`:** input is `{kind:"url",shareId,url,title?,capturedAt,
  destination}` or `{kind:"text",shareId,text,title?,capturedAt,destination}`. A URL creates one
  `.webpage.card` with the Clerk-compatible Markdown-link fallback; text creates one `.doc.card`.
  Both carry optional `share-id` provenance. A retry finds the id even after the card moves and
  returns that path only for identical immutable content; changed content or card type is 409.
- **Current native activation:** URL and plain text, one provider at a time. Image, audio, and file
  activation remains deferred until capture staging supports exact chat and save targets; the
  extension does not advertise unsupported types.
- **Anchors:** native `BeeBoxShareExtension/ShareExtensionAPI.swift`,
  `ShareViewController.swift`, app `Storage/PairedBoxCredentialStore.swift` and
  `SharedSelectedBoxSnapshot.swift`; box `trpc/routers/share.ts`, `share-contract.ts`, and
  `routes/chat-send-routes.ts`.
- **Drift:** LOUD. Malformed envelopes, stale destinations, stale chats, authentication failure,
  and conflicting retries remain visible in the sheet and do not dismiss it.

### 5.9 `POST /api/pairing/push-token` — APNs registration

- **Direction:** native → box. Auth: `Authorization: Bearer <device token>` only (§2); the
  registration belongs to the device the bearer names, so a cookie-only web request is 401.
- **Request:** `{ token: string, environment: "sandbox" | "production" }`. `token` is the APNs
  device token as hex (any case; stored lowercase; at most 512 characters, since Apple does not
  promise a length). `environment` is the APNs host the build was signed for: a sandbox token
  sent to the production host is rejected as `BadDeviceToken`, so the server cannot guess it.
- **How iOS chooses `environment`.** From the running app's signed `aps-environment`, not from
  the build configuration, because a locally signed Release build still carries the development
  entitlement. The app reads `embedded.mobileprovision` from its bundle and takes `Entitlements` →
  `aps-environment` from the plist inside the CMS envelope: `development` → `sandbox`,
  `production` → `production`. With no embedded profile (App Store and TestFlight installs, which
  Apple re-signs for production) it reports `production`. A simulator reports `sandbox`. Only when
  a profile is present but unreadable, or names no known value, does it fall back to `sandbox`
  under `DEBUG` and `production` otherwise. The token-received log line names the deciding source
  (`profile`, `no-profile`, `simulator`, `build-fallback`).
- **When:** on every launch after notification permission is granted. Tokens change on reinstall
  and restore with no signal, so a single registration goes stale. The latest post replaces the
  device's earlier registration, and the same token on any other device record is cleared.
- **iOS posting rule.** The app registers with APNs on every launch and posts to each paired box
  that has a device credential, once notifications are allowed. It skips a box whose last accepted
  post (2xx) had the same token, environment, and device credential and is less than 24 hours old,
  so an ordinary relaunch posts nothing; a new token, a newly paired or re-paired box, or a day-old
  registration posts again. The day bound is how a registration the box pruned (below) comes back.
  A failed post is not recorded and is retried at the next launch, foreground, or pairing change.
  Permission `[.alert, .badge, .sound]` is requested when the first box is paired, or at launch
  when a box is paired and the user has not decided. A denial shows one line in the paired-box
  shell ("Notifications off", with a Settings button), and nothing is posted while it lasts.
- **Response:** `204`, no body.
- **Server record:** `MobileDevice.apns = { token, environment, registeredAt }`. When APNs answers a
  send with 410 Unregistered or 400 `BadDeviceToken`, the server deletes that registration and logs
  the device label; the next launch's post restores it.
- **Errors:** 400 `{ error }` (bad body: non-hex token, unknown environment). 401 `{ error }`: the
  box auth wall refuses a missing, bad, or revoked bearer with `"Not authenticated"`; a request that
  cleared the wall another way (a web session) has no device, and the route refuses it with
  `"Mobile device token is invalid or revoked."`.
- **Anchors:**
  | side | anchor |
  |---|---|
  | native caller | `ios-app/BeeBox/Services/PushRegistrar.swift` — `PushRegistrar.syncRegistrations()`, `PushTokenRequest.urlRequest(box:token:environment:)`, `PushEnvironment.current` / `resolve(isSimulator:profile:isDebug:)` / `fromProvisioningProfile` (the rule above), `PushRegistrationLedger` (the posting rule above) |
  | native token source | `ios-app/BeeBox/BeeBoxAppDelegate.swift` — `didRegisterForRemoteNotificationsWithDeviceToken` (`PushToken.hex`, lowercase); DEBUG launch argument `-BBXFakePushToken <hex>` substitutes a token on the simulator |
  | native entitlement | `ios-app/BeeBox/BeeBox.entitlements` — `aps-environment` (`development`; distribution signing rewrites it to `production`, and the app reports what the signed profile says) |
  | box endpoint | `src/webapp/routes/pairing.ts` — `POST /api/pairing/push-token`, `PushTokenBody` |
  | box device store | `src/core/mobile/pairing.ts` — `registerDevicePush`, `pruneDevicePush`, `listMobileDevices` |
- **Fixtures:** `test/mobile-contract/fixtures/push-token/`, run through `PushTokenBody` by
  `src/frontend/test/components/chat/everywhere/InteractiveChat/native-emission.mobile-contract-fixtures.test.ts`, posted at the route by
  `test/webapp/routes/pairing.push-token.test.ts`, and matched against the request iOS builds by
  `ios-app/BeeBoxTests/PushNotificationTests.swift`.
- **Drift:** LOUD server-side (400/401); a phone that never registers gets no push, which the
  Admin Notifications section shows (no device listed under Phones) and Settings shows in the app
  (`pairing.thisDevice`).

### 5.10 APNs notification payload (box → Apple → native)

- **Direction:** box → APNs → native. Not an HTTP call the native client makes; the body the
  phone's notification delegate receives.
- **Headers:** `apns-push-type: alert` for every loudness, `apns-topic: <bundle id>`
  (`BBX_APNS_BUNDLE_ID`), and `apns-collapse-id: <tag>` when the notification has a tag (a tag over
  64 bytes is replaced by its SHA-256 hex).
- **Body by loudness:**
  | loudness | body |
  |---|---|
  | `dot` | `{ aps: { badge: 1 }, target, notificationId, box }` |
  | `quiet` | `{ aps: { alert: { title, body }, "interruption-level": "passive", badge: 1 }, target, loudness: "quiet", notificationId, box }` |
  | `loud` | `{ aps: { alert: { title, body }, "interruption-level": "active", badge: 1, sound: "default" }, target, loudness: "loud", notificationId, box }` |
- **Custom keys the client reads:** `target` is the notification target string
  (`chat:<sessionId>`, `chat:new`, `chat:new:<place>`, `place:<dir>`, `card:<path>`, `question:<path>`,
  `admin:<section>`, `dashboard`; `src/core/notification/target.ts`); a tap opens the box URL it
  renders to. `notificationId` is the log id; `chat:new` and `place:` carry it so the chat page can show the
  notification. `chat:new:<place>` also carries the place directory as `contextDir`
  (`chat?new=1&contextDir=<place>&notification=<id>`). `place:<dir>` renders to
  `chat?place=<dir>&notification=<id>`; the chat route opens the place's latest chat, or a new one
  there. Both refuse `_content` (use `chat:new`). An app before 2026-11-10 refuses both forms
  (`chat:new:` because its `chat:<sessionId>` rule rejects `/`; `place:` as an unknown scheme): the
  tap brings the app forward where it was and logs an unreadable target. `loudness` is absent for `dot`. `box` is the sending box's slug (the box
  directory's name, `src/lib/box-slug.ts` · `boxSlug`, the same slug as the box URL prefix).
- **What iOS does with them.** In the foreground (`willPresent`), `loud` presents banner, sound,
  and badge; `quiet`, `dot` (no `loudness` key), and an unknown value present nothing, because the
  webview shows its own banner. A tap (`didReceive`) renders `target` with `notificationId` to a
  box-relative path by `NotificationTarget`, the Swift mirror of `target.ts`'s `parseTarget` and
  `targetUrl`, and loads it in the chat webview (§3.1). A `card:` or `question:` target renders
  to `views/<path>`, each path segment `encodeURIComponent`-encoded, which opens the card beside the chat; boxes before 2026-10-28 rendered
  `browse/<path>`, which still redirects. A missing or unreadable target opens
  nothing new and logs a warning. On every foreground the app clears the badge and removes
  delivered `dot` notifications.
- **Box identity.** The payload names the box in `box`. A tap opens on the paired box whose slug
  (`PairedBox.slug`, the `baseURL` last path component) equals `box`. When several paired boxes
  share the slug (two hosts, or two dev checkouts of one box), the selected box wins if it is one
  of them, else the first. When `box` is absent (an older box) or names no paired box, the tap
  opens on the only paired box, or on the selected one when several are paired, and logs which.
- **Anchors:**
  | side | anchor |
  |---|---|
  | box builder | `src/core/notification/apns-channel/payload.ts` — `buildApnsRequest` |
  | box sender | `src/core/notification/apns-channel/core.ts` — `sendApns`; `src/services/apns.ts` |
  | native reader | `ios-app/BeeBox/Services/NotificationCenterDelegate.swift` — `NotificationCenterDelegate` (`willPresent`, `didReceive`, `clearOnForeground`), `NotificationTapInbox` |
  | native keys + target mirror | `ios-app/BeeBox/Models/NotificationTarget.swift` — `NotificationLoudness(userInfo:)`, `NotificationTap(userInfo:)`, `NotificationTap.pairedBox(in:selected:)`, `NotificationTarget` (mirrors `src/core/notification/target.ts`) |
  | native navigation | `ios-app/BeeBox/Views/RootView.swift` — `openNotificationTap`; `ios-app/BeeBox/Models/PairedBox.swift` — `slug`; `ios-app/BeeBox/Views/ChatWebView.swift` — `Page.path`, `NavigationRequest` |
- **Fixtures:** `test/mobile-contract/fixtures/apns-payload/`, run through `buildApnsRequest` by
  the box and read through `NotificationLoudness` / `NotificationTap` by
  `ios-app/BeeBoxTests/PushNotificationTests.swift`. The same test runs the cases of
  `test/core/notification/target.test.ts` against the Swift target mirror.
- **Drift:** SILENT. A renamed key lands the tap on the app's default page with no error.

### 5.11 Quick chat — `quickChat.submit`, `choose`, `retry`, `discard`, `home`

- **Direction:** native → box, bearer-authenticated tRPC (not batched). `POST
  /api/trpc/quickChat.submit` `{id,message,origin?,source?,hqService?,channel?}`, `POST /api/trpc/quickChat.choose`
  `{id,candidateId,channel?}`, `POST /api/trpc/quickChat.retry` `{id,channel?}`, `POST
  /api/trpc/quickChat.discard` `{id}`, and `GET
  /api/trpc/quickChat.home`. The phone sends `channel: "ios-native"`. `origin` is `"typed"`,
  `"voice"`, or `"external"`, how the person entered the thought; an absent `origin` (a build from
  before it) is `"typed"`. External input requires a source; other origins reject `source`.
  `hqService` (a short token, voice only) names the engine of an HQ pass the phone ran on the
  dictation, `apple-speech-transcriber` from `Services/OnDeviceHqTranscriber.swift`; absent means
  the phone's live transcript (`docs/implemented-plans/ios-quick-chat-hq.md`). The record keeps origin, source,
  and hqService, and delivery, by `submit` or a later `choose`, wraps typed thoughts as
  `<typed source="box-screen">`, voice thoughts as `<speech source="box-screen" stt-service="…">`
  with hqService or `<speech source="box-screen" stt="live">` without (no recording reaches the
  box, so there is no server pass), and external thoughts as
  `<external-input source="apple-app-intents">`. A repeated `submit` of a stored id keeps its
  stored origin, source, and hqService. A box from before hqService strips the key and frames the
  thought `stt="live"`. Each mutation answers a
  `QuickChatView`; `home` answers `{open,recentlySent,recentChats,shortcuts,asleep?}`. A view may carry
  `page: {title,url}`: a page sent from the Clerk (`clerk.send`, `docs/chat/quick-chat.md`),
  whose `message` is the person's note and may be empty. Both box screens show the title,
  linked to `url`, above the note, and hide an empty note. Retry on a `sending` row calls
  `retry`, which delivers the stored record with its own words; `submit` refuses an empty
  message. A box from before `retry` answers 404 `No procedure found on path …`; the phone then
  resubmits the same id and message through `submit` when the message is not empty, and
  otherwise shows the error. A missing record is also 404, with a different message. Each
  `recentChats` row is `{sessionId,label,lastActivity,landmark:{dir,label,symbol}|null}`, newest
  first: the fresh landmark chats plus the box's last chat, whose `landmark` is `null` when no
  landmark resolves for its directory. Shapes:
  `src/core/chat/routing/quick-chat-record.ts` (`quickChatViewSchema`) and
  `src/webapp/trpc/routers/quick-chat.ts` (inputs, `quickChatHomeSchema`).
- **Fixtures:** `test/mobile-contract/fixtures/quick-chat/`, parsed field for field by
  `test/webapp/trpc/routers/quick-chat.contract-fixtures.test.ts` and by
  `ios-app/BeeBoxTests/QuickChatAPITests.swift`, which also checks the request bodies
  against `submit-request.json`, `choose-request.json`, `retry-request.json`, and
  `discard-request.json`. `view-sending-page-no-note.json` is a Clerk page with no note.
- **Native caller:** the box screen, which has no web session mounted. This is the native
  quick-chat composer path (`ios-app/AGENTS.md`, bridge discipline). Older App Intent
  outbox entries with `origin: "external", source: "apple-app-intents"` still replay here;
  new App Intents use §5.12 instead. The record `id` is a client-made UUID, sent lowercase; it becomes the chat message id, so a
  repeated `submit` of one id returns one record and posts once. A `sending` view with
  `expired: true` is past the six-day delivery limit and offers only Open chat and Discard.
- **Request deadline:** legacy external `quickChat.submit` requests retain their bounded
  20-second timeout; other quick-chat mutations use 60 seconds. `home` uses 20 seconds, so a
  box whose host is asleep reads as unreachable while the person looks. Current App Intent
  acknowledgment is local (§5.12), not a wait for this endpoint.
- **Box not answering:** a 503 from any procedure is read as the hub's body
  (`src/hub/server/box-unavailable.ts`): `{error:"box_closed",reason}` is "closed for
  <reason>" (reason cut to 80 characters); any other 503 body is "not open right now". The box
  screen refreshes `home` when it appears and when the app comes to the foreground, unless the
  box already answered in this foreground stay, and retries a failed refresh while it shows
  (5, 10, 20, 40, then every 60 seconds). Until the box answers in the current stay, its status
  row gives the failure and the list's age, and no recent chat is styled as the one to pick up
  (`docs/implemented-plans/ios-box-screen-stale-list.md`).
- **Asleep box:** a box under a hub leaves its `home` answer, encrypted for the hub, at a
  clean shutdown and deletes it first at startup (`src/core/chat/routing/home-snapshot.ts`).
  For a phone whose bearer token the copy lists (an unrevoked device whose pairer could open the
  box at shutdown), the hub answers `GET quickChat.home` of a box its provider reports asleep
  from that copy, adding `asleep: {savedAt}`, without waking
  the box (`src/hub/server/home-snapshot-route.ts`). The box itself never sends `asleep`. With
  no copy the hub can open, the request wakes the box as before. The phone treats an `asleep`
  answer as current: it keeps the first recent chat styled as the one to pick up, says the box
  is asleep with the time of `savedAt`, and asks again every 60 seconds while the box screen
  shows. Fixture: `home-asleep.json`. While the last answer said `asleep`, the phone also holds
  its other background requests that would wake the box: the capture list shows this phone's
  captures only, and the diagnostic log upload (§8) keeps its queue until an awake answer.
- **Outbox:** the phone stores `{id,boxID,text,origin,source?,hqService?,createdAt,attempts,lastAttemptAt}` in
  `quick-chat-outbox.json` before the first request and removes an entry only when `submit`
  answers. A failed request keeps it; retries follow a backoff while the app is in the
  foreground, and once per launch, for seven days, then the row reads "Not sent". An entry for a
  box that is unpaired is removed when the box is removed. An entry stored before `origin`
  existed reads as `"typed"`. The last `home` answer is cached per
  box so the screen draws before the refresh.
- **Anchors:** native `ios-app/BeeBox/Services/QuickChatAPI.swift` · `QuickChatAPI`;
  `ios-app/BeeBox/Models/QuickChatView.swift` · `QuickChatView`, `QuickChatHome`;
  `ios-app/BeeBox/Storage/QuickChatOutbox.swift`; `ios-app/BeeBox/Storage/BoxScreenStore.swift`.
  Box `src/webapp/trpc/routers/quick-chat.ts`; `src/core/chat/routing/quick-chat-record.ts`.
- **Drift:** LOUD. A request the server rejects keeps the entry in the outbox and the row
  visible; an answer the phone cannot decode fails the refresh and shows "Could not refresh
  <box>".

### 5.12 Quick capture — durable source acceptance

Siri thoughts, Shortcuts material, native voice notes, share material plus words,
and explicit later context use this path. The box-screen composer and existing
quick-chat outbox retain §5.11; old pending entries keep their decoder and route.
The App Intent no longer calls `BoxScreenStore.captureExternalThought` or awaits
`quickChat.submit` before acknowledging capture.

**Acceptance.** `POST /api/quick-captures/:captureId` is bearer-authenticated,
file-backed `multipart/form-data`. It contains one JSON field `declaration` and,
for image/audio, exactly one file part `material`. No second finalize call is
required after the originating extension exits. Version 1 declaration:

```json
{"version":1,"capturedAt":"2026-10-12T12:00:00Z","source":"apple-share-extension","input":"Find the problem shown here","material":{"kind":"image","id":"10000000-0000-4000-8000-000000000001","mimeType":"image/png","byteLength":123,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","fileName":"screenshot.png"}}
```

The example describes a shape; the server verifies the actual length and digest.
Client capture/item UUIDs are normalized lowercase. `source` is one of
`apple-app-intents`, `apple-share-extension`, `apple-voice-recording`, or
`apple-native-input`; these identify acquisition APIs, not inferred Siri versus
Action Button callers. `input` is optional authored human text (10,000 UTF-16
code units). `material` is one optional discriminated value: URL `{kind:"url",
url,title?}` (HTTP(S) only), clipping `{kind:"clipping",text,title?}`, image, or
audio. File declarations require item UUID, supported MIME, positive byte length
at most 50 MiB, SHA-256, and safe display filename. No client filesystem path is
accepted. A capture must have nonempty words or material. A text-only thought
uses `input`; a clipping uses `material.text` and does not become a command.
An interrupted audio declaration may add `recordingInterrupted:true`; it is
invalid on non-audio/context events. This is recording provenance, not authored input.

**Context.** A new capture/event UUID with `parentCaptureId` and `input` adds
words to the explicit original capture. Version 1 context has no material. The
phone persists it offline and waits for the original receipt; the server checks
same owner and original identity. Context events cannot become context parents.
Original and event box identity stay fixed. Events use independent stable chat
message IDs; they never amend/resubmit original quick-chat text.

**Receipt and conflicts.** Success `{id,state:"accepted"}` means all declared
source bytes and immutable manifest are durably owned by the box. It does not
mean transcription, chat dispatch, or requested work completed. Identical replay
returns the same receipt; changed content/owner fails without overwrite. Missing,
extra, truncated, or mismatched material is refused. Missing/revoked credentials
are explicit failures. Explicit deletion keeps a Gone tombstone: late upload
replay cannot recreate the source. Owner-scoped deletion also seals a tombstone
for a not-yet-accepted ID, so cancellation cannot race a buffered upload into revival.

**Status API.** Nonbatched bearer-authenticated tRPC `quickCapture.capabilities`
returns `{version:1,maxFileBytes,maxInputCharacters,maxClippingCharacters,materialKinds}`;
`quickCapture.list` returns `{captures:[...]}`; `detail` takes `{id}`. `retry`
takes `{id}`, `choose` takes `{id,candidateId}`, `delete` takes `{id}`. All item
operations and lists enforce original owner. Views carry
`{id,state,capturedAt,source,input?,material?,parentCaptureId?,sourceRef?,
transcript?,recordingInterrupted?,error?,attempts,nextAttemptAt?,serverAccepted:true,delivery?}`;
`delivery` is a §5.11 `QuickChatView`. States: accepted, preparing, saved,
needs-choice, sending, sent, failed, blocked, gone. Blocked context exposes the
original pending choice where applicable; choose does not guess a different
box/chat. Gone views omit deleted source words, material, transcript, and chat
message payload. Context blocked by deleted parent retains its own words. An uncaptured deletion
tombstone has no source/capturedAt payload; other views retain those fields.

**Source and work.** The source is a doc card (`<id>.doc.card`, title "Voice
note" or "Saved capture" until the filing chat retitles it) plus its attach
scope, and lives outside the automatic
intake inbox. A capture with typed or dictated words, and no recording, is
written uncommitted to the git-ignored `_content/incoming/`, and the chat that
receives it files it with `bbx mv --commit`. A capture with no words, or with a
recording, is committed in `_content/captures/` on arrival. The doc's
`share-id` is the stable source identity; `via.channel` records the capture
source; a shared URL is the doc's `sources` entry, and a clipping is a quoted
`## Clipping` section of the body. An image is an image card in the attach
scope; a recording is `recording.audio.card` there, which holds the
transcript or transcription error. Its `via.channel` is `microphone` for an
`apple-voice-recording` capture and the capture source otherwise. Reconciliation that finds a leftover
`.memo.card` source (a box whose retire-memo migration has not run) fails with
`migration-pending` (conflict) instead of treating the source as deleted. Source
materialization (and its commit, in `_content/captures/`) precedes dispatch.
Stored source refs are resolved through the shared containment helper and checked
against the box's real path before source reads or transcription updates; an
escaping ref fails closed.
Material without authored input is saved without inventing an agent task.
Saved image, URL and clipping material with no words is then filed: two
minutes after the owner's last such capture, the server queues the doc on the
box's intake job and starts a box cycle, whose agent titles, describes and
moves it, or leaves it in `_content/captures/` when no place fits. The state
stays `saved`. If six cycles pass without filing, `error` reads "Filing is
waiting for the box's next cycle." until a cycle files it; Retry starts the
attempts again. Context added before queuing takes the capture out of filing.
Voice audio persists before asynchronous transcription; empty/failed transcript
retains playable audio and an explicit retry state. An empty transcript has no
automatic paid retry; Retry remains available. External-input framing names
the source doc and retained-recording status, without implying a live speech turn.
`input-kind="words"` identifies separately supplied instructions; `input-kind="transcript"`
identifies derived speech. `retained-recording="1"` asserts audio availability, not
that separately supplied words are a transcript. `recording-interrupted="1"`
marks playable partial recording evidence that may end early.
Six-day chat delivery expiry and seven-day dedup protection are retained.

**Native ownership.** `QuickCaptureStore` owns an app-group directory per capture,
copies and flushes files, then atomically publishes an immutable manifest plus
separate coordinated status. No credentials or box URL enter the manifest.
`CaptureDestinationStore` uses a separate app-group `captureDefaultBoxID`
preference, not browsed selectedBoxID. One paired box may initialize it once;
multiple boxes or a removed default require explicit choice. Siri/AppIntent
paths refuse requiresDeviceUnlock regardless of phone unlock; share UI uses
explicit device-owner authentication. Accepted box UUID never changes on retry. Removed-pairing phone copies remain
accessible through local recovery/explicit export with their original protection.
That path makes no server request and never rebinds ownership. Interrupted-copy
recovery is not acceptance: voice Save repairs only a never-uploaded incomplete
copy from the original finalized audio and verifies retained replay bytes.

**Transfers.** One persisted multipart body is scheduled with a process-specific
`app.beebox.ios.quick-capture.<bundle-id>` background URLSession identifier.
Extension sessions set `sharedContainerIdentifier` to `group.app.beebox.ios`;
main app routes completion events and resumes waiting contexts before finishing
background callbacks; foreground acceptance also advances waiting contexts.
Confirmed server receipt removes the temporary multipart copy, while retaining
original media for playback. A local discard request is durable immediately,
stops new uploads, and stays `discard-pending` until remote Gone confirmation.
It does not claim completed deletion while offline. Foreground recovery refreshes capabilities/receipts before
replay; automatic retry is bounded to seven days, retaining terminal failures.
Background tasks have a one-hour resource timeout and new automatic scheduling
stops in the last hour of that window, so a delayed transfer does not outlive it.
Force quit may cancel system transfers; recovery then waits for reopening.
Siri says “Saved on your phone for <box>” after local persistence and scheduling,
without awaiting routing or promising a second spoken response.

**Voice/system surfaces.** Start/Stop intents use the main recording coordinator;
iOS 18+ AudioRecordingIntent requires a Live Activity. Widget/control extension
opens `beebox://capture/voice?action=toggle|stop`; it owns no recorder or fake
process-local recording state. Foreground task UI is the explicit fallback. Stop/show links for an existing
protected draft require its in-app unlock; Siri/App Intents still refuse it.
AAC recording
has a ten-minute/advertised-byte cap and finalized short segments: interruption
retains completed audio, while sudden termination can lose an unfinished tail
of at most ten seconds. Never claim complete audio from that recovered draft.

**Fixtures and anchors.** `test/mobile-contract/fixtures/quick-capture/` is parsed
by TypeScript and XCTest. Core/server anchors: `src/shared/quick-capture.ts`,
`src/core/quick-capture/`, `src/webapp/routes/quick-capture/`,
`src/webapp/trpc/routers/quick-capture.ts`. Native anchors:
`Storage/QuickCaptureStore.swift`, `Storage/CaptureDestinationStore.swift`,
`Services/QuickCaptureAPI.swift`, `Services/QuickCaptureUploadCoordinator.swift`,
`Services/VoiceNoteCoordinator.swift`, `Intents/CaptureThoughtIntent.swift`,
`Intents/VoiceNoteIntents.swift`, and share extension. No bridge emission shape
or mounted-chat ownership change.

---

## 6. Server-side "mobile" awareness

Every place the box server branches on mobile-ness. The contract is entirely token- and
query-param-driven — there is **no user-agent gating** anywhere.

| anchor | branch | effect |
|---|---|---|
| `src/hub/server/core.ts` — `hasMobileAuthAttempt` | `Bearer ` present OR `?mobileToken=` present (**presence only**) | bypasses the hub auth wall (HTTP catch-all + WS upgrade); box re-verifies — **S1** |
| `src/hub/server/core.ts` — `listMobileAuthorizedBoxes` | real `verifyMobileBearer`/`verifyMobileToken` | `/api/boxes` returns the mobile-authorized box list |
| `src/webapp/server-box-scope.ts` — `isPairingRedeemUrl` | `POST` + redeem URL | box auth hook lets redeem through |
| `src/webapp/server-box-scope.ts` — `addBoxAuthHook` | `verifyMobileBearer` OR `verifyMobileToken(?mobileToken=)` | passes box auth preHandler |
| `src/webapp/server-box-scope.ts` — `createContext` | `mobileBearerOk`/`mobileTokenOk` | `authed:true`; **`user` stays null, `isOwner:false`** (§2.3) |
| `src/webapp/server-root/root-routes.ts` — `listMobileAuthorizedBoxes` / `isMobileAuthorizedForBox` | real verify | mobile box list / per-box authorization for standalone server |
| `src/core/mobile/pairing.ts` (whole module) | device store, tokens | source of truth |

- **`User-Agent: BeeBox-iOS/0.1`** is sent on every native HTTP call from the app: each request
  shaped by `BoxRequest.apply` (`ChatAPI`, `CaptureAPI`, `BulkUploadAPI`, `LogForwarder`,
  `PushRegistrar`, `QuickChatAPI`), `ChatAPI`'s directly built requests, and the pairing redeem.
  The share extension sends `BeeBox-iOS-Share/0.1`. The server never branches on either —
  informational / for logs only.

---

## 7. Contract Surface Index

The authoritative surface list. A platform implements **exactly** these rows. Anchors are file +
symbol; drift is LOUD or SILENT (§Drift legend).

| # | Touchpoint | Direction | Wire shape (exact fields) | Native side (file · symbol) | Box side (file · symbol) | Drift |
|---|---|---|---|---|---|---|
| P1 | `beebox://pair` deep link | ext→native | `baseURL`\|`url`, `label`, `pairingToken`\|`token`, `session`, `authToken`(DEBUG) | `Storage/PairedBoxStore.swift` · `pair(from:)`; `Info.plist` · URL scheme | `settings/CompanionPairingSection.tsx` · `pairingDeepLink` | SILENT |
| P2 | Pairing-ticket mint | UI→box | out `{token,expiresAt}` | — (UI only) | `trpc/routers/pairing.ts` · `createTicket`; `core/mobile/pairing.ts` · `createMobilePairingTicket` | LOUD |
| P3 | `POST /api/pairing/redeem` | native→box | req `{pairingToken,deviceLabel}`; res `{boxSlug,label,deviceId,deviceLabel,token}` (native reads only `token`) | `Storage/PairedBoxStore.swift` · `redeemPairing` | `routes/pairing.ts` · redeem route, `RedeemBody` | LOUD server / SILENT native |
| A1 | Device token → localStorage | native→web | key `beebox.mobileAuthToken` = `<token>` | `Views/ChatWebView.swift` · startup `WKUserScript` | `lib/mobile-auth.ts` · `MOBILE_AUTH_TOKEN_STORAGE_KEY` | SILENT |
| A2 | Device token → `Authorization: Bearer` | native/web→box | header | `Services/ChatAPI.swift` · `applyAuth`; web `lib/mobile-auth.ts` · `mobileAuthHeaders` | `core/mobile/pairing.ts` · `verifyMobileBearer`; `server-box-scope.ts` · `addBoxAuthHook` | LOUD |
| A3 | Device token → `Set-Cookie: bbx_mobile` | box→browser | `bbx_mobile=<signed>; HttpOnly; Secure; SameSite=Lax; Path=/<slug>; Max-Age=3600` | `Views/ChatWebView.swift` · `request()` sets `Authorization`, WebKit stores the response cookie | `webapp/mobile-cookie.ts` · `setMobileSessionCookie`; `core/mobile/mobile-session.ts` · `MOBILE_COOKIE_NAME` | LOUD |
| A5 | `POST /api/pairing/session` | web→box | req `Authorization: Bearer <token>`; res `204` + `Set-Cookie` | web `lib/mobile-auth.ts` · `refreshMobileSession` | `routes/pairing.ts` · session route | LOUD |
| A4 | tRPC context identity | box internal | `authed` from mobile token; `user=null,isOwner=false` | — | `server-box-scope.ts` · `createContext` | SILENT |
| W1 | Chat webview URL | native→web | `/chat?nativeComposer=1[&session]` — carries NO credential | `Models/PairedBox.swift` · `chatURL`; `Views/ChatWebView.swift` · `request()` | `pages/ChatPage.tsx`; `router.tsx` | SILENT |
| W2 | Session report | web→native | `beeboxSession` = `location.href` (string) | `Views/ChatWebView.swift` · `userContentController`, `visibleSessionID` | native-authored startup script | SILENT |
| B1 | Native emission | native→web | V3 adds immutable `binding` + `bindingRevision` to V2 `{version:2,id,text,origin,diarized,hqText?,hqService?,hqFallback?,images,files,selections}`; legacy `{id,text,origin,diarized,images}` remains accepted; delivered via `beeboxNativeReceive`, queue `beeboxNativeQueue`, event `beebox:native-emission` | `Models/NativeComposerContract.swift` · `NativeEmissionV2`; `Views/ChatWebView.swift` · `NativeChatEmission` | `use-native-bridge.ts` · `useNativeEmissionBridge`; `native-emission.ts` · `parseNativeEmissionDetail` | LOUD V2/V3 / SILENT legacy |
| B12 | Composer destination | web→native | V1 selection/assigned publications via `beeboxComposerBinding`; native acknowledges `beeboxComposerBindingVersion=1` + `beebox:composer-binding-ready` | `NativeComposerContract.swift` · `NativeComposerBinding`; `PendingEmissionStore.swift` · `receiveBinding` | `shared/chat-composer-binding.ts`; `everywhere/BoxConversationShell.tsx` | LOUD: unresolved disables send |
| B2 | Emission receipt | web→native | `{disposition:sent\|queued\|rejected, emissionId, deduplicated?/reason?/definitive?}` via `beeboxEmissionReceipt` | `Views/ChatWebView.swift` · `receiveEmissionReceipt` | `use-native-bridge.ts` · `postNativeReceipt` → `native-post.ts` · `postNativeMessage`; `input/targets/receipts.ts` · `Receipt` | SILENT→LOUD |
| B3 | Location toggle | native→web | `beeboxNativeShareLocation("<uuid>","toggle")`, queue `beeboxNativeLocationQueue`, event `beebox:native-share-location`, detail `{id,action:"toggle"}` | `Views/ChatWebView.swift` · location script | `use-native-bridge.ts` · `useNativeLocationBridge` | SILENT→LOUD |
| B4 | Location state/result | web→native | state `{enabled}` via `beeboxLocationState`; result `{id,success,enabled,message}` via `beeboxLocationResult` | `Views/ChatWebView.swift` · `receiveLocationState`, `receiveLocationResult` | `use-native-bridge.ts` · `postNativeLocationState`, `postNativeLocationResult` → `native-post.ts` · `postNativeMessage` | LOUD |
| B5 | Companion selection command | web→native | V1 `{version:1,id,kind:add-selection,selection:{ref,text,position}}` via `beeboxComposerCommand` | `Models/NativeComposerContract.swift` · `NativeComposerCommand`; `Views/ChatWebView.swift` · `receiveComposerCommand`; `Storage/ComposerDraftStore.swift` · `applySelectionCommand` | `native-composer-command.ts`; `use-native-composer-commands.ts`; `InteractiveChat/view.tsx` | LOUD |
| B6 | Composer command acknowledgement | native→web | accepted `{version:1,id,accepted:true}` or rejected `{version:1,id,accepted:false,reason}` via `beeboxNativeComposerCommandAck`, queue + `beebox:native-composer-command-ack` event | `Models/NativeComposerContract.swift` · `NativeComposerCommandAcknowledgement`; `Views/ChatWebView.swift` · `deliverComposerCommandAcknowledgements` | `native-composer-command.ts` · `nativeComposerCommandAcknowledgementFromDetail`; `use-native-composer-commands.ts` | LOUD |
| B11 | Speech control (barge-in) | native→web | V1 `{version:1,action:"stop"}` via `beeboxNativeSpeechCommand`, queue `beeboxNativeSpeechCommandQueue`, event `beebox:native-speech-command`; no ack — §4.5 `{playing:false}` reports the stop | `Models/NativeComposerContract.swift` · `NativeSpeechCommand`; `Services/SpeechDictation.swift` · `NativeVoiceTurnState`; `Views/ChatWebView.swift` · `deliverSpeechStopRequest` | `native-speech-command.ts` · `nativeSpeechCommandFromDetail`; `use-native-bridge.ts` · `useNativeSpeechCommandBridge` | SILENT-degraded (speech plays into an open mic) |
| B10 | Last-audio request relay | web→native | V1 `{version:1,requestId,messageId,sessionId\|null}` via `beeboxLastAudioRequest`; answered by H6, not by an ack | `Models/NativeComposerContract.swift` · `NativeLastAudioRequest`; `Views/ChatWebView.swift` · `receiveLastAudioRequest`; `Views/RootView.swift` · `answerLastAudioRequest` | `native-last-audio-request.ts`; `lib/audio/last-audio.ts` · `fulfillLastAudioRequest` | QUIET (asleep phone is indistinguishable) |
| B7 | Narration state | web→native | `{enabled}` via `beeboxNarrationState` | `Views/ChatWebView.swift` · `receiveNarrationState`; `Views/NativeComposerView.swift` · `sendKeywordIntent` | `use-native-bridge.ts` · `useNativeNarrationBridge` | fail-local |
| B14 | HQ dictation state | web→native | `{enabled:true,diarized}` via `beeboxHqDictationState`; native reads only `diarized`, which keeps the HQ pass off the device | `Views/ChatWebView.swift` · `receiveHqDictationState`; `Views/NativeComposerView.swift` · `send`, `sendKeywordIntent`, `transcribeOnDevice` | `use-native-bridge.ts` · `useNativeHqDictationBridge` | fail-local |
| B8 | Speech playback state | web→native | `{playing}` via `beeboxSpeechPlaybackState` | `Views/ChatWebView.swift` · `receiveSpeechPlaybackState`; `Views/NativeComposerView.swift` · `applyVoiceTurn` | `use-native-bridge.ts` · `useNativeSpeechPlaybackBridge` | fail-local |
| B9 | Response generation state | web→native | `{active}` via `beeboxResponseState` | `Views/ChatWebView.swift` · `receiveResponseState`; `Services/NativeEarcons.swift` · `NativeEarconState` | `use-native-bridge.ts` · `useNativeResponseBridge` | fail-local |
| B15 | Web surface shown | native→web | `window.beeboxShellShown=<bool>` + `beebox:shell-shown` event, sent per change and per loaded document; false while the native box screen covers the web view | `Views/ChatWebView.swift` · `deliverShown`; `Views/RootView.swift` · `webContent(composerShown:)` | `AppNav/PresenceHeads.tsx` · `pageActive` | SILENT-degraded (a person on the box screen shows as present) |
| B16 | Call state | web→native | `{active}` via `beeboxCallState` | `Views/ChatWebView.swift` · `receiveCallState`; `Services/AudioSessionRouting.swift` · `setCallActive` | `lib/call/native-call-state.ts` · `reportCallActive` | SILENT-degraded |
| B12 | Command envelope V2 | web→native | `{version:2,id,kind,payload?}`, kinds `add-selection`|`add-figure-selection`|`scan-controls`|`point-at-control`, via `beeboxComposerCommand` | `Models/NativeComposerContract.swift` · `NativeComposerCommand.Payload`; `Views/RootView.swift` · `handleComposerCommand` | `native-composer-command.ts` · `nativeComposerCommandFromDetail`; `native-control-scan.ts` | LOUD |
| B13 | Command result | native→web | `{version:2,id,kind,ok:true,controls[]}` or `{…,ok:false,reason}` via `beeboxNativeCommandResult`, queue + `beebox:native-command-result` event | `Models/NativeComposerContract.swift` · `NativeComposerCommandResult`; `Models/NativeControlRegistry.swift` · `controlAnchor`; `Views/ChatWebView.swift` · `deliverComposerCommandResults` | `native-composer-command.ts` · `nativeCommandResultFromDetail`; `native-control-scan.ts` · `requestNativeControls` | LOUD in the dump |
| R1 | Screen awake (device idle timer) | native-only, no wire | — (a responsibility split, §4.11): held for a voice turn, page speech playing, or capture recording; released by re-derivation incl. `scenePhase` | `Services/ScreenAwake.swift` · `ScreenAwakeHold`; `Views/NativeComposerView.swift` · `screenAwakeReasons`; `Views/NativeCaptureController.swift` · `applyScreenAwake`; `Services/SpeechDictation.swift` · `NativeVoiceTurnEvent.dictationFailed`/`.dictationWentIdle` | `components/chat/everywhere/InteractiveChat/voice.ts` · `useDebouncedWakeLock` (suppressed under `nativeComposer`); `hooks/useWakeLock.ts` | SILENT both ways |
| H1 | `POST /api/chat/transcribe-audio` | native→box | multipart `session` + `file`(segment.wav, audio/wav); res `{text,diarized,service?}`; 500 `{error,permanent,code?}` | `Services/ChatAPI.swift` · `transcribeAudio` | `routes/chat-audio-routes.ts` | LOUD on rejection / SILENT on HTTP 200 with unusable text; Float32 WAV verified — **I8** |
| H6 | `POST /api/chat/last-audio/:requestId` | native→box | multipart `file`(last-message.wav, audio/wav) + `recordedAt`,`text`,`messageId`,`sessionId?`; or JSON `{"none":true}`; res `{ok}` / `404` when already settled | `Services/ChatAPI.swift` · `answerLastAudio`; `Storage/VoiceAudioRetentionStore.swift` | `routes/chat-last-audio-routes.ts`; `core/last-audio-pending.ts` · `fulfill`/`reportNone` | QUIET — a missing echo is IGNORED, not rejected |
| H2 | `GET /api/chat/default` | native→box | res `{sessionId?}` | `Services/ChatAPI.swift` · `resolvedSession` | `routes/chat.ts` · default-session route | SILENT (→ `"new"`) |
| H3 | `POST /api/chat/send` (web layer) | web→box | `{session,message,messageId,images?,channel?,…}`; res `{turnId?}\|{queued}\|{deduplicated}` | `api-chat.ts` | `routes/chat-send-routes.ts`; `routes/chat-helpers.ts` · `sendBodySchema` | LOUD / SILENT dedup |
| H4 | `POST /api/chat/upload-file` | native→box | multipart `batch`? then `file`; res `{path,originalName,size,mimetype}` | `Services/ChatAPI.swift` · `uploadFile` | `routes/chat-uploads.ts` · `registerChatUploadRoutes` | LOUD |
| H5 | `POST /api/trpc/debugLog.submit` | native→box | req `{source?,entries:[{level,message,at?}]}`; res `{"result":{"data":{"ok":true}}}` (tRPC envelope) | `Services/LogForwarder.swift` | `trpc/routers/debugLog.ts` · `submit`; `lib/rolling-log.ts` · `appendRollingLogStrict` | fail-local |
| P4 | `POST /api/pairing/push-token` | native→box | req `{token,environment:sandbox\|production}`; res `204` | `Services/PushRegistrar.swift` · `PushRegistrar.syncRegistrations`, `PushTokenRequest`; `BeeBoxAppDelegate.swift` · `didRegisterForRemoteNotificationsWithDeviceToken` | `routes/pairing.ts` · `PushTokenBody`; `core/mobile/pairing.ts` · `registerDevicePush` | LOUD server / SILENT (no push) |
| N1 | APNs payload | box→APNs→native | `{aps,target,loudness?,notificationId,box}`; headers `apns-push-type: alert`, `apns-topic`, `apns-collapse-id?` | `Services/NotificationCenterDelegate.swift` · `NotificationCenterDelegate`; `Models/NotificationTarget.swift` · `NotificationTarget`, `NotificationLoudness`, `NotificationTap` | `core/notification/apns-payload.ts` · `buildApnsRequest` | SILENT |
| S1 | `GET /api/trpc/share.destinations` | extension→box | res tRPC `{chats:[…],saves:[…]}` | `BeeBoxShareExtension/ShareExtensionAPI.swift` · `destinations` | `trpc/routers/share.ts` · `destinations` | LOUD |
| S2 | `POST /api/trpc/share.saveTextual` | extension→box | URL or text + `shareId`, `capturedAt`, destination; res `{created:[path]}` | `BeeBoxShareExtension/ShareExtensionAPI.swift` · `save` | `trpc/routers/share.ts` · `saveTextual` | LOUD |
| S3 | `POST /api/chat/send` exact mode | extension→box | `{message,messageId,session,exactSession:true,channel:"ios-native"}` | `BeeBoxShareExtension/ShareExtensionAPI.swift` · `send` | `routes/chat-send-target.ts` · `assertExactSessionTarget` | LOUD |
| Q1 | `quickChat.submit` / `choose` / `retry` / `discard` / `home` (§5.11) | native→box | `POST` `{id,message,origin,source?,channel:"ios-native"}` / `{id,candidateId,channel:"ios-native"}` / `{id,channel:"ios-native"}` / `{id}`; external requires `origin:"external",source:"apple-app-intents"`; `GET` home; res tRPC `QuickChatView` / `{open,recentlySent,recentChats,shortcuts,asleep?}` (`asleep` only from the hub, §5.11) | `Services/QuickChatAPI.swift` · `QuickChatAPI`; `Models/QuickChatView.swift` | `trpc/routers/quick-chat.ts`; `core/chat/routing/quick-chat-record.ts` · `quickChatViewSchema` | LOUD |
| Q2 | Quick capture (§5.12) | native/extension→box | one complete multipart POST plus owner-scoped tRPC capabilities/list/detail/retry/choose/delete | `Storage/QuickCaptureStore.swift`; `Services/QuickCaptureAPI.swift`; `Services/QuickCaptureUploadCoordinator.swift`; `Intents/CaptureThoughtIntent.swift`; `Intents/VoiceNoteIntents.swift` | `shared/quick-capture.ts`; `routes/quick-capture/`; `trpc/routers/quick-capture.ts`; `core/quick-capture/` | LOUD; local source retained |
| W3 | Box screen navigation (§3.5) | web→native | main-frame navigation to `<baseURL>/box`, cancelled by native | `Views/ChatWebView.swift` · `isBoxScreenURL`, `Coordinator.mainFramePolicy(for:)` | the `/<box>/box` route; the landmark menu's box row | SILENT-degraded |
| M1 | Hub mobile-auth wall | box internal | full verification of bearer or `bbx_mobile` for the request's slug | — | `hub-server.ts` · `hasMobileAuth` → `core/mobile/request-auth.ts` · `verifyMobileRequest` | LOUD |
| U1 | `POST /api/bulk/sessions` | native/web→box | req `{targetSessionId,items?}` (context dir derived server-side from `targetSessionId`); res `{sessionId,startedAt,capabilities}` | — (deferred) | `routes/bulk-upload.ts` · `registerBulkUploadRoutes` | LOUD (400 no target) |
| U2 | `POST /api/bulk/sessions/:id/items` | native/web→box | req `{items:BulkItem[]}`; res `{registered}` | — (deferred) | `routes/bulk-upload.ts` | LOUD |
| U3 | `POST /api/bulk/sessions/:id/items/:itemId/upload` | native/web→box | octet-stream body, `X-Upload-Filename` + `X-Upload-Original-Name`/`-Mime-Type`; res `{success,filename,itemId,size,sha256}` | — (deferred) | `routes/bulk-upload.ts`; `core/capture/staging-stream.ts` · `addFileStreamed` | LOUD (400/409/413) |
| U4 | `GET /api/bulk/sessions/:id` | native/web→box | res `{sessionId,state,targetSessionId,registered,received}` | — (deferred) | `routes/bulk-upload.ts` | LOUD |
| U5 | `DELETE /api/bulk/sessions/:id` | native/web→box | res `{success}` | — (deferred) | `routes/bulk-upload.ts` | LOUD |
| U6 | `POST /api/bulk/sessions/:id/finalize` | native/web→box | req `{failedItems?}`; res `{sessionId,staged}` | — (deferred) | `routes/bulk-upload.ts`; `core/bulk-upload/worker.ts` · `prepareAndDeliverBulkBatch` | LOUD (503 no runtime) |

---

## 8. Mirrored constants (diff targets)

String/shape constants that exist in two places and must move together. A change to either side
without the other is a contract break.

- **localStorage key** `beebox.mobileAuthToken` — `Views/ChatWebView.swift` (startup script) ↔
  `lib/mobile-auth.ts` · `MOBILE_AUTH_TOKEN_STORAGE_KEY` (comment-linked).
- **Mobile session cookie name** `bbx_mobile` — `core/mobile/mobile-session.ts` ·
  `MOBILE_COOKIE_NAME` ↔ nothing native-side by design: the native shell never names the cookie,
  it only sends `Authorization` and lets WebKit store whatever the response sets. A rename is
  therefore box-internal, which is the point — it keeps the credential out of client code.
- **Webview param** `nativeComposer=1` — `Models/PairedBox.swift` · `chatURL` (with in-code sync
  comment) ↔ `pages/ChatPage.tsx` / `router.tsx`.
- **Emission V2 JSON keys** `{version,id,text,origin,diarized,hqText?,hqService?,hqFallback?,images,files,selections}`; image
  entry keys `{id,mimeType,dataBase64,path?}` — `Models/NativeComposerContract.swift` ·
  `NativeEmissionV2`, `Models/ChatImageAttachment.swift` ↔ `native-emission.ts` ·
  `NativeEmissionV2` / `parseNativeEmissionDetail`.
- **Emission V3 JSON keys** V2 content plus `{binding,bindingRevision}`; binding uses the
  shared target/attention unions in `shared/chat-composer-binding.ts`.
- **Receipt shape** `{disposition,emissionId,reason?,deduplicated?,definitive?}`, dispositions
  `sent|queued|rejected` — `Views/ChatWebView.swift` · `NativeEmissionReceipt.Disposition` ↔
  `input/targets/receipts.ts` · `Receipt`.
- **Location result** `{id,success,message}` — `Views/ChatWebView.swift` · `receiveLocationResult`
  ↔ `use-native-bridge.ts` · `postNativeLocationResult`.
- **Composer command V1** `{version,id,kind,selection:{ref,text,position}}` and acknowledgement V1
  `{version,id,accepted,reason?}` — `Models/NativeComposerContract.swift` ↔
  `native-composer-command.ts`.
- **Composer command V2 + result** `{version:2,id,kind,payload?}` and
  `{version:2,id,kind,ok,controls?,reason?}`, `kind` closed to `add-selection|scan-controls`, control
  `role` closed to `button|textbox` — `Models/NativeComposerContract.swift` ·
  `NativeComposerCommand.Kind` / `NativeComposerCommandResult` / `NativeControlEntry` ↔
  `native-composer-command.ts`.
- **Control addresses** — the `bbx-`-prefixed ids from Track 4's table in
  `docs/plans/agent-points-at-ui.md` (`bbx-composer-add`, `-input`, `-send`, `-mic`, `-capture`,
  `-stop-dictation`, …). One string names one control on **both** surfaces: on the web it is the
  element's HTML `id`, natively it is the `.controlAnchor(...)` argument, which also becomes the
  view's `accessibilityIdentifier`. They are not anchored file-by-file (they live in ordinary view
  code on both sides); a rename is a contract migration and belongs in a commit that touches this
  document.
- **Last-audio request V1** `{version,requestId,messageId,sessionId}` —
  `Models/NativeComposerContract.swift` · `NativeLastAudioRequest` ↔
  `native-last-audio-request.ts`. Its answer's multipart field names
  (`file`,`recordedAt`,`text`,`messageId`,`sessionId`) are mirrored a THIRD time, by the web
  answerer — `Services/ChatAPI.swift` · `multipartLastAudioBody` ↔
  `lib/audio/last-audio.ts` · `fulfillLastAudioRequest` ↔ `routes/chat-last-audio-routes.ts`.
- **Retained-recording record** `{emissionID,recordedAt,text,sessionID?}` — device-local, so it is
  not a wire shape, but `sessionID` and `text` both leave the device on the answer and must keep
  meaning what §4.9 says: the session dictated into, and the transcript the message committed with.
- **Voice-recording retention bound** 5, and the answer's transcript cap 1500 characters —
  `Storage/VoiceAudioRetentionStore.swift` · `defaultCapacity` / `Services/ChatAPI.swift` ·
  `maximumAnswerTextCharacters` ↔ `lib/audio/last-audio.ts` · `RETENTION_CAPACITY` /
  `MAX_TEXT_CHARS` ↔ `routes/chat-last-audio-routes.ts` · `MAX_TEXT_HEADER_CHARS`.
- **`debugLog.submit` wire keys** `{source?,entries:[{level,message,at?}]}`, `level` closed to
  `error|warn|log|info`, `source` slug `^[a-z][a-z0-9-]{0,15}$` (iOS always sends `"ios"`), `at` an
  offset datetime — `Services/LogForwarder.swift` ↔
  `trpc/routers/debugLog.ts` · `submit`.
- **APNs registration** `{token,environment}`, `environment` closed to `sandbox|production` —
  `Services/PushRegistrar.swift` · `PushTokenRequest`, `PushEnvironment` ↔ `routes/pairing.ts` ·
  `PushTokenBody`. **APNs payload keys** `target`, `loudness` (`quiet|loud`, absent for `dot`),
  `notificationId`, `box` (the box slug, matched against `PairedBox.slug`) beside `aps` — `Models/NotificationTarget.swift` · `NotificationLoudness`,
  `NotificationTap` ↔ `core/notification/apns-payload.ts` · `buildApnsRequest`.
- **Notification target rules** — `Models/NotificationTarget.swift` · `NotificationTarget` ↔
  `core/notification/target.ts` · `parseTarget`, `targetUrl`: the seven schemes (and `chat:new:<place>`), the 1000-character
  limit, the chat-session and admin-section character rules, `encodeURIComponent`, and the admin
  card path `_config/interface/admin.card` (`shared/system-card-paths.ts` · `SYSTEM_CARD_PATHS`).
  One deliberate difference: Swift fences a card path to a first segment starting with `_`, where
  the box checks the exact underscore-area list; the box canonicalizes the target before sending
  and the browse route fences it again.
- **Speech command V1** `{version,action:"stop"}` — `Models/NativeComposerContract.swift` ·
  `NativeSpeechCommand` ↔ `native-speech-command.ts` · `nativeSpeechCommandFromDetail`.
- **Bridge globals** `beeboxNativeReceive` / `beeboxNativeQueue` /
  `beeboxNativeShareLocation` / `beeboxNativeLocationQueue` /
  `beeboxNativeComposerCommandAck` / `beeboxNativeComposerCommandAckQueue` /
  `beeboxNativeCommandResult` / `beeboxNativeCommandResultQueue` /
  `beeboxNativeSpeechCommand` / `beeboxNativeSpeechCommandQueue` and events
  `beebox:native-emission` / `beebox:native-share-location` /
  `beebox:native-composer-command-ack` / `beebox:native-command-result` /
  `beebox:native-speech-command` —
  native-authored startup script in `Views/ChatWebView.swift` ↔ `use-native-bridge.ts` /
  `use-native-composer-commands.ts` / `native-control-scan.ts`.
- **Script-message channel names** `beeboxSession` / `beeboxEmissionReceipt` /
  `beeboxLocationResult` / `beeboxLocationState` / `beeboxNarrationState` /
  `beeboxHqDictationState` /
  `beeboxSpeechPlaybackState` / `beeboxResponseState` /
  `beeboxComposerCommand` / `beeboxLastAudioRequest` / `beeboxComposerBinding` /
  `beeboxCallState` —
  `Views/ChatWebView.swift` (`userContentController.add`) ↔
  `native-post.ts` · `NativeShellChannel`.
- **Neutral web→native transport** `beeboxNativePost(channel, payload)` (string payloads) —
  startup script in `Views/ChatWebView.swift` ↔ `native-post.ts` · `postNativeMessage` (with the
  legacy `webkit.messageHandlers` object-form fallback for pre-neutral shells).
- **Upload limit** `50 * 1024 * 1024` bytes per file — `shared/chat-upload-limit.ts` ·
  `CHAT_UPLOAD_MAX_BYTES` ↔ `Services/ChatAPI.swift` · `ChatUploadLimits.maximumFileBytes`. The web
  composer stops 16 KB short of it, because nginx's `client_max_body_size 50m` counts the multipart
  framing too.
- **Inline photo limit** `3` — `components/chat/file-routing.ts` · `INLINE_PHOTO_LIMIT` /
  `routeAddedFiles` ↔ the iOS composer's mirrored constant. **The most photos that may ride
  inline (base64) in one chat message.**

  Routing chooses how each file is **represented in the message the user is writing** — never
  where the act goes. Both outcomes land in that message:

  - **inline** — a photo, base64 in the `/chat/send` body, anchored by `[image#N]`, while the
    composer's *total* inline photo count (in-flight encodes included) stays within the limit.
    The inline copy is reduced (1920px); the photo's **original** is uploaded silently beside it
    through `/chat/upload-file` and its path rides on the emission image (`path`, §4.1), so the
    agent has the full file as well as the pixels. Nothing in either composer shows this upload:
    the user attached one image and sees one. A send waits while it is in flight; a failed
    original never blocks the send — the message goes out with the pixels and no file line.
  - **upload** — everything else: any **non-image**, and **photos past the limit**. Uploaded ahead
    of the send (`/chat/upload-file`) and anchored by `[file#N]`, which carries only a path — so it
    adds nothing to the send payload however large it is. **No count limit applies.** A file over the
    upload limit (below) is refused by the native composer when it is added and never attached. The
    web composer asks first, then uploads it in pieces, up to 1 GB (`routes/chat/large-upload.ts`);
    native has no counterpart, and never calls those routes.

  A file's token goes in the moment it is picked, before its bytes move, so the user keeps writing
  around it; the surface shows the upload's progress and offers a retry on failure. **A send waits
  until no upload is in flight**, and refuses (leaving everything in place to retry) if one failed
  — a token that references a path never written is worse than a delayed send. When the photos
  don't fit, the *whole* selection takes the upload representation rather than scattering one act
  across two.

  Because both representations stay in the composer, a selection **accumulates**: picking twice
  before sending builds one message. This matters most on iOS, where a pick is per-source — photos
  or files, never both at once — so a mixed message is necessarily two picks.

  The photo limit is a real behavioral contract, not a tuning knob: inlining a camera roll
  base64-encodes tens of megabytes into a single `/chat/send`, which is what
  `issues/closed/bugs/2026-07-30-many-photos-to-chat-fails-ios.md` reports failing client-side with no
  server-side trace. There is **no documented size ceiling** for a WKWebView script message — the
  failure is memory pressure, not a published limit — so "inline just under the cliff" is not
  implementable; keeping the inline payload categorically small is the only sound posture. A
  surface that raises or ignores it reintroduces the bug. A surface that applies it to *files*, or
  spends a photo slot on one, makes "attach a couple of documents" impossible — the regression
  `issues/closed/bugs/2026-09-06-add-files-cannot-attach-a-couple-of-files-inline.md` reports.

  A surface that instead hands a selection to the **bulk-upload batch** (§5.6) — as the native
  composer still does for a camera roll — MUST send the composer text as that batch's `note`,
  and folds the composer's already-inline photos into it so one act keeps one destination.

  An uploader that routes a selection this way MUST send the composer text as the batch's `note`
  (§5.6) — otherwise the batch is unintroduced and the agent asks what the files are instead of
  filing them.

---

## 9. Known open contract risks

Still-open items to carry into the Android plan and the sync process. Full analysis (severity,
reproduction, proposed fixes) is in `docs/plans/ios-companion-review-2026-07-17.md`.

- **S1 — hub presence-only wall bypass (CLOSED 2026-07).** `hasMobileAuthAttempt` checked only
  that a `Bearer` header or `?mobileToken=` was *present*, never valid, so any `Bearer x` bypassed
  the hub auth wall and cold-started the box. Replaced by `hasMobileAuth`, which verifies against
  the request's slug — affordable because the cookie path is pure HMAC. See
  `docs/implemented-plans/mobile-token-handshake.md`.
- **S2 — durable token in `?mobileToken=` URL (CLOSED 2026-07).** The carrier is gone: the token
  is header-only and the `bbx_mobile` cookie carries what the browser sends on its own. All three
  copies of `mobileTokenFromUrl` are deleted. See `docs/implemented-plans/mobile-token-handshake.md`.
- **S3 — unlocked device-store RMW + non-atomic write (RESOLVED).** Every device-store mutation
  (`resolveMobileTokenIdentity`'s `lastUsedAt` stamp, `redeemMobilePairingTicket`,
  `revokeMobileDevice`) now runs through the cross-process `file-lock.ts` primitive
  (`withDeviceStoreLock`) and lands via temp-file + fsync + atomic rename — the same pattern as
  `webapp/local-users.ts`. Cross-process matters here because `bbx hub` verifies a bearer (stamping
  `lastUsedAt`) before proxying to the per-box child, which verifies it again and can revoke it, so
  two processes genuinely race the file. Those functions are now `async`. See
  `test/core/mobile/pairing.store-concurrency.test.ts`.
- **Token in plaintext, not Keychain (OPEN, iOS I6).** `PairedBoxStore` writes `authToken` as
  plaintext JSON in Application Support.
- **Identity unified (CLOSED 2026-09-12).** The tRPC context now resolves a mobile request to the
  device's `createdBy` identity, so `user` is that person and `isOwner` is true only when they are
  the owner (§2.3). `POST /api/chat/send` had already closed the attribution half via
  `resolveMobileSender` (`test/webapp/routes/chat/helpers.mobile-sender.test.ts`); the context was the
  remaining piece.
- **APNs payload names no box (CLOSED 2026-09-26).** §5.10's payload carries `box`, the box
  slug, and the iOS tap opens on the paired box with that slug. A payload without `box` still opens
  on the selected box.
- **Duplicate deep-link handling (CLOSED 2026-10-17).** One inbox handler pairs, and the store
  skips a ticket it is redeeming or has redeemed (§1.1).
- **Token-lifecycle gaps.** Device tokens never expire (`MobileDevice` has no `expiresAt`); pending
  pairings live only in process memory (10-min TTL) and can be lost to a lazy 5-min box idle-stop
  mid-flow.
- **`mobileTokenFromUrl` duplicated 3×** — a security-relevant parser copied verbatim across
  `hub-server.ts` / `server-box-scope.ts` / `server-root/root-routes.ts`.
- **Benign field drifts.** Redeem `{boxSlug,label,deviceId,deviceLabel}` ignored by iOS; receipt
  `deduplicated` ignored by iOS; `User-Agent: BeeBox-iOS/0.1` never branched on server-side.
- **I8 — float WAV decoder compatibility (RESOLVED 2026-08-06).** Live calls with a 48 kHz mono
  Float32 WAV returned the expected speech from all OpenAI HQ variants and from Voxtral in both plain
  and diarized modes. See `issues/closed/bugs/2026-07-17-ios-hq-wav-float-format-needs-verify.md`.

---

## 10. Adding a platform

An Android (or any future) client implements **exactly the surfaces in §7** — same query params,
same JSON shapes, same channel names, same HTTP request/response shapes. The server side does not
branch on platform (no UA gating), so a conformant client needs no server changes for the surfaces
as specified.

**Where platform-specific glue lives.** How web→native `postMessage` is *transported* is platform
glue, not contract: on iOS it's `WKScriptMessageHandler` names registered on the
`userContentController`; on Android it's an `androidx.webkit` `WebMessageListener` (or a
`@JavascriptInterface`-annotated bridge object). This transport belongs in the **native-authored
startup script** the client injects — the same slot the iOS app uses to define
`beeboxNativeReceive` / `beeboxNativeShareLocation` and the queues. Keeping it there lets
the web-side JS stay platform-agnostic: web code reads/writes the queues and dispatches the
CustomEvents, blind to how the native side is wired.

**The return path is now platform-neutral (Track 0, landed 2026-07-17).** The web side posts
through `window.beeboxNativePost(channel, payload)` (§3.3) with a transitional fallback to the
legacy `webkit.messageHandlers` object form for pre-neutral iOS builds. A new platform therefore
defines `beeboxNativePost` in its own document-start script and routes however its WebView
delivers messages — the Android plan's shape is a single `{"channel", "payload"}` JSON-string
envelope through an `androidx.webkit` `WebMessageListener` object, plus an optional
`window.webkit.messageHandlers` compatibility façade so the shell also works against a box whose
web code predates Track 0 (see `docs/plans/android-companion-app.md` Track 0). Payloads on the
neutral path are strings; receipt and location-result payloads are JSON, the session href is raw.

---

## 11. Anchor manifest (tripwire input)

The machine-readable distillation of §7 — the small set of files on all three sides that
**are** the contract surface. It is the input to the two-hook tripwire (`bin/mobile-contract-check.ts`,
wired into `.husky/pre-commit` + `.husky/commit-msg`; mechanism 5 of
`docs/implemented-plans/mobile-parity-sync.md`): if a commit stages any file listed here but does **not** also
stage this document, the commit is blocked at `commit-msg` time unless its message carries a
`Contract-Unchanged: <reason>` trailer. Keep this list and the surface it guards in sync — adding a
contract surface means adding its file here in the same change.

Paths are **repo-relative** (from the monorepo root, so box files carry the `beebox/` prefix,
unlike the `beebox/`-relative anchors in §7). A trailing `/` marks a **directory prefix** —
every file beneath it counts as an anchor (fixtures are part of the contract). Blank lines and
`#` comments are ignored. The Android bridge/native-shell files (`android-app/…`) join this list
when `android-app/` exists — add them alongside their iOS counterparts at that point.

```anchors
# Web-side bridge, auth, and receipt surface
beebox/src/frontend/src/components/chat/native-post.ts
beebox/src/frontend/src/components/chat/everywhere/InteractiveChat/use-native-bridge.ts
beebox/src/frontend/src/components/chat/everywhere/InteractiveChat/native-emission.ts
beebox/src/frontend/src/components/chat/native-composer-command.ts
beebox/src/frontend/src/components/chat/native-command-bridge.ts
beebox/src/frontend/src/components/chat/everywhere/InteractiveChat/native-control-scan.ts
beebox/src/frontend/src/components/chat/native-control-point.ts
beebox/src/frontend/src/components/chat/everywhere/InteractiveChat/ui-scan-request-handler.ts
beebox/src/frontend/src/components/chat/native-last-audio-request.ts
beebox/src/frontend/src/components/chat/everywhere/InteractiveChat/native-speech-command.ts
beebox/src/frontend/src/components/chat/everywhere/InteractiveChat/use-native-composer-commands.ts
beebox/src/frontend/src/components/chat/everywhere/InteractiveChat/use-companion-selection.ts
beebox/src/frontend/src/lib/mobile-auth.ts
beebox/src/frontend/src/input/targets/receipts.ts

# Box server: pairing, mobile-token verification, native HTTP endpoints
beebox/src/core/mobile/pairing.ts
beebox/src/core/mobile/session.ts
beebox/src/core/mobile/request-auth.ts
beebox/src/webapp/mobile-cookie.ts
beebox/src/webapp/routes/pairing.ts
beebox/src/webapp/routes/chat/audio-routes.ts
beebox/src/webapp/routes/chat/last-audio-routes.ts
beebox/src/webapp/routes/chat/uploads.ts
beebox/src/webapp/routes/bulk-upload/register.ts
beebox/src/core/capture/staging-stream.ts
beebox/src/webapp/trpc/routers/debug-log.ts
beebox/src/webapp/trpc/routers/quick-chat.ts
beebox/src/core/chat/routing/quick-chat-record.ts
beebox/src/core/notification/apns-channel/payload.ts
beebox/src/core/notification/target.ts

# Shared Apple code: pairing link parser and redeem (used by ios-app/, and mac-app/ next)
apple-shared/Sources/BeeBoxShared/PairingLink.swift
apple-shared/Sources/BeeBoxShared/PairingRedeemer.swift

# iOS native shell: webview bridge, pairing model, paired-box storage
ios-app/BeeBox/Views/ChatWebView.swift
ios-app/BeeBox/Models/NativeComposerContract.swift
ios-app/BeeBox/Models/NativeControlRegistry.swift
ios-app/BeeBox/Services/SpeechDictation.swift
ios-app/BeeBox/Services/ScreenAwake.swift
ios-app/BeeBox/Storage/ComposerDraftStore.swift
ios-app/BeeBox/Services/ChatAPI.swift
ios-app/BeeBox/Services/QuickChatAPI.swift
ios-app/BeeBox/Models/QuickChatView.swift
ios-app/BeeBox/Storage/VoiceAudioRetentionStore.swift
ios-app/BeeBox/Models/PairedBox.swift
ios-app/BeeBox/Storage/PairedBoxStore.swift
ios-app/BeeBox/Services/LogForwarder.swift
ios-app/BeeBox/Services/PushRegistrar.swift
ios-app/BeeBox/Services/NotificationCenterDelegate.swift
ios-app/BeeBox/Models/NotificationTarget.swift
ios-app/BeeBox/BeeBoxAppDelegate.swift
ios-app/BeeBox/BeeBox.entitlements

# Shared golden fixtures — any fixture change is a contract change (directory prefix)
# Box-level quick capture acceptance and native mirrors (§5.12)
beebox/src/shared/quick-capture.ts
beebox/src/core/quick-capture/
beebox/src/webapp/routes/quick-capture/
beebox/src/webapp/trpc/routers/quick-capture.ts
ios-app/BeeBox/Storage/QuickCaptureStore.swift
ios-app/BeeBox/Storage/CaptureDestinationStore.swift
ios-app/BeeBox/Services/QuickCaptureAPI.swift
ios-app/BeeBox/Services/QuickCaptureUploadCoordinator.swift
ios-app/BeeBox/Services/VoiceNoteCoordinator.swift
ios-app/BeeBox/Intents/VoiceNoteIntents.swift

beebox/test/mobile-contract/
```

## Native box screen

The iOS app opens on a native box screen (`ios-app/BeeBox/Views/BoxScreenView.swift`) on a cold
launch, after 30 minutes or more in the background, or after the web content process ended in the
background; otherwise it returns to where it was. A notification tap, or pending chat messages
waiting in `PendingEmissionStore`, open the web app instead. The rule is
`ios-app/BeeBox/Models/RootSurface.swift` · `RootSurfaceRule`, driven by `RootView`.

The box screen mounts no web content. Its composer sends through `quickChat.submit` (§5.11) with a
new-thought draft stored apart from the chat draft. Its links (recent chats, "All chats", the
box's `nav.card` shortcuts, whose card refs arrive as `/views/<path>`) show the web app at a box-relative path through the same
`ChatWebView.NavigationRequest` a notification tap uses (§3.1). The web app returns to the box
screen through the navigation in §3.5. The web view, once created, stays mounted and hidden behind
the box screen. No emission version, native target type, or binding JSON changes for the box screen.

When the person's own Send, choice, or Retry on the showing box screen comes back `sent` with a
session id, the box screen opens that chat with the same `NavigationRequest` as its "Open chat"
button. Any other answer (`sent` without a session id, `needs-choice`, "Not delivered", "Waiting to
send") stays on the box screen, scrolls the row into view, and posts an accessibility announcement
of its status line. Outbox retries on the backoff or at launch, rows from `quickChat.home`, and
answers that land after the person left the box screen, switched boxes, or backgrounded the app
only update the rows. `ios-app/BeeBox/Storage/BoxScreenStore.swift` · `followUp` decides this;
tests in `BoxScreenStoreTests`. The web box screen does the same from its reducer's `followUp`
(`pages/box-screen/state.ts`).
