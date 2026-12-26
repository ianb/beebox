import Foundation
import SwiftUI
import UIKit
import WebKit

struct NativeChatEmission: Equatable, Identifiable {
    var binding: NativeSendBinding? = nil
    var bindingRevision: Int? = nil
    typealias Origin = NativeEmissionV2.Origin

    var id = UUID()
    var text: String
    var origin: Origin
    var diarized: Bool
    var hqText: Bool? = nil
    var hqService: String? = nil
    var hqFallback: Bool? = nil
    var images: [ChatImageAttachment]
    var files: [NativeEmissionFile] = []
    var selections: [NativeEmissionSelection] = []
}

/// `beeboxHqDictationState` (contract §4.4a). `diarized` is the box's HQ
/// service labelling speakers, which keeps the HQ pass on the server; a
/// payload from web that predates the field reads as not diarized. The
/// payload's `enabled` is ignored: every dictated message gets the HQ pass.
struct NativeHqDictationState: Equatable {
    var diarized: Bool
}

struct NativeEmissionReceipt: Equatable {
    enum Disposition: String {
        case sent
        case queued
        case rejected
    }

    var emissionID: NativeChatEmission.ID
    var disposition: Disposition
    var reason: String?
    var definitive: Bool?
}

struct NativeLocationShareRequest: Equatable, Identifiable {
    var id = UUID()
}

struct NativeLocationShareResult: Equatable {
    var requestID: NativeLocationShareRequest.ID
    var success: Bool
    var enabled: Bool?
    var message: String
}

/// A request to abandon the in-flight delivery attempt for these emissions so
/// the next `deliver` pass hands them to the page again. Identified so the
/// coordinator acts once per request instead of on every SwiftUI update.
struct NativeEmissionRedeliveryRequest: Equatable, Identifiable {
    var id = UUID()
    var emissionIDs: Set<NativeChatEmission.ID>
}

/// One press of the record button asking the page to stop speaking (contract
/// §4.9). Identified so the coordinator sends it once per press rather than on
/// every SwiftUI update.
struct NativeSpeechStopRequest: Equatable, Identifiable {
    var id = UUID()
}

struct NativeScreenshotRequest: Equatable, Identifiable {
    var id = UUID()
}

struct NativeScreenshotResult: Equatable {
    var requestID: NativeScreenshotRequest.ID
    var data: Data?
    var message: String?
}

enum NativeComposerCommandDelivery {
    case command(NativeComposerCommand)
    case rejection(NativeComposerCommandAcknowledgement)
}

/// The web-to-native script-message channels (contract §3.3). Registration and
/// routing both read this list, so a channel cannot be registered without passing
/// through the frame guard in `Coordinator.receiveBridgeMessage`.
enum NativeBridgeChannel: String, CaseIterable {
    case composerBinding = "beeboxComposerBinding"
    case session = "beeboxSession"
    case emissionReceipt = "beeboxEmissionReceipt"
    case locationResult = "beeboxLocationResult"
    case locationState = "beeboxLocationState"
    case hqDictationState = "beeboxHqDictationState"
    case speechPlaybackState = "beeboxSpeechPlaybackState"
    case responseState = "beeboxResponseState"
    case composerCommand = "beeboxComposerCommand"
    case lastAudioRequest = "beeboxLastAudioRequest"
    case callState = "beeboxCallState"
}

struct ChatWebView: UIViewRepresentable {
    enum Page: Equatable {
        case chat
        /// A box-relative path, such as a notification target's deep link
        /// (contract §5.10). Used to build a request; a webview created for
        /// `.chat` loads it in place so the bridge stays registered.
        case path(String)
    }

    /// One navigation of the chat webview to a box-relative path, requested by
    /// native code (a notification tap). The id makes a repeat tap on the same
    /// target a new request.
    struct NavigationRequest: Equatable, Identifiable {
        let id = UUID()
        var boxID: PairedBox.ID
        var path: String
    }

    enum NewWindowDestination: Equatable {
        case currentContext
        case browser
    }

    /// A navigation that failed, for the view to render. Before this the only
    /// record was `BoxLog.warn`, which `LogForwarder` sends TO THE BOX — the
    /// one place unreachable in exactly this failure — so an unreachable box
    /// showed a blank `WKWebView` and nothing else.
    struct NavigationFailure: Equatable, Identifiable {
        /// New for each failed attempt, so a retry names the failure it answers.
        let id = UUID()
        /// The `URLError` code, when the failure was one. -1 otherwise.
        var urlErrorCode: Int
        /// The status of a refused answer: something answered, but not the box.
        var httpStatus: Int? = nil
        var localizedDescription: String
    }

    var box: PairedBox
    var page: Page
    var pendingEmissions: [NativeChatEmission]
    var emissionRedeliveryRequest: NativeEmissionRedeliveryRequest?
    var locationShareRequest: NativeLocationShareRequest?
    var screenshotRequest: NativeScreenshotRequest?
    var speechStopRequest: NativeSpeechStopRequest?
    var navigationRequest: NavigationRequest?
    /// The failure the person, or the timer, asked to try again.
    var retriedFailureID: NavigationFailure.ID?
    /// Whether this web app is the surface on screen. Behind the native box
    /// screen it stays mounted but is not shown; the page hears this as
    /// `window.beeboxShellShown` and the `beebox:shell-shown` event.
    var shown: Bool
    var composerCommandAcknowledgements: [NativeComposerCommandAcknowledgement]
    var composerCommandResults: [NativeComposerCommandResult]
    var onComposerBinding: (NativeComposerBinding?) -> Void
    var onSessionChange: (String?) -> Void
    var onEmissionDeliveryAttempt: (NativeChatEmission.ID) -> Void
    var onEmissionReceipt: (NativeEmissionReceipt) -> Void
    var onLocationShareResult: (NativeLocationShareResult) -> Void
    var onLocationSharingStateChange: (Bool) -> Void
    var onHqDictationStateChange: (NativeHqDictationState) -> Void
    var onSpeechPlaybackStateChange: (Bool) -> Void
    var onResponseStateChange: (Bool) -> Void
    var onCallStateChange: (Bool) -> Void = { _ in }
    var onScreenshotResult: (NativeScreenshotResult) -> Void
    var onComposerCommand: (NativeComposerCommandDelivery) -> Void
    var onComposerCommandAcknowledgementDelivered: (String) -> Void
    var onComposerCommandResultDelivered: (String) -> Void
    var onLastAudioRequest: (NativeLastAudioRequest) -> Void
    var onSpeechStopRequestSettled: (NativeSpeechStopRequest.ID) -> Void
    var onNavigationFailure: (NavigationFailure?) -> Void
    var onNavigationRequestLoaded: (NavigationRequest.ID) -> Void
    /// The web app navigated to `/<box>/box`; the native box screen answers it.
    var onOpenBoxScreen: () -> Void
    /// The web content process ended. The view reloads itself; the launch rule
    /// needs to know.
    var onWebContentTerminated: () -> Void

    init(
        box: PairedBox,
        page: Page = .chat,
        pendingEmissions: [NativeChatEmission] = [],
        emissionRedeliveryRequest: NativeEmissionRedeliveryRequest? = nil,
        locationShareRequest: NativeLocationShareRequest? = nil,
        screenshotRequest: NativeScreenshotRequest? = nil,
        speechStopRequest: NativeSpeechStopRequest? = nil,
        navigationRequest: NavigationRequest? = nil,
        retriedFailureID: NavigationFailure.ID? = nil,
        shown: Bool = true,
        composerCommandAcknowledgements: [NativeComposerCommandAcknowledgement] = [],
        composerCommandResults: [NativeComposerCommandResult] = [],
        onComposerBinding: @escaping (NativeComposerBinding?) -> Void = { _ in },
        onSessionChange: @escaping (String?) -> Void = { _ in },
        onEmissionDeliveryAttempt: @escaping (NativeChatEmission.ID) -> Void = { _ in },
        onEmissionReceipt: @escaping (NativeEmissionReceipt) -> Void = { _ in },
        onLocationShareResult: @escaping (NativeLocationShareResult) -> Void = { _ in },
        onLocationSharingStateChange: @escaping (Bool) -> Void = { _ in },
        onHqDictationStateChange: @escaping (NativeHqDictationState) -> Void = { _ in },
        onSpeechPlaybackStateChange: @escaping (Bool) -> Void = { _ in },
        onResponseStateChange: @escaping (Bool) -> Void = { _ in },
        onCallStateChange: @escaping (Bool) -> Void = { _ in },
        onScreenshotResult: @escaping (NativeScreenshotResult) -> Void = { _ in },
        onComposerCommand: @escaping (NativeComposerCommandDelivery) -> Void = { _ in },
        onComposerCommandAcknowledgementDelivered: @escaping (String) -> Void = { _ in },
        onComposerCommandResultDelivered: @escaping (String) -> Void = { _ in },
        onLastAudioRequest: @escaping (NativeLastAudioRequest) -> Void = { _ in },
        onSpeechStopRequestSettled: @escaping (NativeSpeechStopRequest.ID) -> Void = { _ in },
        onNavigationFailure: @escaping (NavigationFailure?) -> Void = { _ in },
        onNavigationRequestLoaded: @escaping (NavigationRequest.ID) -> Void = { _ in },
        onOpenBoxScreen: @escaping () -> Void = {},
        onWebContentTerminated: @escaping () -> Void = {}
    ) {
        self.box = box
        self.page = page
        self.pendingEmissions = pendingEmissions
        self.emissionRedeliveryRequest = emissionRedeliveryRequest
        self.locationShareRequest = locationShareRequest
        self.screenshotRequest = screenshotRequest
        self.speechStopRequest = speechStopRequest
        self.navigationRequest = navigationRequest
        self.retriedFailureID = retriedFailureID
        self.shown = shown
        self.composerCommandAcknowledgements = composerCommandAcknowledgements
        self.composerCommandResults = composerCommandResults
        self.onComposerBinding = onComposerBinding
        self.onSessionChange = onSessionChange
        self.onEmissionDeliveryAttempt = onEmissionDeliveryAttempt
        self.onEmissionReceipt = onEmissionReceipt
        self.onLocationShareResult = onLocationShareResult
        self.onLocationSharingStateChange = onLocationSharingStateChange
        self.onHqDictationStateChange = onHqDictationStateChange
        self.onSpeechPlaybackStateChange = onSpeechPlaybackStateChange
        self.onResponseStateChange = onResponseStateChange
        self.onCallStateChange = onCallStateChange
        self.onScreenshotResult = onScreenshotResult
        self.onComposerCommand = onComposerCommand
        self.onComposerCommandAcknowledgementDelivered = onComposerCommandAcknowledgementDelivered
        self.onComposerCommandResultDelivered = onComposerCommandResultDelivered
        self.onLastAudioRequest = onLastAudioRequest
        self.onSpeechStopRequestSettled = onSpeechStopRequestSettled
        self.onNavigationFailure = onNavigationFailure
        self.onNavigationRequestLoaded = onNavigationRequestLoaded
        self.onOpenBoxScreen = onOpenBoxScreen
        self.onWebContentTerminated = onWebContentTerminated
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = Self.makeConfiguration()
        if page == .chat {
            for channel in NativeBridgeChannel.allCases {
                configuration.userContentController.add(context.coordinator, name: channel.rawValue)
            }
        }
        if let script = startupScript() {
            configuration.userContentController.addUserScript(script)
        }

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        if loadNavigationRequest(into: webView, coordinator: context.coordinator) == false {
            webView.load(request())
        }
        return webView
    }

    static func makeConfiguration() -> WKWebViewConfiguration {
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        return configuration
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        context.coordinator.onComposerBinding = onComposerBinding
        context.coordinator.onSessionChange = onSessionChange
        context.coordinator.onEmissionDeliveryAttempt = onEmissionDeliveryAttempt
        context.coordinator.onEmissionReceipt = onEmissionReceipt
        context.coordinator.onLocationShareResult = onLocationShareResult
        context.coordinator.onLocationSharingStateChange = onLocationSharingStateChange
        context.coordinator.onHqDictationStateChange = onHqDictationStateChange
        context.coordinator.onSpeechPlaybackStateChange = onSpeechPlaybackStateChange
        context.coordinator.onResponseStateChange = onResponseStateChange
        context.coordinator.onCallStateChange = onCallStateChange
        context.coordinator.onScreenshotResult = onScreenshotResult
        context.coordinator.onComposerCommand = onComposerCommand
        context.coordinator.onComposerCommandAcknowledgementDelivered = onComposerCommandAcknowledgementDelivered
        context.coordinator.onComposerCommandResultDelivered = onComposerCommandResultDelivered
        context.coordinator.onLastAudioRequest = onLastAudioRequest
        context.coordinator.onSpeechStopRequestSettled = onSpeechStopRequestSettled
        context.coordinator.onNavigationFailure = onNavigationFailure
        context.coordinator.onOpenBoxScreen = onOpenBoxScreen
        context.coordinator.onWebContentTerminated = onWebContentTerminated
        context.coordinator.boxID = box.id
        context.coordinator.boxBaseURL = box.baseURL
        context.coordinator.allowedOrigin = Self.origin(from: box.baseURL)
        context.coordinator.pendingEmissions = pendingEmissions
        context.coordinator.emissionRedeliveryRequest = emissionRedeliveryRequest
        context.coordinator.locationShareRequest = locationShareRequest
        context.coordinator.screenshotRequest = screenshotRequest
        context.coordinator.speechStopRequest = speechStopRequest
        context.coordinator.composerCommandAcknowledgements = composerCommandAcknowledgements
        context.coordinator.composerCommandResults = composerCommandResults
        context.coordinator.shown = shown
        if loadNavigationRequest(into: webView, coordinator: context.coordinator) == false {
            if let failed = context.coordinator.takeFailure(retriedFailureID) {
                webView.load(Self.retryRequest(for: box, failedURL: failed.url))
            } else if webView.url == nil, context.coordinator.failure == nil {
                // After a failure only a retry loads again; a view update does not.
                webView.load(request())
            }
        }
        context.coordinator.abandonRequestedInflightEmissions()
        context.coordinator.deliver(pendingEmissions, to: webView)
        context.coordinator.deliverLocationRequest(to: webView)
        context.coordinator.captureScreenshot(from: webView)
        context.coordinator.deliverComposerCommandAcknowledgements(to: webView)
        context.coordinator.deliverComposerCommandResults(to: webView)
        context.coordinator.deliverSpeechStopRequest(to: webView)
        context.coordinator.deliverShown(to: webView)
    }

    static func dismantleUIView(_ webView: WKWebView, coordinator: Coordinator) {
        coordinator.setCallAudio(false)
        coordinator.onCallStateChange(false)
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(
            boxID: box.id,
            allowedOrigin: Self.origin(from: box.baseURL),
            boxBaseURL: box.baseURL,
            onComposerBinding: onComposerBinding,
            onSessionChange: onSessionChange,
            onEmissionDeliveryAttempt: onEmissionDeliveryAttempt,
            onEmissionReceipt: onEmissionReceipt,
            onLocationShareResult: onLocationShareResult,
            onLocationSharingStateChange: onLocationSharingStateChange,
            onHqDictationStateChange: onHqDictationStateChange,
            onSpeechPlaybackStateChange: onSpeechPlaybackStateChange,
            onResponseStateChange: onResponseStateChange,
            onCallStateChange: onCallStateChange,
            onScreenshotResult: onScreenshotResult,
            onComposerCommand: onComposerCommand,
            onComposerCommandAcknowledgementDelivered: onComposerCommandAcknowledgementDelivered,
            onComposerCommandResultDelivered: onComposerCommandResultDelivered,
            onLastAudioRequest: onLastAudioRequest,
            onSpeechStopRequestSettled: onSpeechStopRequestSettled,
            onNavigationFailure: onNavigationFailure,
            onOpenBoxScreen: onOpenBoxScreen,
            onWebContentTerminated: onWebContentTerminated
        )
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler, WKUIDelegate {
        var boxID: PairedBox.ID
        var allowedOrigin: String?
        /// The box's own URL, prefix included, for recognizing `/<box>/box`.
        var boxBaseURL: URL?
        var onComposerBinding: (NativeComposerBinding?) -> Void
    var onSessionChange: (String?) -> Void
        var onEmissionDeliveryAttempt: (NativeChatEmission.ID) -> Void
        var onEmissionReceipt: (NativeEmissionReceipt) -> Void
        var onLocationShareResult: (NativeLocationShareResult) -> Void
        var onLocationSharingStateChange: (Bool) -> Void
        var onHqDictationStateChange: (NativeHqDictationState) -> Void
        var onSpeechPlaybackStateChange: (Bool) -> Void
        var onResponseStateChange: (Bool) -> Void
        var onCallStateChange: (Bool) -> Void
        /// Takes or releases the call audio role; injected so tests do not
        /// touch `AVAudioSession`.
        var setCallAudio: (Bool) -> Void
        var onScreenshotResult: (NativeScreenshotResult) -> Void
        var onComposerCommand: (NativeComposerCommandDelivery) -> Void
        var onComposerCommandAcknowledgementDelivered: (String) -> Void
        var onComposerCommandResultDelivered: (String) -> Void
        var onLastAudioRequest: (NativeLastAudioRequest) -> Void
        var onSpeechStopRequestSettled: (NativeSpeechStopRequest.ID) -> Void
        var onNavigationFailure: (NavigationFailure?) -> Void
        var onOpenBoxScreen: () -> Void
        var onWebContentTerminated: () -> Void
        var pendingEmissions: [NativeChatEmission] = []
        var emissionRedeliveryRequest: NativeEmissionRedeliveryRequest?
        var locationShareRequest: NativeLocationShareRequest?
        var screenshotRequest: NativeScreenshotRequest?
        var speechStopRequest: NativeSpeechStopRequest?
        var composerCommandAcknowledgements: [NativeComposerCommandAcknowledgement] = []
        var composerCommandResults: [NativeComposerCommandResult] = []
        var shown = true
        /// What the current document was last told about `shown`; nil for a
        /// new document.
        private var deliveredShown: Bool?
        /// The delivery attempt currently in flight for each emission ID, keyed
        /// by ID and valued by the attempt's generation. Redelivery abandons an
        /// attempt and starts a new one under the SAME emission ID, so an ID
        /// alone cannot tell the abandoned attempt's late callback apart from
        /// the live one — see `deliver`.
        private var inflightEmissionGenerations: [NativeChatEmission.ID: Int] = [:]
        /// Monotonic across every emission; only equality against the stored
        /// generation is ever asked, so one counter is enough.
        private var lastEmissionGeneration = 0
        var composerBindingNegotiated = false
        var handledNavigationRequestID: NavigationRequest.ID?
        private var handledRedeliveryRequestID: NativeEmissionRedeliveryRequest.ID?
        private var inflightLocationRequestID: NativeLocationShareRequest.ID?
        private var locationRequestTimeout: DispatchWorkItem?
        private var inflightScreenshotRequestID: NativeScreenshotRequest.ID?
        private var inflightSpeechStopRequestID: NativeSpeechStopRequest.ID?
        private var inflightComposerCommandAcknowledgementIDs = Set<String>()
        private var inflightComposerCommandResultIDs = Set<String>()
        private var pageLoaded: Bool
        /// The failed attempt on screen, and the address it was for. Nil from
        /// the start of the next navigation.
        private(set) var failure: (id: NavigationFailure.ID, url: URL?)?
        /// One log line per transition into navigation failure; cleared by the
        /// next successful load.
        private var navigationFailureLogged = false
        /// Start is latched through offline retries and cleared only by a
        /// successful load, matching the failure latch below.
        private var navigationStartLogged = false
        private var refusedBridgeMessages = Set<String>()
        private let evaluateEmission: ((String, @escaping (Error?) -> Void) -> Void)?
        private let openExternalURL: (URL) -> Void
        private let loadInCurrentContext: (WKWebView, URLRequest) -> Void

        init(
            boxID: PairedBox.ID,
            allowedOrigin: String?,
            boxBaseURL: URL? = nil,
            onComposerBinding: @escaping (NativeComposerBinding?) -> Void = { _ in },
        onSessionChange: @escaping (String?) -> Void,
            onEmissionDeliveryAttempt: @escaping (NativeChatEmission.ID) -> Void,
            onEmissionReceipt: @escaping (NativeEmissionReceipt) -> Void,
            onLocationShareResult: @escaping (NativeLocationShareResult) -> Void,
            onLocationSharingStateChange: @escaping (Bool) -> Void,
            onHqDictationStateChange: @escaping (NativeHqDictationState) -> Void = { _ in },
            onSpeechPlaybackStateChange: @escaping (Bool) -> Void,
            onResponseStateChange: @escaping (Bool) -> Void,
            onCallStateChange: @escaping (Bool) -> Void = { _ in },
            setCallAudio: @escaping (Bool) -> Void = { SystemAudioSession().setCallActive($0) },
            onScreenshotResult: @escaping (NativeScreenshotResult) -> Void,
            onComposerCommand: @escaping (NativeComposerCommandDelivery) -> Void,
            onComposerCommandAcknowledgementDelivered: @escaping (String) -> Void,
            onComposerCommandResultDelivered: @escaping (String) -> Void = { _ in },
            onLastAudioRequest: @escaping (NativeLastAudioRequest) -> Void = { _ in },
            onSpeechStopRequestSettled: @escaping (NativeSpeechStopRequest.ID) -> Void = { _ in },
            onNavigationFailure: @escaping (NavigationFailure?) -> Void = { _ in },
            onOpenBoxScreen: @escaping () -> Void = {},
            onWebContentTerminated: @escaping () -> Void = {},
            pageLoaded: Bool = false,
            evaluateEmission: ((String, @escaping (Error?) -> Void) -> Void)? = nil,
            openExternalURL: @escaping (URL) -> Void = { UIApplication.shared.open($0) },
            loadInCurrentContext: @escaping (WKWebView, URLRequest) -> Void = { webView, request in
                webView.load(request)
            }
        ) {
            self.boxID = boxID
            self.allowedOrigin = allowedOrigin
            self.boxBaseURL = boxBaseURL
            self.onComposerBinding = onComposerBinding
        self.onSessionChange = onSessionChange
            self.onEmissionDeliveryAttempt = onEmissionDeliveryAttempt
            self.onEmissionReceipt = onEmissionReceipt
            self.onLocationShareResult = onLocationShareResult
            self.onLocationSharingStateChange = onLocationSharingStateChange
            self.onHqDictationStateChange = onHqDictationStateChange
            self.onSpeechPlaybackStateChange = onSpeechPlaybackStateChange
            self.onResponseStateChange = onResponseStateChange
            self.onCallStateChange = onCallStateChange
            self.setCallAudio = setCallAudio
            self.onScreenshotResult = onScreenshotResult
            self.onComposerCommand = onComposerCommand
            self.onComposerCommandAcknowledgementDelivered = onComposerCommandAcknowledgementDelivered
            self.onComposerCommandResultDelivered = onComposerCommandResultDelivered
            self.onLastAudioRequest = onLastAudioRequest
            self.onSpeechStopRequestSettled = onSpeechStopRequestSettled
            self.onNavigationFailure = onNavigationFailure
            self.onOpenBoxScreen = onOpenBoxScreen
            self.onWebContentTerminated = onWebContentTerminated
            self.pageLoaded = pageLoaded
            self.evaluateEmission = evaluateEmission
            self.openExternalURL = openExternalURL
            self.loadInCurrentContext = loadInCurrentContext
        }

        func webView(
            _ webView: WKWebView,
            requestMediaCapturePermissionFor origin: WKSecurityOrigin,
            initiatedByFrame frame: WKFrameInfo,
            type: WKMediaCaptureType,
            decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void
        ) {
            decisionHandler(ChatWebView.mediaCaptureDecision(
                frameOrigin: ChatWebView.origin(from: origin),
                isMainFrame: frame.isMainFrame,
                allowedOrigin: allowedOrigin
            ))
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            pageLoaded = true
            navigationFailureLogged = false
            onNavigationFailure(nil)
            navigationStartLogged = false
            BoxLog.info("chat navigation finished", category: .webview, targetBoxID: boxID)
            onSessionChange(ChatWebView.visibleSessionID(from: webView.url))
            deliver(pendingEmissions, to: webView)
            deliverLocationRequest(to: webView)
            captureScreenshot(from: webView)
            deliverComposerCommandAcknowledgements(to: webView)
            deliverComposerCommandResults(to: webView)
            deliverShown(to: webView)
        }

        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            pageLoaded = false
            failure = nil
            composerBindingNegotiated = false
            onComposerBinding(nil)
            if navigationStartLogged == false {
                navigationStartLogged = true
                BoxLog.info("chat navigation started", category: .webview, targetBoxID: boxID)
            }
            inflightLocationRequestID = nil
            locationRequestTimeout?.cancel()
            locationRequestTimeout = nil
            inflightScreenshotRequestID = nil
            // A barge-in is aimed at the utterance a specific document is
            // playing. The replacement document is not playing it, so the
            // request is abandoned rather than re-armed — stopping speech the
            // new page just started is worse than the press already being
            // honored natively (the microphone opened on the press).
            inflightSpeechStopRequestID = nil
            if let request = speechStopRequest {
                speechStopRequest = nil
                onSpeechStopRequestSettled(request.id)
            }
            inflightComposerCommandAcknowledgementIDs.removeAll()
            inflightComposerCommandResultIDs.removeAll()
        }

        func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
            // The old document can still deliver a real receipt while a
            // provisional navigation is pending. Only clear its inflight IDs
            // once the replacement document commits; didFinish then redelivers
            // the same persisted IDs into the new page.
            inflightEmissionGenerations.removeAll()
            refusedBridgeMessages.removeAll()
            deliveredShown = nil
        }

        /// Tell the page whether it is on screen (chat presence,
        /// beebox/docs/chat-presence.md). Sent once per change and once per
        /// loaded document.
        func deliverShown(to webView: WKWebView) {
            guard pageLoaded, deliveredShown != shown else {
                return
            }
            deliveredShown = shown
            let script = "window.beeboxShellShown=\(shown);window.dispatchEvent(new Event('beebox:shell-shown'));"
            webView.evaluateJavaScript(script) { [weak self] _, error in
                guard let self, let error else {
                    return
                }
                self.deliveredShown = nil
                BoxLog.warn(
                    "shell-shown was not delivered: \(error.localizedDescription)",
                    category: .webview,
                    targetBoxID: self.boxID
                )
            }
        }

        func webView(
            _ webView: WKWebView,
            didFailProvisionalNavigation navigation: WKNavigation!,
            withError error: Error
        ) {
            noteNavigationFailure("provisional", error: error)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            noteNavigationFailure("committed", error: error)
        }

        private func noteNavigationFailure(_ stage: String, error: Error) {
            // A newer load replaced this one and reports its own result, or
            // `responsePolicy` refused the answer and reported it already.
            guard (error as? URLError)?.code != .cancelled, failure == nil else {
                return
            }
            report(
                NavigationFailure(
                    urlErrorCode: (error as? URLError)?.code.rawValue ?? -1,
                    localizedDescription: error.localizedDescription
                ),
                url: (error as? URLError)?.failingURL,
                stage: stage
            )
        }

        /// Every failed attempt reaches the view, which offers the next retry.
        /// The log gets the TRANSITION into failure only: a phone that keeps
        /// retrying must not fill the box's debug log with the same line.
        private func report(_ failure: NavigationFailure, url: URL?, stage: String) {
            self.failure = (failure.id, url)
            // Tell the VIEW, not only the box: `BoxLog` is forwarded over the
            // network, so in the failure this exists for it goes nowhere.
            onNavigationFailure(failure)
            guard navigationFailureLogged == false else {
                return
            }
            navigationFailureLogged = true
            BoxLog.warn(
                "chat navigation failed stage=\(stage) urlError=\(failure.urlErrorCode)"
                    + " httpStatus=\(failure.httpStatus.map(String.init) ?? "none"): \(failure.localizedDescription)",
                category: .webview
            )
        }

        /// A new load starts, so a retry of the old one no longer applies.
        func clearFailure() {
            failure = nil
        }

        /// The failure `id` names, once. Nil when it is not the one on screen:
        /// already retried, or a newer navigation has started.
        func takeFailure(_ id: NavigationFailure.ID?) -> (id: NavigationFailure.ID, url: URL?)? {
            guard let failure, failure.id == id else {
                return nil
            }
            self.failure = nil
            return failure
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationResponse: WKNavigationResponse,
            decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
        ) {
            guard navigationResponse.isForMainFrame, let response = navigationResponse.response as? HTTPURLResponse else {
                decisionHandler(.allow)
                return
            }
            decisionHandler(responsePolicy(for: response))
        }

        /// A page answer saying the box cannot be served becomes a failure with
        /// a retry. WebKit counts such an answer as a finished load.
        func responsePolicy(for response: HTTPURLResponse) -> WKNavigationResponsePolicy {
            guard ChatWebView.isBoxUnavailable(response) else {
                return .allow
            }
            report(
                NavigationFailure(
                    urlErrorCode: -1,
                    httpStatus: response.statusCode,
                    localizedDescription: "HTTP status \(response.statusCode)"
                ),
                url: response.url,
                stage: "response"
            )
            return .cancel
        }

        /// The web content process died — the transcript, its session state, and
        /// every pending native emission went with it. Nothing else in the app
        /// can see this.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            BoxLog.error(
                "web content process terminated pendingEmissions=\(pendingEmissions.count)"
                    + " inflight=\(inflightEmissionGenerations.count)",
                category: .webview
            )
            pageLoaded = false
            composerBindingNegotiated = false
            onComposerBinding(nil)
            inflightEmissionGenerations.removeAll()
            webView.reload()
            setCallAudio(false)
            onCallStateChange(false)
            onWebContentTerminated()
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            if navigationAction.targetFrame == nil {
                decisionHandler(.allow)
                return
            }
            guard navigationAction.targetFrame?.isMainFrame != false, let url = navigationAction.request.url else {
                decisionHandler(.allow)
                return
            }
            decisionHandler(mainFramePolicy(for: url))
        }

        /// A main-frame navigation: the box screen is answered natively, the
        /// box's own origin loads here, and anything else opens outside.
        func mainFramePolicy(for url: URL) -> WKNavigationActionPolicy {
            // Before the same-origin allow: the box screen is same-origin.
            if let boxBaseURL, ChatWebView.isBoxScreenURL(url, boxBaseURL: boxBaseURL) {
                BoxLog.info("web navigation to the box screen answered natively", category: .webview, targetBoxID: boxID)
                onOpenBoxScreen()
                return .cancel
            }
            if ChatWebView.origin(from: url) == allowedOrigin || url.scheme == "about" {
                return .allow
            }
            openExternalURL(url)
            return .cancel
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            guard navigationAction.targetFrame == nil, let url = navigationAction.request.url else {
                return nil
            }
            handleNewWindowRequest(navigationAction.request, url: url, in: webView)
            return nil
        }

        func handleNewWindowRequest(_ request: URLRequest, url: URL, in webView: WKWebView) {
            switch ChatWebView.newWindowDestination(for: url, allowedOrigin: allowedOrigin) {
            case .currentContext:
                loadInCurrentContext(webView, request)
            case .browser:
                openExternalURL(url)
            }
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            receiveBridgeMessage(
                name: message.name,
                isMainFrame: message.frameInfo.isMainFrame,
                frameOrigin: ChatWebView.origin(from: message.frameInfo.securityOrigin),
                body: message.body,
                webView: message.webView
            )
        }

        /// The routing behind `userContentController`, apart from `WKScriptMessage`,
        /// which a test cannot construct.
        ///
        /// WebKit exposes `window.webkit.messageHandlers` to every frame, and
        /// `forMainFrameOnly` on the startup script does not change that, so a
        /// subframe can post on any channel. Only the box's own main frame may
        /// drive native (contract §3.3).
        func receiveBridgeMessage(
            name: String,
            isMainFrame: Bool,
            frameOrigin: String?,
            body: Any,
            webView: WKWebView?
        ) {
            guard let channel = NativeBridgeChannel(rawValue: name) else {
                return
            }
            guard isMainFrame, let allowedOrigin, frameOrigin == allowedOrigin else {
                noteRefusedBridgeMessage(channel, isMainFrame: isMainFrame)
                return
            }
            switch channel {
            case .composerBinding:
                receiveComposerBinding(body, webView: webView)
            case .session:
                receiveSession(body)
            case .emissionReceipt:
                receiveEmissionReceipt(body)
            case .locationResult:
                receiveLocationResult(body)
            case .locationState:
                receiveLocationState(body)
            case .hqDictationState:
                receiveHqDictationState(body)
            case .speechPlaybackState:
                receiveSpeechPlaybackState(body)
            case .responseState:
                receiveResponseState(body)
            case .composerCommand:
                receiveComposerCommand(body)
            case .lastAudioRequest:
                receiveLastAudioRequest(body)
            case .callState:
                receiveCallState(body)
            }
        }

        /// One line per channel and frame kind per document, because the sender
        /// is a page that can post in a loop.
        private func noteRefusedBridgeMessage(_ channel: NativeBridgeChannel, isMainFrame: Bool) {
            let frame = isMainFrame ? "mainFrame" : "subframe"
            guard refusedBridgeMessages.insert("\(channel.rawValue) \(frame)").inserted else {
                return
            }
            BoxLog.warn(
                "bridge message refused channel=\(channel.rawValue) frame=\(frame)",
                category: .webview,
                targetBoxID: boxID
            )
        }

        private func receiveComposerBinding(_ body: Any, webView: WKWebView?) {
            guard let payload = ChatWebView.dictionaryPayload(from: body),
                  let data = try? JSONSerialization.data(withJSONObject: payload),
                  let binding = try? JSONDecoder().decode(NativeComposerBinding.self, from: data),
                  binding.isValid else { return }
            composerBindingNegotiated = true
            onComposerBinding(binding)
            webView?.evaluateJavaScript("window.beeboxComposerBindingVersion=1; window.dispatchEvent(new Event('beebox:composer-binding-ready'));")
        }

        private func receiveSession(_ body: Any) {
            guard let urlString = body as? String,
                  let url = URL(string: urlString),
                  ChatWebView.origin(from: url) == allowedOrigin else { return }
            onSessionChange(ChatWebView.visibleSessionID(from: url))
        }

        /// Drop the in-flight attempt for the requested emissions so the next
        /// `deliver` pass hands them to the page again. A receipt that arrives
        /// late from the abandoned attempt is dropped by the inflight guard in
        /// `receiveEmissionReceipt`; the fresh attempt re-asks the box, whose
        /// claim registry answers the repeated emission ID idempotently. A late
        /// evaluate FAILURE from the abandoned attempt is dropped by the
        /// generation guard in `deliver`.
        func abandonRequestedInflightEmissions() {
            guard
                let request = emissionRedeliveryRequest,
                request.id != handledRedeliveryRequestID
            else {
                return
            }
            handledRedeliveryRequestID = request.id
            for emissionID in request.emissionIDs {
                inflightEmissionGenerations.removeValue(forKey: emissionID)
            }
        }

        func deliver(_ emissions: [NativeChatEmission], to webView: WKWebView) {
            guard pageLoaded else {
                return
            }
            for emission in emissions where inflightEmissionGenerations[emission.id] == nil {
                guard emission.binding == nil || composerBindingNegotiated else { continue }
                guard let detail = Self.javascriptDetail(for: emission) else {
                    continue
                }
                onEmissionDeliveryAttempt(emission.id)
                lastEmissionGeneration += 1
                let generation = lastEmissionGeneration
                inflightEmissionGenerations[emission.id] = generation
                let script = "window.beeboxNativeReceive(\(detail));"
                evaluate(script, in: webView) { [weak self] error in
                    guard error != nil else {
                        return
                    }
                    guard let self else {
                        return
                    }
                    // This failure is a fact about THIS evaluate call, not about
                    // the emission: it says the script never reached the page.
                    // Redelivery (or a navigation) can have abandoned this
                    // attempt and started another under the same ID, and that
                    // one may already be sending or sent — rejecting it here
                    // would show the user a failure that did not happen.
                    guard self.inflightEmissionGenerations[emission.id] == generation else {
                        BoxLog.info(
                            "abandoned emission delivery error ignored generation=\(generation)"
                                + " current=\(self.inflightEmissionGenerations[emission.id].map(String.init) ?? "none")",
                            category: .webview,
                            targetBoxID: self.boxID
                        )
                        return
                    }
                    self.finishInflightEmission(emission.id)
                    self.onEmissionReceipt(NativeEmissionReceipt(
                        emissionID: emission.id,
                        disposition: .rejected,
                        reason: "The chat page could not receive the message."
                    ))
                }
            }
        }

        /// Receipts are matched by emission ID only, deliberately — they carry
        /// no generation and do not need one. A receipt is the box's answer
        /// about the EMISSION (its claim registry answers a repeated ID
        /// idempotently), so whichever attempt provoked it, it settles the
        /// emission truthfully. The two orderings both come out right: a late
        /// receipt from an abandoned attempt that lands before the next
        /// delivery finds no inflight entry and is dropped, and the box answers
        /// the fresh attempt again; one that lands after settles the current
        /// attempt, which is the same emission and the same answer.
        func receiveEmissionReceipt(_ body: Any) {
            guard
                let payload = ChatWebView.dictionaryPayload(from: body),
                let idString = payload["emissionId"] as? String,
                let emissionID = UUID(uuidString: idString),
                let dispositionString = payload["disposition"] as? String,
                let disposition = NativeEmissionReceipt.Disposition(rawValue: dispositionString),
                inflightEmissionGenerations[emissionID] != nil
            else {
                return
            }
            finishInflightEmission(emissionID)
            onEmissionReceipt(NativeEmissionReceipt(
                emissionID: emissionID,
                disposition: disposition,
                reason: payload["reason"] as? String,
                definitive: payload["definitive"] as? Bool
            ))
        }

        private func evaluate(
            _ script: String,
            in webView: WKWebView,
            completion: @escaping (Error?) -> Void
        ) {
            if let evaluateEmission {
                evaluateEmission(script, completion)
                return
            }
            webView.evaluateJavaScript(script) { _, error in
                completion(error)
            }
        }

        private func finishInflightEmission(_ emissionID: NativeChatEmission.ID) {
            inflightEmissionGenerations.removeValue(forKey: emissionID)
        }

        func deliverLocationRequest(to webView: WKWebView) {
            guard
                pageLoaded,
                let request = locationShareRequest,
                request.id != inflightLocationRequestID
            else {
                return
            }
            inflightLocationRequestID = request.id
            startLocationRequestTimeout(for: request.id)
            let script = "window.beeboxNativeShareLocation(\"\(request.id.uuidString)\", \"toggle\");"
            webView.evaluateJavaScript(script) { [weak self] _, error in
                guard error != nil else {
                    return
                }
                self?.inflightLocationRequestID = nil
                self?.locationRequestTimeout?.cancel()
                self?.locationRequestTimeout = nil
                self?.onLocationShareResult(NativeLocationShareResult(
                    requestID: request.id,
                    success: false,
                    enabled: nil,
                    message: "The chat page could not request location."
                ))
            }
        }

        private func receiveLocationResult(_ body: Any) {
            guard
                let payload = ChatWebView.dictionaryPayload(from: body),
                let idString = payload["id"] as? String,
                let requestID = UUID(uuidString: idString),
                requestID == inflightLocationRequestID,
                let success = payload["success"] as? Bool,
                let enabled = payload["enabled"] as? Bool,
                let message = payload["message"] as? String
            else {
                return
            }
            inflightLocationRequestID = nil
            locationRequestTimeout?.cancel()
            locationRequestTimeout = nil
            onLocationShareResult(NativeLocationShareResult(
                requestID: requestID,
                success: success,
                enabled: enabled,
                message: message
            ))
        }

        private func receiveLocationState(_ body: Any) {
            guard let enabled = ChatWebView.locationSharingEnabled(from: body) else {
                return
            }
            onLocationSharingStateChange(enabled)
        }

        private func receiveHqDictationState(_ body: Any) {
            guard let state = ChatWebView.hqDictationState(from: body) else {
                return
            }
            onHqDictationStateChange(state)
        }

        private func receiveSpeechPlaybackState(_ body: Any) {
            guard let playing = ChatWebView.speechPlaybackActive(from: body) else {
                return
            }
            onSpeechPlaybackStateChange(playing)
        }

        private func receiveCallState(_ body: Any) {
            guard let active = ChatWebView.callActive(from: body) else {
                return
            }
            setCallAudio(active)
            onCallStateChange(active)
        }

        private func receiveResponseState(_ body: Any) {
            guard let active = ChatWebView.responseActive(from: body) else {
                return
            }
            onResponseStateChange(active)
        }

        private func startLocationRequestTimeout(for requestID: NativeLocationShareRequest.ID) {
            let timeout = DispatchWorkItem { [weak self] in
                guard let self, self.inflightLocationRequestID == requestID else {
                    return
                }
                self.inflightLocationRequestID = nil
                self.locationRequestTimeout = nil
                self.onLocationShareResult(NativeLocationShareResult(
                    requestID: requestID,
                    success: false,
                    enabled: nil,
                    message: "Location sharing timed out."
                ))
            }
            locationRequestTimeout = timeout
            DispatchQueue.main.asyncAfter(deadline: .now() + 15, execute: timeout)
        }

        private func receiveComposerCommand(_ body: Any) {
            guard let payload = ChatWebView.dictionaryPayload(from: body) else {
                return
            }
            let commandID = payload["id"] as? String
            guard
                let data = try? JSONSerialization.data(withJSONObject: payload),
                let command = try? JSONDecoder().decode(NativeComposerCommand.self, from: data)
            else {
                if let commandID, commandID.isEmpty == false {
                    onComposerCommand(.rejection(.rejected(
                        id: commandID,
                        reason: "The native composer command was malformed."
                    )))
                }
                return
            }
            onComposerCommand(.command(command))
        }

        /// A box agent asked for one voice message's original recording
        /// (contract §4.8). There is no acknowledgement channel: the shell
        /// answers the box directly over HTTP, and a malformed request is
        /// dropped, because without a usable `requestId` there is nowhere to
        /// report the problem to.
        private func receiveLastAudioRequest(_ body: Any) {
            guard
                let payload = ChatWebView.dictionaryPayload(from: body),
                let data = try? JSONSerialization.data(withJSONObject: payload),
                let request = try? JSONDecoder().decode(NativeLastAudioRequest.self, from: data)
            else {
                BoxLog.warn("last-audio request was malformed", category: .webview, targetBoxID: boxID)
                return
            }
            onLastAudioRequest(request)
        }

        func deliverComposerCommandAcknowledgements(to webView: WKWebView) {
            guard pageLoaded else {
                return
            }
            for acknowledgement in composerCommandAcknowledgements
            where inflightComposerCommandAcknowledgementIDs.contains(acknowledgement.id) == false {
                guard let detail = Self.javascriptDetail(for: acknowledgement) else {
                    continue
                }
                inflightComposerCommandAcknowledgementIDs.insert(acknowledgement.id)
                let script = "window.beeboxNativeComposerCommandAck(\(detail));"
                webView.evaluateJavaScript(script) { [weak self] _, error in
                    guard let self else {
                        return
                    }
                    self.inflightComposerCommandAcknowledgementIDs.remove(acknowledgement.id)
                    if error == nil {
                        self.onComposerCommandAcknowledgementDelivered(acknowledgement.id)
                    }
                }
            }
        }

        /// Post the answers to V2 commands into the page.
        ///
        /// Mirrors the acknowledgement delivery beside it — same inflight set,
        /// same "clear on delivery" handshake — because it is the same problem:
        /// `evaluateJavaScript` can be called before the page is ready, twice, or
        /// against a page that has navigated away. The web side's queue is
        /// authoritative and the event is only a wake signal, so a result that
        /// lands before the scan subscribed is still read.
        func deliverComposerCommandResults(to webView: WKWebView) {
            guard pageLoaded else {
                return
            }
            for result in composerCommandResults
            where inflightComposerCommandResultIDs.contains(result.id) == false {
                guard let detail = Self.javascriptDetail(for: result) else {
                    continue
                }
                inflightComposerCommandResultIDs.insert(result.id)
                let script = "window.beeboxNativeCommandResult(\(detail));"
                webView.evaluateJavaScript(script) { [weak self] _, error in
                    guard let self else {
                        return
                    }
                    self.inflightComposerCommandResultIDs.remove(result.id)
                    if error == nil {
                        self.onComposerCommandResultDelivered(result.id)
                    }
                }
            }
        }

        /// Tell the page to stop speaking. Unacknowledged by design (contract
        /// §4.9): the microphone is already open, and the speech-playback state
        /// the page posts anyway reports whether the speech actually stopped.
        /// Settled either way — a delivered request and an abandoned one both
        /// clear, so a press can never queue behind a page load and fire into
        /// whatever the next document is saying.
        func deliverSpeechStopRequest(to webView: WKWebView) {
            guard let request = speechStopRequest, request.id != inflightSpeechStopRequestID else {
                return
            }
            guard pageLoaded else {
                // No document to speak, so nothing to stop. Settled now rather
                // than parked: a request that waited for a load would fire into
                // whatever the freshly-loaded page says next.
                speechStopRequest = nil
                onSpeechStopRequestSettled(request.id)
                return
            }
            guard let detail = Self.javascriptDetail(for: NativeSpeechCommand.stop) else {
                return
            }
            inflightSpeechStopRequestID = request.id
            let script = "window.beeboxNativeSpeechCommand(\(detail));"
            webView.evaluateJavaScript(script) { [weak self] _, error in
                guard let self else {
                    return
                }
                if let error {
                    // Nothing is retried: the turn is already listening, and a
                    // page that cannot be reached will not be reachable a
                    // moment later either. Say so in the log and move on.
                    BoxLog.warn(
                        "speech stop was not delivered: \(error.localizedDescription)",
                        category: .webview,
                        targetBoxID: self.boxID
                    )
                }
                self.onSpeechStopRequestSettled(request.id)
            }
        }

        func captureScreenshot(from webView: WKWebView) {
            guard
                pageLoaded,
                let request = screenshotRequest,
                request.id != inflightScreenshotRequestID
            else {
                return
            }
            inflightScreenshotRequestID = request.id
            webView.takeSnapshot(with: nil) { [weak self] image, error in
                guard let self, self.inflightScreenshotRequestID == request.id else {
                    return
                }
                let data = image?.pngData()
                self.onScreenshotResult(NativeScreenshotResult(
                    requestID: request.id,
                    data: data,
                    message: data == nil ? error?.localizedDescription ?? "The visible chat could not be captured." : nil
                ))
            }
        }

        private static func javascriptDetail(for emission: NativeChatEmission) -> String? {
            let payload = NativeEmissionV3(emission: emission)
            guard let data = try? JSONEncoder().encode(payload) else {
                return nil
            }
            return String(data: data, encoding: .utf8)
        }

        private static func javascriptDetail(for command: NativeSpeechCommand) -> String? {
            guard let data = try? JSONEncoder().encode(command) else {
                return nil
            }
            return String(data: data, encoding: .utf8)
        }

        private static func javascriptDetail(for acknowledgement: NativeComposerCommandAcknowledgement) -> String? {
            guard let data = try? JSONEncoder().encode(acknowledgement) else {
                return nil
            }
            return String(data: data, encoding: .utf8)
        }

        private static func javascriptDetail(for result: NativeComposerCommandResult) -> String? {
            guard let data = try? JSONEncoder().encode(result) else {
                return nil
            }
            return String(data: data, encoding: .utf8)
        }
    }

    static func visibleSessionID(from url: URL?) -> String? {
        guard let url, let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
            return nil
        }
        let value = components.queryItems?.first { $0.name == "session" }?.value
        return value?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty
    }

    static func origin(from url: URL) -> String? {
        guard let scheme = url.scheme, let host = url.host else {
            return nil
        }
        return origin(scheme: scheme, host: host, port: url.port ?? 0)
    }

    /// The origin WebKit enforces, which is the frame's document and not its
    /// request: a page served with CSP `sandbox` (captured pages) has an opaque
    /// origin, reported here as nil, though its request URL is on the box.
    static func origin(from securityOrigin: WKSecurityOrigin) -> String? {
        guard securityOrigin.protocol.isEmpty == false, securityOrigin.host.isEmpty == false else {
            return nil
        }
        return origin(scheme: securityOrigin.protocol, host: securityOrigin.host, port: securityOrigin.port)
    }

    /// `port` 0 means none. The form `window.location.origin` and WebKit use: a
    /// paired URL that spells out `HTTPS://Box.example.com:443` is the same origin.
    private static func origin(scheme: String, host: String, port: Int) -> String {
        let scheme = scheme.lowercased()
        let host = host.lowercased()
        let isDefaultPort = port == 0 || (scheme == "http" && port == 80) || (scheme == "https" && port == 443)
        return isDefaultPort ? "\(scheme)://\(host)" : "\(scheme)://\(host):\(port)"
    }

    static func newWindowDestination(for url: URL, allowedOrigin: String?) -> NewWindowDestination {
        if url.scheme == "about" {
            return .currentContext
        }
        guard let allowedOrigin, origin(from: url) == allowedOrigin else {
            return .browser
        }
        return .currentContext
    }

    static func locationSharingEnabled(from body: Any) -> Bool? {
        dictionaryPayload(from: body)?["enabled"] as? Bool
    }

    static func hqDictationState(from body: Any) -> NativeHqDictationState? {
        guard let payload = dictionaryPayload(from: body) else {
            return nil
        }
        guard let rawDiarized = payload["diarized"] else {
            return NativeHqDictationState(diarized: false)
        }
        guard let diarized = rawDiarized as? Bool else {
            return nil
        }
        return NativeHqDictationState(diarized: diarized)
    }

    static func speechPlaybackActive(from body: Any) -> Bool? {
        dictionaryPayload(from: body)?["playing"] as? Bool
    }

    static func callActive(from body: Any) -> Bool? {
        dictionaryPayload(from: body)?["active"] as? Bool
    }

    /// Whether the page may use the microphone and camera: only the box's own
    /// main frame (contract §4.11).
    static func mediaCaptureDecision(
        frameOrigin: String?,
        isMainFrame: Bool,
        allowedOrigin: String?
    ) -> WKPermissionDecision {
        guard isMainFrame, let allowedOrigin, frameOrigin == allowedOrigin else {
            return .deny
        }
        return .grant
    }

    static func responseActive(from body: Any) -> Bool? {
        dictionaryPayload(from: body)?["active"] as? Bool
    }

    /// Script-message payloads arrive as a dictionary from legacy direct
    /// `webkit.messageHandlers` posts and as a JSON string from the neutral
    /// `beeboxNativePost` transport; accept both.
    static func dictionaryPayload(from body: Any) -> [String: Any]? {
        if let payload = body as? [String: Any] {
            return payload
        }
        guard
            let string = body as? String,
            let data = string.data(using: .utf8),
            let parsed = try? JSONSerialization.jsonObject(with: data),
            let payload = parsed as? [String: Any]
        else {
            return nil
        }
        return payload
    }

    /// Whether `url` is the box's web box screen, `<baseURL>/box`. The box lives
    /// under a path prefix, so the path is compared, not only the origin. A
    /// query or fragment does not change the page.
    static func isBoxScreenURL(_ url: URL, boxBaseURL: URL) -> Bool {
        guard let urlOrigin = origin(from: url), urlOrigin == origin(from: boxBaseURL) else {
            return false
        }
        let basePath = boxBaseURL.path.hasSuffix("/") ? String(boxBaseURL.path.dropLast()) : boxBaseURL.path
        let path = url.path.hasSuffix("/") ? String(url.path.dropLast()) : url.path
        return path == "\(basePath)/box"
    }

    /// The initial chat navigation, authenticated by header rather than by a
    /// URL query parameter.
    ///
    /// The device token does not expire, so anywhere it lands is a permanent
    /// credential — an access log, a `Referer`, WebKit history. It used to ride
    /// `?mobileToken=` here because the webview has to satisfy the box's auth
    /// gate before the startup script has run and localStorage exists.
    ///
    /// A header solves that ordering without the URL: WKWebView honors custom
    /// headers on the initial `URLRequest`, and the box answers with a
    /// short-lived `bbx_mobile` cookie. WebKit stores that cookie itself, so
    /// every later request carries it — including the tRPC WebSocket upgrade
    /// (the browser WebSocket API cannot set headers at all) and reloads WebKit
    /// starts on its own, which never come back through this method.
    ///
    /// Deliberately NOT written into `WKHTTPCookieStore` before loading:
    /// `setCookie`'s completion handler is documented-unreliable and can hang
    /// (WebKit bug 185483). Letting the navigation response set the cookie uses
    /// WebKit's own network stack and sidesteps that entirely.
    static func authenticatedRequest(for box: PairedBox, page: Page = .chat) -> URLRequest {
        let url: URL
        switch page {
        case .chat:
            url = box.chatURL
        case .path(let path):
            url = box.url(forBoxPath: path) ?? box.chatURL
        }
        var request = URLRequest(url: url)
        if let authToken = box.authToken?.trimmingCharacters(in: .whitespacesAndNewlines),
           authToken.isEmpty == false {
            request.setValue("Bearer \(authToken)", forHTTPHeaderField: "Authorization")
        }
        return request
    }

    /// The failed address again, with the device token: a reload WebKit starts
    /// has no token. Only an address inside this box gets it: boxes on one host
    /// share an origin and differ by path prefix.
    static func retryRequest(for box: PairedBox, failedURL: URL?) -> URLRequest {
        var request = authenticatedRequest(for: box)
        if let failedURL, isInsideBox(failedURL, boxBaseURL: box.baseURL) {
            request.url = failedURL
        }
        return request
    }

    static func isInsideBox(_ url: URL, boxBaseURL: URL) -> Bool {
        guard let urlOrigin = origin(from: url), urlOrigin == origin(from: boxBaseURL) else {
            return false
        }
        // `path` is decoded, so an encoded `..` or slash shows here too.
        let path = url.path.split(separator: "/")
        return path.contains("..") == false && path.starts(with: boxBaseURL.path.split(separator: "/"))
    }

    /// Headers of the two pages that explain themselves and reload: the hub's
    /// "closed" page and the page nginx serves during a deploy. `Retry-After`
    /// does not tell: a static error page can carry it.
    private static let selfReloadingPageHeaders = ["X-Beebox-Closed", "X-Beebox-Deploy"]

    /// Whether an answer to a page load came from something in front of the
    /// box, because the box cannot be served, and offers no retry of its own.
    /// A 500 is the box's own answer about one page.
    static func isBoxUnavailable(_ response: HTTPURLResponse) -> Bool {
        guard (502...504).contains(response.statusCode) || (520...530).contains(response.statusCode) else {
            return false
        }
        return response.mimeType != "text/html"
            || selfReloadingPageHeaders.allSatisfy { response.value(forHTTPHeaderField: $0) == nil }
    }

    private func request() -> URLRequest {
        Self.authenticatedRequest(for: box, page: page)
    }

    /// Load a pending native navigation once. Returns whether one was loaded.
    private func loadNavigationRequest(into webView: WKWebView, coordinator: Coordinator) -> Bool {
        guard
            let navigationRequest,
            navigationRequest.boxID == box.id,
            coordinator.handledNavigationRequestID != navigationRequest.id
        else {
            return false
        }
        coordinator.handledNavigationRequestID = navigationRequest.id
        coordinator.clearFailure()
        webView.load(Self.authenticatedRequest(for: box, page: .path(navigationRequest.path)))
        let id = navigationRequest.id
        let loaded = onNavigationRequestLoaded
        DispatchQueue.main.async {
            loaded(id)
        }
        return true
    }

    func startupScript() -> WKUserScript? {
        guard
            let originData = try? JSONEncoder().encode(Self.origin(from: box.baseURL) ?? ""),
            let allowedOrigin = String(data: originData, encoding: .utf8)
        else {
            return nil
        }
        let sessionObserver = page == .chat ? """
        (() => {
          const allowedOrigin = \(allowedOrigin);
          if (window.location.origin !== allowedOrigin) return;
          window.beeboxNativeQueue = window.beeboxNativeQueue || [];
          window.beeboxNativeLocationQueue = window.beeboxNativeLocationQueue || [];
          window.beeboxNativeComposerCommandAckQueue = window.beeboxNativeComposerCommandAckQueue || [];
          window.beeboxNativeCommandResultQueue = window.beeboxNativeCommandResultQueue || [];
          window.beeboxNativeSpeechCommandQueue = window.beeboxNativeSpeechCommandQueue || [];
          window.beeboxNativeReceive = (detail) => {
            window.beeboxNativeQueue.push(detail);
            window.dispatchEvent(new CustomEvent('beebox:native-emission', { detail }));
          };
          window.beeboxNativeShareLocation = (id, action = 'toggle') => {
            const detail = { id, action };
            window.beeboxNativeLocationQueue.push(detail);
            window.dispatchEvent(new CustomEvent('beebox:native-share-location', { detail }));
          };
          window.beeboxNativeSpeechCommand = (detail) => {
            window.beeboxNativeSpeechCommandQueue.push(detail);
            window.dispatchEvent(new CustomEvent('beebox:native-speech-command'));
          };
          window.beeboxNativeComposerCommandAck = (detail) => {
            window.beeboxNativeComposerCommandAckQueue.push(detail);
            window.dispatchEvent(new CustomEvent('beebox:native-composer-command-ack'));
          };
          // The answer to a V2 command (contract §4.8). Separate from the ack
          // above: the ack says whether native took the command, this says what
          // the command produced. Queue is authoritative; the event is a wake
          // signal. Keep in sync with
          // beebox/src/frontend/src/components/chat/native-control-scan.ts.
          window.beeboxNativeCommandResult = (detail) => {
            window.beeboxNativeCommandResultQueue.push(detail);
            window.dispatchEvent(new CustomEvent('beebox:native-command-result'));
          };
          // Neutral web→native transport shared with the Android shell; the web
          // layer prefers it over direct webkit.messageHandlers access.
          // Keep in sync with beebox/src/frontend/src/components/chat/native-post.ts.
          window.beeboxNativePost = (channel, payload) => {
            try { window.webkit.messageHandlers[channel].postMessage(payload); } catch (_) {}
          };
          const post = () => {
            window.beeboxNativePost('beeboxSession', window.location.href);
          };
          const wrap = (name) => {
            const original = history[name];
            history[name] = function(...args) {
              const result = original.apply(this, args);
              post();
              return result;
            };
          };
          wrap('pushState');
          wrap('replaceState');
          window.addEventListener('popstate', post);
          post();
        })();
        """ : ""
        guard let authToken = box.authToken?.trimmingCharacters(in: .whitespacesAndNewlines), !authToken.isEmpty else {
            return WKUserScript(source: sessionObserver, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        }
        guard let data = try? JSONEncoder().encode(authToken), let encoded = String(data: data, encoding: .utf8) else {
            return nil
        }
        // Keep this key name in sync with beebox/src/frontend/src/api-client.ts.
        let source = """
        (() => {
          const allowedOrigin = \(allowedOrigin);
          if (window.location.origin === allowedOrigin) {
            window.localStorage.setItem('beebox.mobileAuthToken', \(encoded));
          }
        })();
        \(sessionObserver)
        """
        return WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true)
    }
}
