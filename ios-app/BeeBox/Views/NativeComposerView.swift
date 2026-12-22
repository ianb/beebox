import Combine
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers
import UIKit

/// What a quick chat send hands its target. `hqService` names the engine of
/// the phone's HQ pass on a dictated thought; nil is typed or live text
/// (docs/plans/ios-quick-chat-hq.md).
struct QuickChatThought: Equatable {
    var text: String
    var origin: NativeChatEmission.Origin
    var hqService: String?
}

/// Where the composer's sends go.
///
/// `.conversation` hands the message to `PendingEmissionStore` for the web
/// chat's bound conversation. `.quickChat` hands a `QuickChatThought` to its
/// closure and does nothing else: no pending emission, no binding check, text
/// only.
/// The closure answers whether the text is stored; the draft clears only then,
/// so a kill between the two cannot lose the thought.
enum NativeComposerSubmitTarget {
    case conversation
    case quickChat(@MainActor (QuickChatThought) async -> Bool)

    var voicePolicy: NativeComposerVoicePolicy {
        switch self {
        case .conversation:
            NativeComposerVoicePolicy(sendsToConversation: true)
        case .quickChat:
            NativeComposerVoicePolicy(sendsToConversation: false)
        }
    }
}

/// What spoken commands do for a submit target.
///
/// Every keyword works on both targets: the send keywords send through the
/// same submit as the Send button, and cancel, erase, and mic off act on the
/// draft and the microphone, which a quick chat composer also has.
///
/// Every dictated message gets the HQ pass. A conversation message tries the
/// device, then the box, then sends the live transcript
/// (docs/plans/hq-always.md); a quick chat thought tries only the device, since
/// no recording reaches the box (docs/plans/ios-quick-chat-hq.md). On the box
/// screen every spoken send closes the microphone, as the Send button does: a
/// sent thought may open its chat.
struct NativeComposerVoicePolicy: Equatable {
    var sendsToConversation: Bool

    var detectsKeywords: Bool { true }

    func keywordSendClosesMicrophone(_ action: SpeechKeywordAction) -> Bool {
        sendsToConversation == false || action == .sendClose
    }
}

struct NativeComposerView: View {
    var box: PairedBox
    @ObservedObject var draftStore: ComposerDraftStore
    @ObservedObject var pendingStore: PendingEmissionStore
    var captureAvailable: Bool
    var hqDiarizationRequested = false
    var speechPlaybackActive: Bool
    var responseActive: Bool
    /// The page is on a call, which owns the microphone.
    var callActive = false
    var locationSharingEnabled: Bool
    var locationShareResult: NativeLocationShareResult?
    var screenshotResult: NativeScreenshotResult?
    var onToggleLocationSharing: () -> Void
    var onTakeScreenshot: () -> Void
    /// Ask the page to stop speaking (contract §4.9). Defaulted so the preview
    /// and fixture screens need not supply a webview.
    var onInterruptSpeech: () -> Void = {}
    var requiresConversationBinding = false
    var submitTarget: NativeComposerSubmitTarget = .conversation
    var automaticallyResumeVoicePreparations = true
    var backgroundTaskApplication: any BackgroundTaskApplication = UIApplication.shared
    var voiceStateOverride: VoiceCompositionState?
    var initiallyFocused = false
    var initialDetailedSelection: DraftSelection?

    @Environment(\.scenePhase) private var scenePhase
    @EnvironmentObject private var store: PairedBoxStore
    @EnvironmentObject private var boxLockManager: BoxLockManager
    @State private var selectedPhotoItems: [PhotosPickerItem] = []
    @State private var statusText: String?
    /// Non-nil while a large photo selection is uploading as a bulk batch.
    @State private var batchProgress: BulkUploadProgress?
    @State private var isPreparingSend = false
    @State private var editorHeight: CGFloat = 58
    @State private var focused = false
    @State private var showingActions = false
    @State private var showingPairing = false
    @State private var showingCamera = false
    @State private var showingCapture = false
    @State private var showingFileImporter = false
    @State private var detailedSelection: DraftSelection?
    @State private var activeVoicePreparationIDs: Set<UUID> = []
    @State private var voiceTurn = NativeVoiceTurnState()
    @State private var earconState = NativeEarconState()
    @StateObject private var dictation = SpeechDictation()
    /// Wall-clock reference for pending-emission age. Refreshed while the scene
    /// is active and on every foregrounding, so a message that stayed pending
    /// across a sleep shows its long-pending affordance immediately on wake.
    @State private var pendingReferenceDate = Date()
    @State private var pendingClockTicker = Timer
        .publish(every: 5, on: .main, in: .common)
        .autoconnect()
    @State private var keywordHintTicker = Timer
        .publish(every: 10, on: .main, in: .common)
        .autoconnect()
    @State private var keywordHintIndex = 0
    /// When each `isSending` term became true. Wall-clock `Date` rather than a
    /// monotonic reading: a term still held after the phone slept for an hour has
    /// been held for an hour, and that is what the log should say.
    @State private var sendBlockerSince: [ComposerSendBlocker: Date] = [:]
    /// Terms already reported as wedged, so the ticker warns once per hold
    /// instead of every five seconds.
    @State private var warnedSendBlockers: Set<ComposerSendBlocker> = []

    var body: some View {
        presentedComposer
    }

    /// Split from `composerLifecycle` so the modifier chain stays inside the
    /// Swift type checker's budget.
    private var composerClock: some View {
        composerSurface
            .background(.regularMaterial)
            .onReceive(pendingClockTicker) { date in
                reportWedgedSendBlockers(now: date)
                guard scenePhase == .active, hasUnconfirmedPendingEmission else {
                    return
                }
                pendingReferenceDate = date
            }
            .onReceive(keywordHintTicker) { _ in
                guard voiceTurn.isActive || isVoiceRecording || isVoiceStarting else {
                    keywordHintIndex = 0
                    return
                }
                keywordHintIndex += 1
            }
            .onChange(of: sendBlockers) { previous, current in
                noteSendBlockerChange(from: previous, to: current)
            }
            .onChange(of: scenePhase) { _, phase in
                guard phase == .active else {
                    return
                }
                pendingReferenceDate = Date()
                if automaticallyResumeVoicePreparations, sendsToConversation {
                    resumeVoicePreparations(
                        pendingStore.voicePreparations,
                        foregroundTransitionIsAuthoritative: true
                    )
                }
            }
            .onChange(of: voiceTurn.isActive) { _, _ in
                keywordHintIndex = 0
            }
            .onChange(of: hasKeywordHintText) { _, _ in
                keywordHintIndex = 0
            }
            .onChange(of: screenAwakeReasons) { _, reasons in
                applyScreenAwake(reasons)
            }
    }

    private var composerLifecycle: some View {
        composerClock
        .onChange(of: draftStore.draft.text) { _, newValue in
            dictation.noteManualTextChange(newValue)
        }
        .onChange(of: dictation.transcript) { _, newValue in
            draftStore.setDictationTranscript(newValue)
            draftStore.setVoiceSelectionContext(transcript: newValue, active: dictation.isRecording)
            applyEarcon(.transcriptChanged(
                hasText: newValue.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false
            ))
        }
        .onChange(of: dictation.isRecording) { _, isRecording in
            draftStore.setVoiceSelectionContext(transcript: dictation.transcript, active: isRecording)
        }
        .onChange(of: dictation.state) { _, state in
            applyEarcon(.dictationStateChanged(state))
            if case .failed = state {
                applyVoiceTurn(.dictationFailed)
            }
            // Idle with nothing coming up means the recognizer is down. The
            // hands-free reopen after a send does not trip this: it commands the
            // next start before this fires, so `isStarting` is already true.
            if state == .idle, dictation.isStarting == false {
                applyVoiceTurn(.dictationWentIdle)
            }
        }
        .onChange(of: dictation.interruptionCount) {
            applyEarcon(.recordingInterrupted)
        }
        .onChange(of: dictation.keywordIntent) { _, newValue in
            guard let newValue else {
                return
            }
            handleKeywordIntent(newValue)
        }
        .onChange(of: speechPlaybackActive) { _, playing in
            applyVoiceTurn(.speechPlaybackChanged(playing: playing))
        }
        .onChange(of: responseActive) { _, active in
            applyEarcon(.responseActiveChanged(active))
        }
        .onChange(of: pendingStore.voicePreparations) { _, preparations in
            if automaticallyResumeVoicePreparations, sendsToConversation {
                resumeVoicePreparations(preparations)
            }
        }
        .onAppear {
            pendingReferenceDate = Date()
            // `draftNotReady` is true before the first render, so its hold has no
            // transition to observe — seed it here or a draft load that never
            // completes is the one wedge the instrumentation cannot name.
            noteSendBlockerChange(from: [], to: sendBlockers)
            applyVoiceTurn(.speechPlaybackChanged(playing: speechPlaybackActive))
            applyEarcon(.responseActiveChanged(responseActive))
            applyScreenAwake(screenAwakeReasons)
            if initiallyFocused {
                focused = true
            }
            if let initialDetailedSelection {
                detailedSelection = initialDetailedSelection
            }
        }
        .onChange(of: selectedPhotoItems) { _, newValue in
            Task {
                await loadPhotos(from: newValue)
            }
        }
        .onChange(of: boxLockManager.isLocked(box)) { _, isLocked in
            if isLocked {
                dismissPresentedContentForLock()
            }
        }
        .onChange(of: draftStore.isReady) { _, isReady in
            guard isReady else {
                return
            }
            Task {
                await resumeInterruptedImageOriginals()
            }
        }
        .onChange(of: locationShareResult) { _, result in
            guard sendsToConversation, let result else {
                return
            }
            statusText = result.message
        }
        .onChange(of: screenshotResult) { _, result in
            guard sendsToConversation, let result else {
                return
            }
            guard let data = result.data else {
                statusText = result.message ?? "The visible chat could not be captured."
                return
            }
            Task {
                await appendImage(data: data, sourceMimeType: "image/png")
                statusText = nil
            }
        }
        .onDisappear {
            applyScreenAwake([])
            applyVoiceTurn(.microphoneStopped)
            applyEarcon(.cancelWaiting)
            NativeEarconPlayer.shared.stopAllTimers()
            draftStore.setVoiceSelectionContext(transcript: "", active: false)
        }
    }

    private var presentedComposer: some View {
        composerLifecycle
        .sheet(isPresented: $showingActions) {
            ComposerActionsView(
                selectedPhotoItems: $selectedPhotoItems,
                canCapture: captureAvailable,
                canTakePhoto: UIImagePickerController.isSourceTypeAvailable(.camera),
                canPasteImage: UIPasteboard.general.hasImages,
                locationSharingEnabled: locationSharingEnabled,
                onCapture: openCapture,
                onTakePhoto: openCamera,
                onPasteImage: pasteImage,
                onChooseFile: openFileImporter,
                onScreenshot: takeScreenshot,
                onToggleLocationSharing: toggleLocationSharing,
                onPairBox: openPairing,
                onDismiss: { showingActions = false }
            )
        }
        .sheet(isPresented: $showingPairing) {
            PairBoxView()
        }
        .fullScreenCover(isPresented: $showingCamera) {
            CameraImagePicker { image in
                showingCamera = false
                Task {
                    await appendCameraImage(image)
                }
            } onCancel: {
                showingCamera = false
            }
            .ignoresSafeArea()
        }
        .fullScreenCover(isPresented: $showingCapture) {
            NativeCaptureScreen(box: box)
        }
        .fileImporter(
            isPresented: $showingFileImporter,
            allowedContentTypes: [.data, .content],
            allowsMultipleSelection: true
        ) { result in
            guard case .success(let urls) = result else {
                return
            }
            Task {
                await importFiles(urls)
            }
        }
        .sheet(item: $detailedSelection) { selection in
            SelectionDetailView(selection: selection)
        }
    }

    private var composerSurface: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let visibleStatusText {
                Text(visibleStatusText)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, 14)
                    .padding(.top, 8)
            }
            if hasScrollableComposerContext {
                ScrollView(.vertical, showsIndicators: true) {
                    composerContext
                }
                .frame(maxHeight: 220)
                .fixedSize(horizontal: false, vertical: true)
                .scrollBounceBehavior(.basedOnSize)
            }

            if needsConversationBinding, let composerBindingStatusText {
                Text(composerBindingStatusText)
                    .font(.caption).foregroundStyle(.secondary)
                    .accessibilityIdentifier("bbx-composer-destination")
            }
            HStack(alignment: .bottom, spacing: 10) {
                if sendsToConversation {
                    addButton
                }

                textEntryAndTrailingControlWithKeywordHint
            }
            .padding(.horizontal, 12)
            .padding(.top, 10)
            .padding(.bottom, 5)
            .offset(y: 10)
        }
    }

    /// Attachments, capture, the screenshot, and location sharing all live
    /// behind this button, so a quick chat composer hides it.
    private var addButton: some View {
        composerButton(
            systemImage: "plus",
            accessibilityLabel: "Add",
            controlID: "bbx-composer-add",
            does: "opens the attach menu — capture, take photo, choose photos, "
                + "paste an image, choose a file, screenshot the chat, share location, switch box",
            controlDisabled: isSending,
            onReveal: { showingActions = true },
            action: { showingActions = true }
        )
        .disabled(isSending)
    }

    private var textEntryAndTrailingControlWithKeywordHint: some View {
        VStack(alignment: .trailing, spacing: 4) {
            if voiceKeywordsEnabled, voiceTurn.isActive || isVoiceRecording || isVoiceStarting {
                Text(currentKeywordHint)
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 3)
                    .background(Color(uiColor: .tertiarySystemFill), in: Capsule())
                    .fixedSize(horizontal: false, vertical: true)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
            HStack(alignment: .bottom, spacing: 10) {
                textEntry
                trailingControl
            }
        }
        .frame(minWidth: 0, maxWidth: .infinity, alignment: .trailing)
    }

    private var hasKeywordHintText: Bool {
        hasTextContent
    }

    private var currentKeywordHint: String {
        let hints = hasKeywordHintText
            ? SpeechKeywords.keywordHintsWithText
            : SpeechKeywords.keywordHintsWithoutText
        return hints[keywordHintIndex % hints.count]
    }

    private var voiceKeywordAccessibilityHint: String {
        guard voiceKeywordsEnabled else {
            return "Dictated words fill the text field. Send with the Send button."
        }
        return "While dictating, say send message, send and close, erase message, cancel message, or microphone off."
    }

    /// What to say while there is no send binding — one line per state, because
    /// they are not the same state.
    ///
    /// This used to collapse all of them into "Sending requires an updated
    /// host", written when the web side might not publish a binding at all.
    /// It does now, and its FIRST publication on every cold load is
    /// `resolving` (`use-conversation-selection.ts` seeds
    /// `{kind:"resolving", requestId:"initial"}`), so the common path — a page
    /// still picking the conversation — accused the host of being out of date.
    /// Version skew is not what the boxholder is watching for here; say what is
    /// happening instead of guessing at why.
    private var composerBindingStatusText: String? {
        guard pendingStore.composerBinding?.sendBinding == nil else { return nil }
        guard let selection = pendingStore.composerBinding?.selection else {
            // No publication has arrived. Ordinarily the page is still loading.
            return "Waiting for the conversation."
        }
        switch selection.kind {
        case .ready:
            // `sendBinding` is nil despite a ready selection, so the
            // publication failed validation. The label is still the most
            // informative thing on hand.
            return selection.label ?? "Waiting for the conversation."
        case .resolving:
            return "Finding the conversation..."
        case .unavailable:
            return selection.reason ?? "No conversation to send to."
        }
    }

    private var composerContext: some View {
        VStack(alignment: .leading, spacing: 0) {
            if sendsToConversation,
               pendingStore.pending.isEmpty == false || pendingStore.voicePreparations.isEmpty == false {
                PendingEmissionList(
                    emissions: pendingStore.pending,
                    voicePreparations: pendingStore.voicePreparations,
                    activeVoicePreparationIDs: activeVoicePreparationIDs,
                    referenceDate: pendingReferenceDate,
                    canRestore: draftIsEmpty,
                    onBindVoice: { preparation in
                        Task {
                            await pendingStore.bindLegacyVoice(id: preparation.id)
                            resumeVoicePreparations(pendingStore.voicePreparations)
                        }
                    },
                    onRetry: retryPendingEmission,
                    onRestore: restorePendingEmission,
                    onDiscard: discardPendingEmission
                )
                .padding(.horizontal, 14)
                .padding(.top, 10)
            }
            if draftStore.draft.images.isEmpty == false {
                ImageAttachmentStrip(
                    images: draftStore.draft.images,
                    draftStore: draftStore,
                    onRetry: retryImage
                )
                .padding(.horizontal, 14)
                .padding(.top, 10)
            }
            if draftStore.draft.files.isEmpty == false {
                FileAttachmentList(
                    files: draftStore.draft.files,
                    onRetry: retryFile,
                    onRemove: removeFile
                )
                .padding(.horizontal, 14)
                .padding(.top, 10)
            }
            if draftStore.draft.selections.isEmpty == false {
                SelectionAttachmentList(
                    selections: draftStore.draft.selections,
                    onOpen: { detailedSelection = $0 },
                    onRemove: removeSelection
                )
                .padding(.horizontal, 14)
                .padding(.top, 10)
            }
        }
    }

    private var visibleStatusText: String? {
        // Batch progress outranks the rest while it is live: a 70-photo upload
        // takes real time, and a silent composer during it reads as a hang —
        // which is how the original failure looked to the boxholder.
        batchProgressText
            ?? voiceStateOverrideMessage
            ?? dictation.errorMessage
            ?? dictation.preparationMessage
            ?? statusText
            ?? draftStore.restoreNotice
            ?? (sendsToConversation ? pendingStore.notice : nil)
    }

    private var batchProgressText: String? {
        guard let batchProgress, batchProgress.isFinished == false else {
            return nil
        }
        let done = batchProgress.uploaded + batchProgress.failed
        let base = "Uploading photos — \(done) of \(batchProgress.total)"
        return batchProgress.failed > 0 ? "\(base) (\(batchProgress.failed) failed)" : base
    }

    private var voiceStateOverrideMessage: String? {
        guard case .failed(let message) = voiceStateOverride else {
            return nil
        }
        return message
    }

    private var hasScrollableComposerContext: Bool {
        Self.contextNeedsScrolling(
            pendingCount: sendsToConversation ? pendingStore.pending.count : 0,
            voicePreparationCount: sendsToConversation ? pendingStore.voicePreparations.count : 0,
            imageCount: draftStore.draft.images.count,
            fileCount: draftStore.draft.files.count,
            selectionCount: draftStore.draft.selections.count
        )
    }

    static func contextNeedsScrolling(
        pendingCount: Int,
        voicePreparationCount: Int,
        imageCount: Int,
        fileCount: Int,
        selectionCount: Int
    ) -> Bool {
        pendingCount > 0
            || voicePreparationCount > 0
            || imageCount > 0
            || fileCount > 0
            || selectionCount > 0
    }

    private var textEntry: some View {
        ZStack(alignment: .topLeading) {
            if text.isEmpty {
                Text("Type...")
                    .font(.body)
                    .foregroundStyle(.tertiary)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 19)
                    .allowsHitTesting(false)
            }
            ComposerTextView(
                text: textBinding,
                selection: selectionBinding,
                isFocused: $focused,
                height: $editorHeight
            )
            .controlAnchor(
                "bbx-composer-input",
                role: .textbox,
                label: "Type a message",
                disabled: isTextEntryLocked,
                // The one control on this surface with a first responder to
                // make. `focused` drives `ComposerTextView`'s own focus binding,
                // so this raises the keyboard exactly as a tap would.
                onFocus: { focused = true }
            )
        }
        .frame(height: editorHeight)
        .frame(minWidth: 0, maxWidth: .infinity)
        .layoutPriority(1)
        .background(.quaternary, in: RoundedRectangle(cornerRadius: 8))
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .allowsHitTesting(isTextEntryLocked == false)
    }

    @ViewBuilder
    private var trailingControl: some View {
        if isSending {
            ProgressView()
                .frame(width: 58, height: 58)
                .background(.quaternary, in: Circle())
        } else if voiceTurn.isActive || isVoiceRecording || isVoiceStarting {
            if isVoiceRecording == false, isVoiceStarting {
                startingDictationButton
            } else {
                composerButton(
                    systemImage: "stop.fill",
                    accessibilityLabel: "Stop continuous dictation",
                    controlID: "bbx-composer-stop-dictation",
                    does: "ends the dictation turn and keeps what was heard in the composer",
                    foregroundStyle: .red,
                    action: stopMicrophoneWithEarcon
                )
                .accessibilityHint(voiceKeywordAccessibilityHint)
            }
        } else if hasTextContent {
            composerButton(
                systemImage: "arrow.up",
                accessibilityLabel: "Send",
                controlID: "bbx-composer-send",
                controlDisabled: sendDisabled,
                foregroundStyle: .white,
                backgroundStyle: Color.accentColor,
                action: send
            )
            .disabled(sendDisabled)
        } else if draftStore.draft.images.isEmpty == false {
            HStack(spacing: 10) {
                microphoneButton
                composerButton(
                    systemImage: "arrow.up",
                    accessibilityLabel: "Send photo",
                    controlID: "bbx-composer-send",
                    controlDisabled: sendDisabled,
                    foregroundStyle: .white,
                    backgroundStyle: Color.accentColor,
                    action: send
                )
                .disabled(sendDisabled)
            }
        } else {
            microphoneButton
        }
    }

    private var microphoneButton: some View {
        composerButton(
            systemImage: "mic.fill",
            accessibilityLabel: "Start dictation",
            controlID: "bbx-composer-mic",
            does: voiceKeywordsEnabled
                ? "tap to dictate continuously; say a send keyword to send hands-free"
                : "tap to dictate into the text field",
            controlDisabled: callActive,
            action: requestMicrophone
        )
        .disabled(callActive)
        .accessibilityHint(voiceKeywordAccessibilityHint)
    }

    private var isVoiceRecording: Bool {
        voiceStateOverride == .recording || dictation.isRecording
    }

    /// A turn is under way but the recognizer is not live yet — permissions, the
    /// on-device analyzer session, the audio engine. The control says so instead
    /// of wearing the recording face: a button that reports itself listening
    /// while nothing is being heard is how "record does nothing" looked to the
    /// boxholder in the first place.
    private var isVoiceStarting: Bool {
        voiceStateOverride == .requestingPermission || dictation.isStarting
    }

    /// The pending face of the stop control. Still stops the turn on tap — the
    /// user must never have to wait for a start in order to abandon it.
    private var startingDictationButton: some View {
        Button(action: stopMicrophoneWithEarcon) {
            ProgressView()
                .tint(.red)
                .frame(width: 58, height: 58)
                .background(Color(uiColor: .tertiarySystemFill), in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Starting dictation — tap to stop")
        .accessibilityHint(voiceKeywordAccessibilityHint)
    }

    private func openCapture() {
        guard captureAvailable else {
            return
        }
        applyVoiceTurn(.microphoneStopped)
        focused = false
        showingActions = false
        DispatchQueue.main.async {
            showingCapture = true
        }
    }

    /// One composer button, and its native control anchor.
    ///
    /// The anchor is applied here rather than at the call sites so the label the
    /// agent reads is literally the label VoiceOver reads — one string, no way
    /// for the two to drift. `controlDisabled` is passed explicitly because
    /// SwiftUI's own `.disabled()` state cannot be read back out of a view; it
    /// mirrors the `.disabled(...)` each call site applies.
    private func composerButton(
        systemImage: String,
        accessibilityLabel: String,
        controlID: String,
        does: String? = nil,
        controlDisabled: Bool = false,
        foregroundStyle: Color = .primary,
        backgroundStyle: Color = Color(uiColor: .tertiarySystemFill),
        onReveal: (() -> Void)? = nil,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.system(size: 25, weight: .semibold))
                .foregroundStyle(foregroundStyle)
                .frame(width: 58, height: 58)
                .background(backgroundStyle, in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(accessibilityLabel)
        .controlAnchor(
            controlID,
            label: accessibilityLabel,
            does: does,
            disabled: controlDisabled,
            onReveal: onReveal
        )
    }

    private func send() {
        let message = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard sendDisabled == false else {
            return
        }
        if voiceTurn.isActive || isVoiceRecording {
            stopMicrophoneWithEarcon()
        } else {
            applyVoiceTurn(.microphoneStopped)
        }
        let origin: NativeChatEmission.Origin = dictation.hasDictatedText ? .voice : .typed
        let audioURL = origin == .voice ? dictation.consumeRecordedAudioURL() : nil
        if origin == .voice {
            submit(.voicePreparation(
                liveTranscript: message,
                priorInput: dictation.dictationSeedText(),
                action: .send,
                matchedPhrase: "",
                appendsKeywordTag: false,
                audioURL: audioURL,
                closeMicrophone: true
            ))
            return
        }
        submit(.message(text: message, origin: origin, voiceKeywordAction: nil, audioURL: audioURL))
    }

    /// One send, before it is handed to its target.
    private enum ComposerSubmission {
        case message(
            text: String,
            origin: NativeChatEmission.Origin,
            voiceKeywordAction: SpeechKeywordAction?,
            audioURL: URL?
        )
        /// A voice message held for high-quality transcription first.
        case voicePreparation(
            liveTranscript: String,
            priorInput: String,
            action: SpeechKeywordAction,
            matchedPhrase: String,
            appendsKeywordTag: Bool,
            audioURL: URL?,
            closeMicrophone: Bool
        )
    }

    /// Every send path ends here, so the target decides what a send does.
    private func submit(_ submission: ComposerSubmission) {
        switch submitTarget {
        case .conversation:
            switch submission {
            case .message(let text, let origin, let voiceKeywordAction, let audioURL):
                enqueueMessage(
                    text: text,
                    origin: origin,
                    diarized: false,
                    voiceKeywordAction: voiceKeywordAction,
                    retainingAudioAt: audioURL
                )
            case .voicePreparation(
                let liveTranscript, let priorInput, let action, let matchedPhrase,
                let appendsKeywordTag, let audioURL, let closeMicrophone
            ):
                prepareVoiceSend(
                    liveTranscript: liveTranscript,
                    priorInput: priorInput,
                    action: action,
                    matchedPhrase: matchedPhrase,
                    appendsKeywordTag: appendsKeywordTag,
                    audioURL: audioURL,
                    closeMicrophone: closeMicrophone
                )
            }
        case .quickChat(let deliver):
            switch submission {
            case .message(let text, let origin, let voiceKeywordAction, let audioURL):
                submitQuickChat(
                    text: text,
                    origin: origin,
                    spoken: voiceKeywordAction != nil,
                    audioURL: audioURL,
                    deliver: deliver
                )
            case .voicePreparation(
                let liveTranscript, let priorInput, let action, let matchedPhrase,
                let appendsKeywordTag, let audioURL, _
            ):
                submitQuickChatVoice(
                    VoiceSendText(
                        liveTranscript: liveTranscript,
                        priorInput: priorInput,
                        action: action,
                        matchedPhrase: matchedPhrase,
                        appendsKeywordTag: appendsKeywordTag
                    ),
                    audioURL: audioURL,
                    deliver: deliver
                )
            }
        }
    }

    /// Hand the text to the quick chat target, then clear the draft once the
    /// target has stored it. A quick chat message is text only and has no
    /// emission id to key a recording under, so the recording is dropped.
    private func submitQuickChat(
        text: String,
        origin: NativeChatEmission.Origin,
        spoken: Bool,
        audioURL: URL?,
        deliver: @escaping @MainActor (QuickChatThought) async -> Bool
    ) {
        if let audioURL {
            try? FileManager.default.removeItem(at: audioURL)
        }
        let sendingBoxID = box.id
        dictation.resetDictationState()
        focused = false
        statusText = nil
        isPreparingSend = true
        Task {
            let stored = await deliver(QuickChatThought(text: text, origin: origin, hqService: nil))
            isPreparingSend = false
            guard stored else {
                if spoken {
                    applyEarcon(.cancelWaiting)
                }
                statusText = "This thought could not be saved. It is still here."
                return
            }
            await draftStore.clearForSending(boxID: sendingBoxID)
        }
    }

    /// A dictated quick chat thought (docs/plans/ios-quick-chat-hq.md): the
    /// send lock is taken before the first await and held until the outbox has
    /// the thought; the draft is flushed first and kept, so a kill during the
    /// pass leaves the live text in the composer. The microphone was already
    /// closed by `send()` or the spoken send, and nothing here reopens it.
    private func submitQuickChatVoice(
        _ send: VoiceSendText,
        audioURL: URL?,
        deliver: @escaping @MainActor (QuickChatThought) async -> Bool
    ) {
        let sendingBoxID = box.id
        let application = backgroundTaskApplication
        // Dictation is reset only once the outbox has the thought: a reset
        // writes its empty transcript into the draft, which would blank the
        // composer (and its saved copy) for the whole pass.
        focused = false
        isPreparingSend = true
        statusText = audioURL == nil ? nil : "Transcribing…"
        Task {
            await draftStore.flush()
            let hq = await transcribeQuickChat(audioURL: audioURL, boxID: sendingBoxID, application: application)
            if let audioURL {
                try? FileManager.default.removeItem(at: audioURL)
            }
            let resolved = QuickChatVoiceText.resolve(send, hq: hq)
            let stored = await deliver(QuickChatThought(text: resolved.text, origin: .voice, hqService: resolved.hqService))
            isPreparingSend = false
            guard stored else {
                applyEarcon(.cancelWaiting)
                statusText = "This thought could not be saved. It is still here."
                return
            }
            statusText = nil
            dictation.resetDictationState()
            await draftStore.clearForSending(boxID: sendingBoxID)
        }
    }

    /// The on-device HQ pass for a quick chat thought, or nil when it did not
    /// run or produced nothing; there is no server pass to fall back to.
    private func transcribeQuickChat(
        audioURL: URL?,
        boxID: UUID,
        application: any BackgroundTaskApplication
    ) async -> (text: String, service: String)? {
        guard let audioURL else {
            return nil
        }
        let backgroundHold = BackgroundExecutionHold(application: application)
        _ = backgroundHold.begin(name: "beebox.quick-chat-hq") {
            BoxLog.warn("quick chat HQ background hold expired", category: .composer, targetBoxID: boxID)
        }
        defer { backgroundHold.end() }
        do {
            let result = try await OnDeviceHqTranscriber.transcribe(fileURL: audioURL, diarizationRequested: false)
            return (result.text, OnDeviceHqTranscriber.serviceName)
        } catch {
            let skip = error as? OnDeviceHqTranscriber.Skip ?? .failed(String(reflecting: type(of: error)))
            BoxLog.info("quick chat HQ skipped reason=\(skip.logLabel)", category: .composer, targetBoxID: boxID)
            return nil
        }
    }

    private var sendsToConversation: Bool {
        if case .conversation = submitTarget {
            return true
        }
        return false
    }

    /// A binding is a conversation's; a quick chat send never checks one.
    private var needsConversationBinding: Bool {
        sendsToConversation && requiresConversationBinding
    }

    private var voicePolicy: NativeComposerVoicePolicy {
        submitTarget.voicePolicy
    }

    private var voiceKeywordsEnabled: Bool {
        voicePolicy.detectsKeywords
    }

    private func handleKeywordIntent(_ intent: SpeechKeywordResult) {
        dictation.clearKeywordIntent()
        // Spoken commands go through the same in-flight lock as the buttons.
        // Without this the visible controls are disabled during a batch upload
        // while "send" still enqueues an overlapping message and "cancel"/"erase"
        // still discard the draft — including the text the running batch took as
        // its introduction. A voice path that can do what a disabled button
        // cannot is worse than no lock, because nothing on screen explains it.
        let blockers = sendBlockers
        if blockers.isEmpty == false {
            // The tag substitution is still held inside `dictation` — nothing of
            // this command has touched the composer, and dropping it here is what
            // keeps `<erase-message …/>` (and the spoken words that produced it)
            // out of a draft whose command never ran.
            dictation.discardKeywordSubstitution()
            statusText = ComposerSendBlocker.voiceRefusalStatus(for: blockers)
            applyEarcon(.microphoneStopped)
            applyVoiceTurn(.microphoneStopped)
            BoxLog.info(
                "voice keyword refused action=\(intent.action.rawValue)"
                    + " blockers=\(ComposerSendBlocker.logLabel(for: blockers))",
                category: .composer,
                targetBoxID: box.id
            )
            return
        }
        if intent.action.commitsKeywordSubstitution && needsConversationBinding
            && pendingStore.composerBinding?.sendBinding == nil {
            dictation.discardKeywordSubstitution()
            statusText = "Choose a conversation before sending."
            return
        }
        // Accepting the command is not permission to leave its control tag in
        // the composer. Only an action that hands the draft off as a message
        // commits the held substitution; the rest keep the pre-keyword
        // transcript — see `SpeechKeywordAction.commitsKeywordSubstitution`.
        if intent.action.commitsKeywordSubstitution {
            dictation.commitKeywordSubstitution()
        } else {
            dictation.discardKeywordSubstitution()
        }
        switch intent.action {
        case .send, .sendHq, .sendClose, .sendCheckpoint:
            sendKeywordIntent(intent)
        case .cancel:
            selectedPhotoItems = []
            applyVoiceTurn(.microphoneStopped)
            dictation.resetDictationState()
            statusText = "Message cancelled."
            Task {
                await draftStore.discardCurrentDraft()
            }
        case .micOff:
            applyEarcon(.microphoneStopped)
            applyVoiceTurn(.microphoneStopped)
            statusText = "Microphone off."
        case .erase:
            selectedPhotoItems = []
            // Detach the old draft before the active voice turn restarts.
            // `startIfNeeded` snapshots the composer's current text as its seed;
            // letting the asynchronous discard run later can therefore seed the
            // new recognizer with the very message this command just erased.
            let discardedDraft = draftStore.detachCurrentDraftForDiscard()
            dictation.resetDictationState()
            applyVoiceTurn(.draftErased)
            statusText = "Message erased."
            if let discardedDraft {
                Task {
                    await draftStore.finishDiscarding(discardedDraft)
                }
            }
        }
    }

    private func sendKeywordIntent(_ intent: SpeechKeywordResult) {
        guard !needsConversationBinding || pendingStore.composerBinding?.sendBinding != nil else {
            dictation.discardKeywordSubstitution()
            statusText = "Choose a conversation before sending."
            return
        }
        applyEarcon(.voiceMessageSent(responseAlreadyActive: responseActive))
        if voicePolicy.keywordSendClosesMicrophone(intent.action) {
            applyVoiceTurn(.voiceMessageSent(closeMicrophone: true))
        }
        let audioURL = dictation.consumeRecordedAudioURL()
        let priorInput = dictation.consumeKeywordSeedText()
        submit(.voicePreparation(
            liveTranscript: intent.processedTranscript,
            priorInput: priorInput,
            action: intent.action,
            matchedPhrase: intent.matchedPhrase,
            appendsKeywordTag: true,
            audioURL: audioURL,
            closeMicrophone: intent.action == .sendClose
        ))
    }

    private func prepareVoiceSend(
        liveTranscript: String,
        priorInput: String,
        action: SpeechKeywordAction,
        matchedPhrase: String,
        appendsKeywordTag: Bool,
        audioURL: URL?,
        closeMicrophone: Bool
    ) {
        let capturedBinding = pendingStore.composerBinding
        let replacesFirstEmissionID = pendingStore.replacementFirstEmissionID(for: capturedBinding?.sendBinding)
        guard !needsConversationBinding || capturedBinding?.sendBinding != nil else {
            statusText = "Choose a conversation before sending."
            return
        }
        let snapshot = draftStore.draft
        let sendingBox = box
        isPreparingSend = true
        statusText = "Saving voice message..."
        Task {
            do {
                let preparation = try await pendingStore.stageVoicePreparation(
                    draft: snapshot,
                    liveTranscript: liveTranscript,
                    priorInput: priorInput,
                    action: action,
                    matchedPhrase: matchedPhrase,
                    appendsKeywordTag: appendsKeywordTag,
                    diarizationRequested: hqDiarizationRequested,
                    audioURL: audioURL,
                    boxID: sendingBox.id,
                    binding: capturedBinding?.sendBinding, bindingRevision: capturedBinding?.revision,
                    replacesFirstEmissionID: replacesFirstEmissionID
                )
                // Same swap as the live path: the temp recording is retained
                // rather than deleted. `stageVoicePreparation` has already
                // copied it for the HQ pass, and that copy keeps its own
                // lifecycle — this move takes the original. The preparation id
                // IS the emission id, so the recording is keyed correctly
                // before the message even exists.
                if let audioURL {
                    await VoiceAudioRetentionStore.shared.retain(
                        RetainedVoiceAudio(
                            emissionID: preparation.id.uuidString,
                            recordedAt: preparation.createdAt,
                            text: liveTranscript,
                            sessionID: sendingBox.sessionID
                        ),
                        movingFrom: audioURL,
                        boxID: sendingBox.id
                    )
                }
                await draftStore.clearForSending(boxID: sendingBox.id)
                dictation.resetDictationState()
                selectedPhotoItems = []
                focused = false
                isPreparingSend = false
                statusText = nil
                applyVoiceTurn(.voiceMessageSent(closeMicrophone: closeMicrophone))
                resumeVoicePreparation(preparation, box: sendingBox)
            } catch {
                applyEarcon(.cancelWaiting)
                isPreparingSend = false
                let message = "The voice message could not be saved."
                statusText = message
                dictation.failPreparation(message)
            }
        }
    }

    private func resumeVoicePreparations(
        _ preparations: [VoicePreparation],
        foregroundTransitionIsAuthoritative: Bool = false
    ) {
        for preparation in preparations where preparation.boxID == box.id {
            resumeVoicePreparation(
                preparation,
                box: box,
                foregroundTransitionIsAuthoritative: foregroundTransitionIsAuthoritative
            )
        }
    }

    private func resumeVoicePreparation(
        _ preparation: VoicePreparation,
        box: PairedBox,
        foregroundTransitionIsAuthoritative: Bool = false
    ) {
        guard !needsConversationBinding || preparation.binding != nil else {
            statusText = "Saved voice message needs a conversation. Restore it before sending."
            return
        }
        let applicationState = backgroundTaskApplication.applicationState
        guard VoicePreparationResumePolicy.shouldStart(
            applicationState: applicationState,
            foregroundTransitionIsAuthoritative: foregroundTransitionIsAuthoritative
        ) else {
            BoxLog.info(
                "voice HQ deferred preparation=\(preparation.id.uuidString) applicationState="
                    + HqFallbackDiagnostics.applicationStateName(applicationState),
                category: .composer,
                targetBoxID: preparation.boxID
            )
            return
        }
        guard activeVoicePreparationIDs.insert(preparation.id).inserted else {
            return
        }
        Task {
            defer { activeVoicePreparationIDs.remove(preparation.id) }
            let prepared = await prepareVoiceMessage(preparation, box: box)
            do {
                try await pendingStore.finishVoicePreparation(
                    id: preparation.id,
                    outcome: prepared
                )
                // The recording was retained at send time with the realtime
                // transcript, because that was all that existed then; the
                // message commits with this one.
                await VoiceAudioRetentionStore.shared.updateText(
                    emissionID: preparation.id.uuidString,
                    text: prepared.text,
                    boxID: preparation.boxID
                )
            } catch {
                if pendingStore.voicePreparations.contains(where: { $0.id == preparation.id }) {
                    statusText = "Voice preparation is saved and will retry."
                }
            }
        }
    }

    private func prepareVoiceMessage(
        _ preparation: VoicePreparation,
        box: PairedBox
    ) async -> VoicePreparationOutcome {
        guard let audioURL = await pendingStore.voiceAudioURL(for: preparation) else {
            BoxLog.warn(
                "voice HQ fallback preparation=\(preparation.id.uuidString) reason=no-recording-reference"
                    + " applicationState="
                    + HqFallbackDiagnostics.applicationStateName(backgroundTaskApplication.applicationState),
                category: .composer,
                targetBoxID: preparation.boxID
            )
            return .fallback(text: preparation.liveTranscript)
        }
        let startUptime = ProcessInfo.processInfo.systemUptime
        let startWallTime = Date()
        let startApplicationState = backgroundTaskApplication.applicationState
        let audioBytes = (try? audioURL.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? -1
        let backgroundHold = BackgroundExecutionHold(application: backgroundTaskApplication)
        let holdAcquired = backgroundHold.begin(name: "beebox.hq-transcription") {
            BoxLog.warn(
                "voice HQ background hold expired preparation=\(preparation.id.uuidString)",
                category: .composer,
                targetBoxID: preparation.boxID
            )
        }
        defer { backgroundHold.end() }
        if let onDevice = await transcribeOnDevice(preparation, audioURL: audioURL) {
            return onDevice
        }
        do {
            let hqResult = try await ChatAPI(box: box).transcribeAudio(fileURL: audioURL)
            // A blank HQ result must not erase the dictated words.
            guard hqResult.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false else {
                BoxLog.warn(
                    "voice HQ fallback preparation=\(preparation.id.uuidString) reason=empty-transcript",
                    category: .composer,
                    targetBoxID: preparation.boxID
                )
                statusText = "HQ transcription came back empty; sending live dictation."
                return .fallback(text: VoicePreparationResolver.text(for: preparation, hqTranscript: nil))
            }
            return .hq(
                text: VoicePreparationResolver.text(for: preparation, hqTranscript: hqResult.text),
                diarized: hqResult.diarized,
                service: hqResult.service
            )
        } catch {
            BoxLog.warn(
                HqFallbackDiagnostics.message(
                    preparation: preparation,
                    audioBytes: audioBytes,
                    elapsedMilliseconds: Int((ProcessInfo.processInfo.systemUptime - startUptime) * 1_000),
                    elapsedWallMilliseconds: Int(Date().timeIntervalSince(startWallTime) * 1_000),
                    startApplicationState: startApplicationState,
                    failureApplicationState: backgroundTaskApplication.applicationState,
                    holdAcquired: holdAcquired,
                    holdExpired: backgroundHold.expired,
                    error: error
                ),
                category: .composer,
                targetBoxID: preparation.boxID
            )
            statusText = "HQ transcription failed; sending live dictation."
            return .fallback(text: VoicePreparationResolver.text(for: preparation, hqTranscript: nil))
        }
    }

    /// The on-device HQ pass. When it produces text, that text is the HQ
    /// result and the server is not called; nil sends the caller on to the
    /// server path, which keeps its own live-transcript fallback.
    private func transcribeOnDevice(
        _ preparation: VoicePreparation,
        audioURL: URL
    ) async -> VoicePreparationOutcome? {
        let startUptime = ProcessInfo.processInfo.systemUptime
        func elapsedMilliseconds() -> Int {
            Int((ProcessInfo.processInfo.systemUptime - startUptime) * 1_000)
        }
        do {
            let result = try await OnDeviceHqTranscriber.transcribe(
                fileURL: audioURL,
                diarizationRequested: preparation.diarizationRequested == true
            )
            BoxLog.info(
                "voice HQ on-device preparation=\(preparation.id.uuidString)"
                    + " audioMs=\(Int(result.audioSeconds * 1_000)) elapsedMs=\(elapsedMilliseconds())",
                category: .composer,
                targetBoxID: preparation.boxID
            )
            return .hq(
                text: VoicePreparationResolver.text(for: preparation, hqTranscript: result.text),
                diarized: false,
                service: OnDeviceHqTranscriber.serviceName
            )
        } catch {
            let skip = error as? OnDeviceHqTranscriber.Skip ?? .failed(String(reflecting: type(of: error)))
            let message = "voice HQ on-device skipped preparation=\(preparation.id.uuidString)"
                + " reason=\(skip.logLabel) elapsedMs=\(elapsedMilliseconds())"
            switch skip {
            case .timedOut, .failed, .emptyTranscript:
                BoxLog.warn(message, category: .composer, targetBoxID: preparation.boxID)
            case .diarizationRequested, .osTooOld, .transcriberUnavailable, .unsupportedLocale, .assetsNotInstalled:
                BoxLog.info(message, category: .composer, targetBoxID: preparation.boxID)
            }
            return nil
        }
    }

    /// `retainingAudioAt` is the just-finished recording, if this send has one.
    /// The store TAKES the file (moves it), so the caller must not delete it.
    /// The emission id is generated by `enqueue`, so retention happens after
    /// the message exists rather than before.
    private func enqueueMessage(
        text: String,
        origin: NativeChatEmission.Origin,
        diarized: Bool,
        voiceKeywordAction: SpeechKeywordAction? = nil,
        retainingAudioAt audioURL: URL? = nil
    ) {
        let capturedBinding = pendingStore.composerBinding
        let replacesFirstEmissionID = pendingStore.replacementFirstEmissionID(for: capturedBinding?.sendBinding)
        guard !needsConversationBinding || capturedBinding?.sendBinding != nil else {
            statusText = "Choose a conversation before sending."
            return
        }
        let snapshot = draftStore.draft
        let sendingBoxID = box.id
        let sendingSessionID = box.sessionID
        isPreparingSend = true
        statusText = "Preparing attachments..."
        Task {
            do {
                let emission = try await pendingStore.enqueue(
                    draft: snapshot,
                    text: text,
                    origin: origin,
                    diarized: diarized,
                    boxID: sendingBoxID,
                    binding: capturedBinding?.sendBinding, bindingRevision: capturedBinding?.revision,
                    replacesFirstEmissionID: replacesFirstEmissionID
                )
                if let audioURL {
                    await VoiceAudioRetentionStore.shared.retain(
                        RetainedVoiceAudio(
                            emissionID: emission.id.uuidString,
                            recordedAt: emission.createdAt,
                            text: text,
                            // The session being composed into, captured now:
                            // the phone may have navigated elsewhere by the
                            // time an agent asks for this recording.
                            sessionID: sendingSessionID
                        ),
                        movingFrom: audioURL,
                        boxID: sendingBoxID
                    )
                }
                await draftStore.clearForSending(boxID: sendingBoxID)
                dictation.resetDictationState()
                selectedPhotoItems = []
                focused = false
                isPreparingSend = false
                statusText = nil
                if let voiceKeywordAction {
                    applyVoiceTurn(.voiceMessageSent(closeMicrophone: voiceKeywordAction == .sendClose))
                }
            } catch {
                // The send failed, so no emission id exists to key the
                // recording under; drop it rather than leave a temp file behind.
                if let audioURL {
                    try? FileManager.default.removeItem(at: audioURL)
                }
                if voiceKeywordAction != nil {
                    applyEarcon(.cancelWaiting)
                }
                isPreparingSend = false
                statusText = "An attachment could not be read."
            }
        }
    }

    /// Gates the SEND path (button, voice "send", overlapping submits).
    ///
    /// A running batch counts, so a spoken or tapped send can't race it — but it
    /// deliberately does NOT gate the text field. Typing while photos upload is
    /// the normal way to caption a batch: the introduction is read at finalize,
    /// so whatever is typed during the upload becomes the batch's note.
    private var isSending: Bool {
        sendBlockers.isEmpty == false
    }

    /// The lock's terms, individually named. `isSending` is their disjunction;
    /// the refusal copy and the wedge diagnostics both need the terms, not the
    /// verdict.
    private var sendBlockers: [ComposerSendBlocker] {
        ComposerSendBlocker.blockers(
            isPreparingSend: isPreparingSend,
            isUploadingPhotoBatch: batchProgress != nil,
            isDraftReady: draftStore.isReady
        )
    }

    /// Gates only the TEXT SURFACE. A batch in flight must not lock it — the user
    /// is expected to be writing the caption while it uploads.
    private var isTextEntryLocked: Bool {
        // Recording locks it: the live transcript is authoritative over the
        // whole field, so anything typed mid-turn is overwritten by the next
        // update with no trace. Scoped to the microphone being live (or coming
        // up), NOT to `voiceTurn.isActive` — a turn stays open across the box's
        // reply and its speech, and the composer is ordinary text entry there.
        isPreparingSend || draftStore.isReady == false || isVoiceRecording || isVoiceStarting
    }

    /// Records when each lock term engaged and logs the transitions.
    ///
    /// The field report this instrumentation answers said only "it stays in
    /// Sending" — with no way to tell which of the three terms was held, the
    /// filed mechanism was a guess (and the code contradicts it). These entries
    /// name the term and its age, which is the whole point.
    private func noteSendBlockerChange(
        from previous: [ComposerSendBlocker],
        to current: [ComposerSendBlocker]
    ) {
        let now = Date()
        let previousSet = Set(previous)
        let currentSet = Set(current)
        let heldSince = sendBlockerSince.values.min()
        for blocker in currentSet.subtracting(previousSet) {
            sendBlockerSince[blocker] = now
        }
        for blocker in previousSet.subtracting(currentSet) {
            sendBlockerSince[blocker] = nil
            warnedSendBlockers.remove(blocker)
        }
        if previous.isEmpty, current.isEmpty == false {
            BoxLog.info(
                "send lock engaged terms=\(ComposerSendBlocker.logLabel(for: current))",
                category: .composer,
                targetBoxID: box.id
            )
            return
        }
        if previous.isEmpty == false, current.isEmpty {
            let heldMs = heldSince.map { String(Int(now.timeIntervalSince($0) * 1000)) } ?? "unknown"
            BoxLog.info(
                "send lock cleared lastTerms=\(ComposerSendBlocker.logLabel(for: previous)) heldMs=\(heldMs)",
                category: .composer,
                targetBoxID: box.id
            )
            return
        }
        guard previous != current else {
            return
        }
        BoxLog.info(
            "send lock terms changed from=\(ComposerSendBlocker.logLabel(for: previous))"
                + " to=\(ComposerSendBlocker.logLabel(for: current))",
            category: .composer,
            targetBoxID: box.id
        )
    }

    /// Warns once per term that has been held past `sendBlockerWedgeSeconds`.
    /// `preparingSend` is the loudest of these: it spans a single enqueue call,
    /// so a minute of it means a staging or clear-for-sending call never
    /// returned, and the composer is wedged rather than busy.
    private func reportWedgedSendBlockers(now: Date) {
        for (blocker, since) in sendBlockerSince
        where warnedSendBlockers.contains(blocker) == false
            && now.timeIntervalSince(since) >= Self.sendBlockerWedgeSeconds {
            warnedSendBlockers.insert(blocker)
            BoxLog.warn(
                "send lock term stuck term=\(blocker.rawValue)"
                    + " heldSeconds=\(Int(now.timeIntervalSince(since)))"
                    + " terms=\(ComposerSendBlocker.logLabel(for: sendBlockers))",
                category: .composer,
                targetBoxID: box.id
            )
        }
    }

    /// A term held this long is no longer "in flight". One enqueue, one staging
    /// write, or one draft load has no legitimate reason to take a minute.
    private static let sendBlockerWedgeSeconds: TimeInterval = 60

    private func applyVoiceTurn(_ event: NativeVoiceTurnEvent) {
        switch voiceTurn.handle(event) {
        case .none:
            break
        case .startDictation:
            dictation.detectsKeywords = voiceKeywordsEnabled
            dictation.startIfNeeded(currentText: text)
        case .startDictationInterruptingSpeech:
            // The microphone opens now, not after the box finishes its sentence
            // — a person who starts talking over you expects to be heard. The
            // page owns the speech, so ask it to stop; nothing waits on that
            // answer, because a lost command must not cost the user their turn.
            dictation.detectsKeywords = voiceKeywordsEnabled
            dictation.startIfNeeded(currentText: text)
            onInterruptSpeech()
        case .stopDictation:
            dictation.stop()
        }
    }

    /// The reasons this composer is currently holding the screen awake for —
    /// derived, never accumulated, so every way a turn can end releases by the
    /// same path. `scenePhase` is part of the derivation: a backgrounded
    /// composer holds nothing, and returning to the foreground re-derives.
    private var screenAwakeReasons: Set<ScreenAwakeReason> {
        guard scenePhase == .active else {
            return []
        }
        var reasons: Set<ScreenAwakeReason> = []
        // One reason for the whole turn rather than one for the live
        // microphone: the turn stays open across the pause for the box's speech
        // and the reply streaming in before that speech starts, and those gaps
        // — nobody speaking, nobody touching — are precisely when the idle
        // timer would fire and suspend the app under the microphone it is about
        // to reopen. `isStarting` covers the permission/engine bring-up for the
        // same reason the composer wears its pending face there.
        if voiceTurn.isActive || dictation.isRecording || dictation.isStarting {
            reasons.insert(.voiceTurn)
        }
        if speechPlaybackActive {
            reasons.insert(.speechPlayback)
        }
        return reasons
    }

    private func applyScreenAwake(_ reasons: Set<ScreenAwakeReason>) {
        ScreenAwakeHold.shared.set(.voiceTurn, active: reasons.contains(.voiceTurn))
        ScreenAwakeHold.shared.set(.speechPlayback, active: reasons.contains(.speechPlayback))
    }

    private func applyEarcon(_ event: NativeEarconEvent) {
        NativeEarconPlayer.shared.execute(earconState.handle(event))
    }

    private func requestMicrophone() {
        applyEarcon(.microphoneRequested)
        // Put the keyboard away. The transcript OWNS the text field for the
        // length of the turn (every update replaces the whole text and forces
        // the caret to the end — see `setDictationTranscript`), so a keyboard
        // left standing over a field nobody can usefully type into is both a
        // confusing state and a way to lose characters. `isTextEntryLocked`
        // keeps it down for the turn.
        //
        // Both halves are needed, as the simulator showed: clearing `focused`
        // alone makes `ComposerTextView` resign — the caret goes — but the
        // keyboard STAYS ON SCREEN. Asking the window to resign whatever holds
        // it is what actually dismisses it (the same selector `RootView` uses
        // for the per-box lock).
        focused = false
        dismissKeyboard()
        applyVoiceTurn(.microphoneStarted)
    }

    /// Dismiss the keyboard whoever owns it. `focused = false` resigns the
    /// composer's own text view, which is not sufficient on its own.
    private func dismissKeyboard() {
        UIApplication.shared.sendAction(
            #selector(UIResponder.resignFirstResponder),
            to: nil,
            from: nil,
            for: nil
        )
    }

    private func stopMicrophoneWithEarcon() {
        applyEarcon(.microphoneStopped)
        applyVoiceTurn(.microphoneStopped)
    }

    private var hasSendableContent: Bool {
        hasTextContent || (sendsToConversation && draftStore.draft.images.isEmpty == false)
    }

    private var hasTextContent: Bool {
        text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false
    }

    private var sendDisabled: Bool {
        (needsConversationBinding && pendingStore.composerBinding?.sendBinding == nil)
            || isSending || hasIncompleteImages || hasIncompleteFiles || hasSendableContent == false
    }

    private var hasIncompleteImages: Bool {
        draftStore.draft.hasIncompleteImages
    }

    private var hasIncompleteFiles: Bool {
        draftStore.draft.files.contains { file in
            guard case .uploaded = file.state else {
                return true
            }
            return false
        }
    }

    private var hasUnconfirmedPendingEmission: Bool {
        sendsToConversation && pendingStore.pending.contains { emission in
            if case .pending = emission.state {
                return true
            }
            return false
        }
    }

    private var draftIsEmpty: Bool {
        draftStore.draft.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && draftStore.draft.images.isEmpty
            && draftStore.draft.files.isEmpty
            && draftStore.draft.selections.isEmpty
    }

    private func retryPendingEmission(_ emission: PendingEmission) {
        Task {
            await pendingStore.retry(id: emission.id)
        }
    }

    private func restorePendingEmission(_ emission: PendingEmission) {
        guard draftIsEmpty else {
            statusText = "Restore is available when the current draft is empty."
            return
        }
        Task {
            guard let restored = await pendingStore.takeForRestore(id: emission.id) else {
                return
            }
            await draftStore.restore(restored, boxID: emission.boxID)
            statusText = nil
        }
    }

    private func discardPendingEmission(_ emission: PendingEmission) {
        Task {
            await pendingStore.discard(id: emission.id)
        }
    }

    private var text: String {
        draftStore.draft.text
    }

    private var textBinding: Binding<String> {
        Binding(
            get: { draftStore.draft.text },
            set: { draftStore.setText($0) }
        )
    }

    private var selectionBinding: Binding<NSRangeValue> {
        Binding(
            get: { draftStore.draft.selection },
            set: { draftStore.setSelection($0) }
        )
    }

    private func loadPhotos(from items: [PhotosPickerItem]) async {
        guard items.isEmpty == false else {
            return
        }
        // Too many to ride inline: base64-ing this many photos into one
        // /chat/send is the failure this branch exists to prevent. Upload them
        // and let the agent file them instead. Mirrors the web composer's
        // `routeAddedFiles` — see docs/mobile-contract.md §8, INLINE_PHOTO_LIMIT.
        if BulkPhotoThreshold.shouldBatch(existingInline: draftStore.draft.images.count, incoming: items.count) {
            selectedPhotoItems = []
            await uploadPhotoBatch(items)
            return
        }

        for item in items {
            guard let sourceData = try? await item.loadTransferable(type: Data.self) else {
                continue
            }
            let sourceMimeType = item.supportedContentTypes
                .first(where: { $0.conforms(to: .image) })?.preferredMIMEType ?? "image/jpeg"
            await appendImage(data: sourceData, sourceMimeType: sourceMimeType)
        }
        selectedPhotoItems = []
    }

    /// Stage a large photo selection to disk, upload it as a bulk batch, and let
    /// the box deliver an `<upload>` message the agent files. The composer text
    /// rides along as the batch's introduction and is cleared once the box
    /// confirms delivery — the same "consumed on send" semantics as an ordinary
    /// message.
    private func uploadPhotoBatch(_ items: [PhotosPickerItem]) async {
        // The batch binds to a specific chat, and only the webview knows which one
        // is visible (it arrives here as the composer box's session id). Without
        // it there is nothing to deliver into, so say so rather than silently
        // falling back to the inline path that cannot carry this many.
        guard let targetSessionID = box.sessionID, targetSessionID.isEmpty == false else {
            statusText = "Send a message first, then add these photos."
            return
        }

        batchProgress = BulkUploadProgress(total: items.count, uploaded: 0, failed: 0)
        statusText = "Preparing \(items.count) photos…"

        let uploadedAt = ISO8601DateFormatter().string(from: Date())
        // NOTE deliberately not read here. It is read at finalize (below), so the
        // caption the user types WHILE the photos upload is the one that ships.
        // Photos already in the composer join this batch. Leaving them behind
        // would split one intended message: the batch would carry the whole
        // composer text as its introduction while the older photos sat in the
        // composer with nothing describing them.
        let foldedIn = await stageComposerImages(uploadedAt: uploadedAt)

        var staged = await BulkPhotoStaging.stage(
            items: items,
            uploadedAt: uploadedAt,
            onProgress: { count in
                statusText = "Preparing \(count) of \(items.count) photos…"
            }
        )
        staged.prepared.insert(contentsOf: foldedIn.prepared, at: 0)
        staged.failures.append(contentsOf: foldedIn.failures)
        // No early return when nothing staged: if photos FAILED to import, the
        // box still needs to hear about them, otherwise the user is told "none
        // could be read" and no card, message or record of the attempt exists
        // anywhere. Only a genuinely empty selection (nothing staged AND nothing
        // failed) has nothing to report.
        guard staged.prepared.isEmpty == false || staged.failures.isEmpty == false else {
            batchProgress = nil
            statusText = "None of those photos could be read."
            return
        }

        let coordinator = BulkUploadCoordinator(
            api: BulkUploadAPI(box: box),
            onProgress: { progress in
                Task { @MainActor in batchProgress = progress }
            }
        )
        // Photos that failed to import are reported to the box too. They were
        // never registered, so without this the batch card would simply not
        // mention them and the user would be told "69 uploaded" with no sign the
        // 70th ever existed.
        // The introduction is whatever is in the composer when the batch seals —
        // read on the main actor at that moment, not captured up front.
        var consumedNote = ""
        let outcome = await coordinator.run(
            items: staged.prepared,
            targetSessionID: targetSessionID,
            note: { @MainActor in
                let text = draftStore.draft.text
                consumedNote = text
                return text.isEmpty ? nil : text
            },
            importFailures: staged.failures
        )

        batchProgress = nil

        switch outcome {
        case .delivered(let uploaded, let failed),
             .accepted(let uploaded, let failed),
             .undeliverable(let uploaded, let failed):
            // Sealed every way, so the box holds the bytes AND the note: the
            // staged copies are redundant and the text has been carried away.
            // If delivery fails, the box notifies the boxholder and hands the
            // batch to the chat agent rather than this client retrying.
            BulkPhotoStaging.discard(staged.prepared)
            clearComposerTextIfUnchanged(from: consumedNote)
            if case .undeliverable = outcome {
                BoxLog.error("photo batch sealed but undeliverable photos=\(uploaded)", category: .upload)
                statusText = "\(uploaded) photos reached the box, but it could not add them to the chat."
                    + " They are kept on the box."
            } else if case .accepted = outcome {
                statusText = "\(uploaded) photos sent — the box is still processing them."
            } else {
                statusText = failed == 0
                    ? "\(uploaded) photos uploaded."
                    : "\(uploaded) photos uploaded, \(failed) failed."
            }
        case .failed(let message):
            // Never sealed, so the box does NOT have this batch. Drop the staged
            // copies (nothing can use them) but keep the text, so the user can
            // simply try again.
            BoxLog.error(
                "photo batch never sealed photos=\(staged.prepared.count)"
                    + " bytes=\(staged.prepared.reduce(0) { $0 + $1.size })"
                    + " importFailures=\(staged.failures.count): \(message)",
                category: .upload
            )
            BulkPhotoStaging.discard(staged.prepared)
            statusText = "\(message) Your message was kept — try again."
        }
    }

    /// Move the composer's existing inline photos into the batch being started,
    /// clearing only the ones that actually made it to disk.
    ///
    /// Two things are deliberate. An image whose bytes can't be read, or whose
    /// staging write fails (disk full), is LEFT IN THE COMPOSER and reported as a
    /// failure — removing it would delete the only remaining copy, since
    /// `removeImage` drops the draft's payload. And an image still `.uploading`
    /// is skipped entirely: it has no final bytes yet, so staging it would ship a
    /// half-processed image and bypass the upright re-encode.
    private func stageComposerImages(uploadedAt: String) async -> (prepared: [PreparedBulkItem], failures: [BulkUploadAPI.FailedItem]) {
        let existing = draftStore.draft.images
        guard existing.isEmpty == false else { return ([], []) }
        var staged: [PreparedBulkItem] = []
        var failures: [BulkUploadAPI.FailedItem] = []
        var stagedImageIDs: [Int] = []

        for (index, image) in existing.enumerated() {
            if case .uploading = image.state { continue }
            let displayName = "pasted-image-\(String(format: "%03d", index + 1))"
            guard let data = await draftStore.imageData(for: image, boxID: box.id) else {
                failures.append(BulkUploadAPI.FailedItem(
                    id: nil, name: displayName, reason: "The image data could not be read."
                ))
                continue
            }
            guard let item = BulkPhotoStaging.stageComposerImage(
                data: data,
                mimeType: image.mimeType,
                index: index,
                uploadedAt: uploadedAt
            ) else {
                failures.append(BulkUploadAPI.FailedItem(
                    id: nil, name: displayName, reason: "The image could not be written to disk."
                ))
                continue
            }
            staged.append(item)
            stagedImageIDs.append(image.id)
        }

        // Remove ONLY what is safely on disk; anything skipped or failed stays in
        // the composer so the user still has it.
        for id in stagedImageIDs {
            await draftStore.removeImage(id: id)
        }
        return (staged, failures)
    }


    /// Clear the composer only if it still holds the text the batch took as its
    /// introduction.
    ///
    /// A batch can take a long time, and the composer is locked while it runs —
    /// but a queued keystroke, a restored draft, or a dictation commit can still
    /// land in between. Blindly clearing would delete a message the user wrote
    /// after the batch started, which is the same silent-loss failure this whole
    /// feature exists to remove.
    private func clearComposerTextIfUnchanged(from snapshot: String) {
        guard draftStore.draft.text == snapshot else { return }
        draftStore.setText("")
    }

    private func dismissPresentedContentForLock() {
        showingActions = false
        showingPairing = false
        showingCamera = false
        showingCapture = false
        showingFileImporter = false
        detailedSelection = nil
        focused = false
        selectedPhotoItems = []
        applyVoiceTurn(.microphoneStopped)
        draftStore.setVoiceSelectionContext(transcript: "", active: false)
    }

    private func openCamera() {
        showingActions = false
        DispatchQueue.main.async {
            showingCamera = true
        }
    }

    private func pasteImage() {
        showingActions = false
        if let pngData = UIPasteboard.general.data(forPasteboardType: UTType.png.identifier) {
            Task {
                await appendImage(data: pngData, sourceMimeType: "image/png")
            }
            return
        }
        guard let image = UIPasteboard.general.image else {
            statusText = "The clipboard does not contain an image."
            return
        }
        Task {
            await appendCameraImage(image)
        }
    }

    private func openFileImporter() {
        showingActions = false
        DispatchQueue.main.async {
            showingFileImporter = true
        }
    }

    private func takeScreenshot() {
        showingActions = false
        statusText = "Capturing visible chat..."
        onTakeScreenshot()
    }

    private func importFiles(_ urls: [URL]) async {
        for url in urls {
            await importFile(url)
        }
    }

    private func importFile(_ url: URL) async {
        let accessed = url.startAccessingSecurityScopedResource()
        defer {
            if accessed {
                url.stopAccessingSecurityScopedResource()
            }
        }
        do {
            let values = try url.resourceValues(forKeys: [.contentTypeKey, .fileSizeKey])
            let size = values.fileSize ?? 0
            guard size <= ChatUploadLimits.maximumFileBytes else {
                statusText = ChatAPI.ChatAPIError.fileTooLarge.localizedDescription
                return
            }
            let name = url.lastPathComponent.isEmpty ? "attachment" : url.lastPathComponent
            let mimeType = values.contentType?.preferredMIMEType ?? "application/octet-stream"
            guard let file = await draftStore.addFile(
                from: url,
                originalName: name,
                mimeType: mimeType,
                size: size
            ) else {
                return
            }
            await uploadFile(file)
        } catch {
            statusText = "File could not be imported: \(error.localizedDescription)"
        }
    }

    private func retryFile(_ file: DraftFile) {
        Task {
            await uploadFile(file)
        }
    }

    private func uploadFile(_ file: DraftFile) async {
        await draftStore.setFileState(id: file.id, state: .uploading(progress: 0), boxID: box.id)
        guard let data = await draftStore.fileData(for: file, boxID: box.id) else {
            await draftStore.setFileState(
                id: file.id,
                state: .failed(message: "Local file data is missing."),
                boxID: box.id
            )
            return
        }
        let batch = await draftStore.ensureUploadBatchID(boxID: box.id)
        do {
            let uploaded = try await ChatAPI(box: box).uploadFile(
                data: data,
                filename: file.originalName,
                mimeType: file.mimetype,
                batch: batch,
                onProgress: { progress in
                    Task {
                        await draftStore.setFileProgress(id: file.id, progress: progress, boxID: box.id)
                    }
                }
            )
            await draftStore.markFileUploaded(id: file.id, upload: uploaded, boxID: box.id)
        } catch {
            await draftStore.setFileState(
                id: file.id,
                state: .failed(message: error.localizedDescription),
                boxID: box.id
            )
        }
    }

    private func removeFile(_ file: DraftFile) {
        Task {
            await draftStore.removeFile(id: file.id)
        }
    }

    private func removeSelection(_ selection: DraftSelection) {
        Task {
            await draftStore.removeSelection(id: selection.id)
        }
    }

    private func openPairing() {
        showingActions = false
        DispatchQueue.main.async {
            showingPairing = true
        }
    }

    private func toggleLocationSharing() {
        showingActions = false
        statusText = locationSharingEnabled ? "Turning location sharing off..." : "Requesting location..."
        onToggleLocationSharing()
    }

    private func appendCameraImage(_ image: UIImage) async {
        guard let sourceData = image.jpegData(compressionQuality: 1) else {
            statusText = "The camera image could not be prepared."
            return
        }
        await appendImage(data: sourceData, sourceMimeType: "image/jpeg")
    }

    private func appendImage(data: Data, sourceMimeType: String) async {
        guard let image = await draftStore.beginImageImport(data: data, mimeType: sourceMimeType) else {
            return
        }
        await processImage(image)
    }

    private func retryImage(_ image: DraftImage) {
        Task {
            await draftStore.setImageState(
                id: image.id,
                state: .uploading(progress: 0),
                boxID: box.id
            )
            await processImage(image)
        }
    }

    private func processImage(_ image: DraftImage) async {
        guard let sourceData = await draftStore.imageData(for: image, boxID: box.id) else {
            await draftStore.failImageImport(
                id: image.id,
                message: "Local image data is missing.",
                boxID: box.id
            )
            return
        }
        guard let encoded = ComposerImageEncoder.encode(data: sourceData, sourceMimeType: image.mimeType) else {
            await draftStore.failImageImport(
                id: image.id,
                message: "The image could not be processed.",
                boxID: box.id
            )
            return
        }
        // The returned image carries `original`; the local value predates it.
        guard let imported = await draftStore.completeImageImport(
            id: image.id,
            data: encoded.data,
            mimeType: encoded.mimeType,
            fileExtension: encoded.fileExtension,
            boxID: box.id
        ) else {
            return
        }
        await uploadImageOriginal(imported)
    }

    /// Start an original's upload again for every image whose bytes survived an
    /// interrupted one. The request cannot be resumed, but the payload is still
    /// on disk, so it can be repeated.
    private func resumeInterruptedImageOriginals() async {
        for image in draftStore.resumableImageOriginals() {
            await uploadImageOriginal(image)
        }
    }

    /// Upload the image's ORIGINAL bytes so the agent gets a file, mirroring
    /// `uploadFile(_:)`. A failure here never blocks the send: the inline copy
    /// is the primary payload and the message simply carries no path.
    private func uploadImageOriginal(_ image: DraftImage) async {
        guard let original = image.original else {
            return
        }
        await draftStore.setImageOriginalState(
            id: image.id,
            state: .uploading(progress: 0),
            boxID: box.id
        )
        guard let data = await draftStore.imageOriginalData(for: image, boxID: box.id) else {
            await draftStore.setImageOriginalState(
                id: image.id,
                state: .failed(message: "The original image data is missing."),
                boxID: box.id
            )
            BoxLog.warn(
                "image original payload missing imageID=\(image.id)",
                category: .composer,
                targetBoxID: box.id
            )
            return
        }
        let batch = await draftStore.ensureUploadBatchID(boxID: box.id)
        do {
            let uploaded = try await ChatAPI(box: box).uploadFile(
                data: data,
                filename: original.filename,
                mimeType: original.mimeType,
                batch: batch,
                onProgress: { progress in
                    Task {
                        await draftStore.setImageOriginalProgress(
                            id: image.id,
                            progress: progress,
                            boxID: box.id
                        )
                    }
                }
            )
            await draftStore.markImageOriginalUploaded(
                id: image.id,
                path: uploaded.path,
                boxID: box.id
            )
        } catch {
            await draftStore.setImageOriginalState(
                id: image.id,
                state: .failed(message: error.localizedDescription),
                boxID: box.id
            )
            BoxLog.warn(
                "image original upload failed imageID=\(image.id) bytes=\(data.count)"
                    + " mime=\(original.mimeType): \(error.localizedDescription)",
                category: .composer,
                targetBoxID: box.id
            )
        }
    }
}

enum HqFallbackDiagnostics {
    static func message(
        preparation: VoicePreparation,
        audioBytes: Int,
        elapsedMilliseconds: Int,
        elapsedWallMilliseconds: Int,
        startApplicationState: UIApplication.State,
        failureApplicationState: UIApplication.State,
        holdAcquired: Bool,
        holdExpired: Bool,
        error: Error,
        now: Date = Date()
    ) -> String {
        let preparationAgeMilliseconds = max(0, Int(now.timeIntervalSince(preparation.createdAt) * 1_000))
        var fields = [
            "voice HQ fallback",
            "preparation=\(preparation.id.uuidString)",
            "preparationAgeMs=\(preparationAgeMilliseconds)",
            "audioBytes=\(audioBytes)",
            "elapsedMs=\(max(0, elapsedMilliseconds))",
            "elapsedWallMs=\(max(0, elapsedWallMilliseconds))",
            "startApplicationState=\(applicationStateName(startApplicationState))",
            "failureApplicationState=\(applicationStateName(failureApplicationState))",
            "holdAcquired=\(holdAcquired)",
            "holdExpired=\(holdExpired)",
            "errorType=\(String(reflecting: type(of: error)))",
        ]
        if let urlError = error as? URLError {
            fields.append("urlErrorCode=\(urlError.code.rawValue)")
        }
        if let apiError = error as? ChatAPI.ChatAPIError,
           case .server(_, let status, let permanent, let code) = apiError {
            fields.append("httpStatus=\(status.map(String.init) ?? "none")")
            fields.append("serverCode=\(code ?? "none")")
            fields.append("permanent=\(permanent.map(String.init) ?? "none")")
        }
        if !(error is URLError), !(error is ChatAPI.ChatAPIError) {
            let nsError = error as NSError
            fields.append("errorDomain=\(nsError.domain)")
            fields.append("errorCode=\(nsError.code)")
        }
        return fields.joined(separator: " ")
    }

    static func applicationStateName(_ state: UIApplication.State) -> String {
        switch state {
        case .active: "active"
        case .inactive: "inactive"
        case .background: "background"
        @unknown default: "unknown"
        }
    }
}

enum VoicePreparationResumePolicy {
    static func shouldStart(
        applicationState: UIApplication.State,
        foregroundTransitionIsAuthoritative: Bool = false
    ) -> Bool {
        foregroundTransitionIsAuthoritative || applicationState == .active
    }
}

/// The individual terms of the composer's `isSending` lock, named.
///
/// Two callers need the same classification and neither can work from a single
/// boolean: the spoken-command refusal has to say what is actually blocking
/// (only the photo-batch term is reliably transient), and the diagnostics have
/// to name the stuck term after the phone is disconnected — the raw `isSending`
/// bool told an earlier field report nothing, which is why this exists.
enum ComposerSendBlocker: String, CaseIterable, Hashable {
    /// A send/stage call is in flight. It should span one enqueue.
    case preparingSend
    /// A bulk photo batch is uploading. The one term with a real, visible
    /// end — progress is on screen and the network drives it.
    case photoBatchUploading
    /// The draft store has not finished loading this box's draft. True from
    /// launch until activation completes, so it is also the default state.
    case draftNotReady

    static func blockers(
        isPreparingSend: Bool,
        isUploadingPhotoBatch: Bool,
        isDraftReady: Bool
    ) -> [ComposerSendBlocker] {
        var blockers: [ComposerSendBlocker] = []
        if isPreparingSend {
            blockers.append(.preparingSend)
        }
        if isUploadingPhotoBatch {
            blockers.append(.photoBatchUploading)
        }
        if isDraftReady == false {
            blockers.append(.draftNotReady)
        }
        return blockers
    }

    /// What a refused spoken command says. Only the photo term promises the
    /// wait is short, because only it has a visible endpoint: "try again in a
    /// moment" was previously said for every term, including ones that in the
    /// field never cleared at all.
    static func voiceRefusalStatus(for blockers: [ComposerSendBlocker]) -> String {
        if blockers.contains(.photoBatchUploading) {
            return "Photos are still uploading — try again when they finish."
        }
        if blockers.contains(.preparingSend) {
            return "Still saving the last message — voice commands stay off until it finishes."
        }
        if blockers.contains(.draftNotReady) {
            return "The draft has not finished loading — voice commands stay off until it does."
        }
        return "Voice commands are unavailable right now."
    }

    static func logLabel(for blockers: [ComposerSendBlocker]) -> String {
        blockers.isEmpty ? "none" : blockers.map(\.rawValue).joined(separator: ",")
    }
}

struct EncodedComposerImage {
    var data: Data
    var mimeType: String
    var fileExtension: String
}

enum ComposerImageEncoder {
    static let maximumDimension: CGFloat = 1_920

    static func encode(data: Data, sourceMimeType: String) -> EncodedComposerImage? {
        guard let image = UIImage(data: data) else {
            return nil
        }
        return encode(image: image, sourceMimeType: sourceMimeType)
    }

    static func encode(image: UIImage, sourceMimeType: String) -> EncodedComposerImage? {
        let longestSide = max(image.size.width, image.size.height)
        let scale = longestSide > maximumDimension ? maximumDimension / longestSide : 1
        let targetSize = CGSize(
            width: max(1, round(image.size.width * scale)),
            height: max(1, round(image.size.height * scale))
        )
        let preservesPNG = sourceMimeType.lowercased() == "image/png"
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = preservesPNG == false
        let bounds = CGRect(origin: .zero, size: targetSize)
        let normalized = UIGraphicsImageRenderer(size: targetSize, format: format).image { _ in
            if preservesPNG == false {
                UIColor.white.setFill()
                UIRectFill(bounds)
            }
            image.draw(in: bounds)
        }
        if preservesPNG, let data = normalized.pngData() {
            return EncodedComposerImage(data: data, mimeType: "image/png", fileExtension: "png")
        }
        guard let data = normalized.jpegData(compressionQuality: 0.85) else {
            return nil
        }
        return EncodedComposerImage(data: data, mimeType: "image/jpeg", fileExtension: "jpg")
    }
}

enum CameraImageEncoder {
    static func jpegData(from image: UIImage) -> Data? {
        ComposerImageEncoder.encode(image: image, sourceMimeType: "image/jpeg")?.data
    }
}

private struct ImageAttachmentStrip: View {
    var images: [DraftImage]
    @ObservedObject var draftStore: ComposerDraftStore
    var onRetry: (DraftImage) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(images) { image in
                    VStack(spacing: 3) {
                        ZStack(alignment: .topTrailing) {
                            DraftImageThumbnail(image: image, draftStore: draftStore)
                                .frame(width: 58, height: 58)
                                .clipShape(RoundedRectangle(cornerRadius: 8))
                                .overlay {
                                    RoundedRectangle(cornerRadius: 8)
                                        .stroke(.separator, lineWidth: 1)
                                }
                            Button {
                                Task {
                                    await draftStore.removeImage(id: image.id)
                                }
                            } label: {
                                Image(systemName: "xmark.circle.fill")
                                    .symbolRenderingMode(.palette)
                                    .foregroundStyle(.white, .black.opacity(0.65))
                            }
                            .frame(width: 44, height: 44, alignment: .topTrailing)
                            .accessibilityLabel("Remove photo \(image.id)")
                            if case .uploading = image.state {
                                ProgressView()
                                    .padding(5)
                                    .background(.regularMaterial, in: Circle())
                                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
                            } else if case .failed(let message) = image.state {
                                Button {
                                    onRetry(image)
                                } label: {
                                    Image(systemName: "arrow.clockwise.circle.fill")
                                        .symbolRenderingMode(.palette)
                                        .foregroundStyle(.white, .red)
                                }
                                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
                                .frame(minWidth: 44, minHeight: 44)
                                .accessibilityLabel("Retry photo \(image.id)")
                                .accessibilityHint(message)
                            }
                        }
                        if case .failed = image.state {
                            Text("Failed")
                                .font(.caption2)
                                .foregroundStyle(.red)
                        }
                    }
                }
            }
        }
    }
}

private struct DraftImageThumbnail: View {
    var image: DraftImage
    @ObservedObject var draftStore: ComposerDraftStore
    @State private var uiImage: UIImage?

    var body: some View {
        Group {
            if let uiImage {
                Image(uiImage: uiImage)
                    .resizable()
                    .scaledToFill()
            } else {
                Image(systemName: "photo")
                    .font(.title2)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(.thinMaterial)
            }
        }
        .accessibilityLabel("Photo \(image.id)")
        .accessibilityValue(accessibilityStatus)
        .task(id: image.filename) {
            guard let data = await draftStore.imageData(for: image) else {
                return
            }
            uiImage = UIImage(data: data)
        }
    }

    private var accessibilityStatus: String {
        // The original's upload is deliberately invisible here: it is a silent
        // bonus, and a failure costs the message its path, nothing the user acts on.
        switch image.state {
        case .local:
            "Ready"
        case .uploading(let progress):
            "Processing \(Int(progress * 100)) percent"
        case .uploaded:
            "Uploaded"
        case .failed(let message):
            "Failed: \(message)"
        }
    }
}

private struct FileAttachmentList: View {
    var files: [DraftFile]
    var onRetry: (DraftFile) -> Void
    var onRemove: (DraftFile) -> Void

    var body: some View {
        VStack(spacing: 8) {
            ForEach(files) { file in
                HStack(spacing: 10) {
                    Image(systemName: "doc")
                        .font(.title3)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(file.originalName)
                            .font(.subheadline)
                            .lineLimit(1)
                        Text(status(for: file))
                            .font(.caption)
                            .foregroundStyle(statusColor(for: file))
                            .lineLimit(2)
                    }
                    Spacer()
                    if case .uploading(let progress) = file.state {
                        ProgressView(value: progress)
                            .frame(width: 54)
                    } else if canRetry(file) {
                        Button("Retry") {
                            onRetry(file)
                        }
                        .font(.caption)
                        .frame(minWidth: 44, minHeight: 44)
                    }
                    Button {
                        onRemove(file)
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                    }
                    .frame(width: 44, height: 44)
                    .accessibilityLabel("Remove \(file.originalName)")
                }
                .padding(10)
                .background(.quaternary, in: RoundedRectangle(cornerRadius: 8))
            }
        }
    }

    private func status(for file: DraftFile) -> String {
        switch file.state {
        case .local:
            "Waiting to upload"
        case .uploading(let progress):
            "Uploading \(Int(progress * 100))%"
        case .uploaded:
            ByteCountFormatter.string(fromByteCount: Int64(file.size), countStyle: .file)
        case .failed(let message):
            message
        }
    }

    private func statusColor(for file: DraftFile) -> Color {
        if case .failed = file.state {
            return .red
        }
        return .secondary
    }

    private func canRetry(_ file: DraftFile) -> Bool {
        switch file.state {
        case .local, .failed:
            true
        case .uploading, .uploaded:
            false
        }
    }
}

private struct PendingEmissionList: View {
    var emissions: [PendingEmission]
    var voicePreparations: [VoicePreparation]
    var activeVoicePreparationIDs: Set<UUID>
    /// Wall clock the pending rows age against; the owner refreshes it.
    var referenceDate: Date
    var canRestore: Bool
    var onBindVoice: (VoicePreparation) -> Void
    var onRetry: (PendingEmission) -> Void
    var onRestore: (PendingEmission) -> Void
    var onDiscard: (PendingEmission) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(voicePreparations) { preparation in
                HStack(spacing: 8) {
                    if preparation.binding == nil {
                        Button("Send saved voice message to this conversation") { onBindVoice(preparation) }
                    } else if activeVoicePreparationIDs.contains(preparation.id) {
                        ProgressView()
                    } else {
                        Image(systemName: "clock")
                            .foregroundStyle(.secondary)
                    }
                    Text(voicePreparationStatus(preparation))
                        .font(.caption)
                        .lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            ForEach(emissions) { emission in
                switch emission.state {
                case .pending where EmissionRedeliveryPolicy.isLongPending(
                    createdAt: emission.createdAt,
                    now: referenceDate
                ):
                    // Still `pending` — redelivery keeps retrying underneath.
                    // The user gets a decision, not a manufactured failure, so
                    // Retry is deliberately absent.
                    VStack(alignment: .leading, spacing: 6) {
                        Label(
                            "Still waiting for the box to confirm this message.",
                            systemImage: "clock.badge.exclamationmark"
                        )
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        HStack(spacing: 12) {
                            Button("Restore") { onRestore(emission) }
                                .disabled(canRestore == false)
                                .frame(minHeight: 44)
                            Button("Discard", role: .destructive) { onDiscard(emission) }
                                .frame(minHeight: 44)
                        }
                        .font(.caption.weight(.semibold))
                    }
                case .pending:
                    HStack(spacing: 8) {
                        ProgressView()
                        Text("Sending message…")
                            .font(.caption)
                            .lineLimit(1)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                case .rejected(let reason):
                    VStack(alignment: .leading, spacing: 6) {
                        Label(reason, systemImage: "exclamationmark.triangle.fill")
                            .font(.caption)
                            .foregroundStyle(.red)
                        HStack(spacing: 12) {
                            Button(emission.binding == nil ? "Send to this conversation" : "Retry") { onRetry(emission) }
                                .frame(minHeight: 44)
                            Button("Restore") { onRestore(emission) }
                                .disabled(canRestore == false)
                                .frame(minHeight: 44)
                            Button("Discard", role: .destructive) { onDiscard(emission) }
                                .frame(minHeight: 44)
                        }
                        .font(.caption.weight(.semibold))
                    }
                }
            }
        }
        .padding(10)
        .background(.quaternary, in: RoundedRectangle(cornerRadius: 10))
    }

    private func voicePreparationStatus(_ preparation: VoicePreparation) -> String {
        if preparation.binding == nil {
            return "Choose a conversation first."
        }
        if activeVoicePreparationIDs.contains(preparation.id) {
            return "Improving voice transcription…"
        }
        return "Voice message saved; transcription will resume in the app."
    }
}

private struct SelectionAttachmentList: View {
    var selections: [DraftSelection]
    var onOpen: (DraftSelection) -> Void
    var onRemove: (DraftSelection) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(selections) { selection in
                    HStack(spacing: 6) {
                        Button {
                            onOpen(selection)
                        } label: {
                            Label(selection.sourceLabel, systemImage: selection.figure == nil ? "text.quote" : "scope")
                                .font(.caption)
                                .lineLimit(1)
                        }
                        .buttonStyle(.plain)
                        .frame(minHeight: 44)
                        .accessibilityLabel("Show selection from \(selection.sourceLabel)")
                        Button {
                            onRemove(selection)
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                        }
                        .buttonStyle(.plain)
                        .frame(width: 44, height: 44)
                        .accessibilityLabel("Remove selection from \(selection.sourceLabel)")
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .background(.quaternary, in: Capsule())
                }
            }
        }
    }
}

private struct SelectionDetailView: View {
    var selection: DraftSelection
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section("Source") {
                    Text(selection.sourceLabel)
                    Text(selection.position)
                        .foregroundStyle(.secondary)
                }
                if let figure = selection.figure {
                    Section("Figure at that moment") {
                        Text(figure.state)
                            .textSelection(.enabled)
                    }
                    if let host = figure.host {
                        Section("Embedded in") {
                            Text(host.ref ?? "Chat")
                            Text(host.position)
                                .foregroundStyle(.secondary)
                        }
                    }
                } else {
                    Section("Selected text") {
                        Text(selection.text)
                            .textSelection(.enabled)
                    }
                }
            }
            .navigationTitle("Selection")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    // Same confirm affordance as the app's other sheets.
                    Button {
                        dismiss()
                    } label: {
                        Label("Done", systemImage: "checkmark")
                            .labelStyle(.iconOnly)
                    }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}
