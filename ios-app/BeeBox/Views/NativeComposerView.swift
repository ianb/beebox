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
    /// Fixture screens only: draw the button for a turn paused by speech.
    var pausedForSpeechOverride = false
    var initiallyFocused = false
    var initialDetailedSelection: DraftSelection?

    @Environment(\.scenePhase) private var scenePhase
    @EnvironmentObject private var store: PairedBoxStore
    @EnvironmentObject private var boxLockManager: BoxLockManager
    @State private var selectedPhotoItems: [PhotosPickerItem] = []
    @State private var statusText: String?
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
                // A refusal on screen follows what is still blocking.
                if previous.isEmpty == false, statusText == ComposerSendBlocker.refusalStatus(for: previous) {
                    statusText = current.isEmpty ? nil : ComposerSendBlocker.refusalStatus(for: current)
                }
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
        .onChange(of: dictation.transcript) { oldValue, newValue in
            // The last words can arrive after the recording ended. By then the
            // person may have typed, and typed text is never replaced.
            if dictation.isRecording || SpeechDictation.sameWords(draftStore.draft.text, oldValue) {
                draftStore.setDictationTranscript(newValue)
            }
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
            // Nil by now when an edit in the same update abandoned the command.
            guard let newValue, dictation.keywordIntent != nil else {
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
            uploadWaitingFiles()
            if initiallyFocused {
                focused = true
            }
            if let initialDetailedSelection {
                detailedSelection = initialDetailedSelection
            }
        }
        .onChange(of: selectedPhotoItems) { _, newValue in
            guard newValue.isEmpty == false else {
                return
            }
            draftStore.add { _ in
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
            uploadWaitingFiles()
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
            draftStore.add { addID in
                await appendImage(data: data, sourceMimeType: "image/png", addID: addID)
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
                draftStore.add { addID in
                    await appendCameraImage(image, addID: addID)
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
            draftStore.add { addID in
                await importFiles(urls, addID: addID)
            }
        }
        .sheet(item: $detailedSelection) { selection in
            SelectionDetailView(selection: selection)
        }
    }

    private var composerSurface: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let visibleStatusText {
                HStack(spacing: 8) {
                    Text(visibleStatusText)
                        .foregroundStyle(.secondary)
                    if draftStore.draft.photoImport != nil {
                        Button("Cancel", action: cancelPhotoImport)
                            .frame(minWidth: 44, minHeight: 44)
                            .accessibilityLabel("Stop adding photos")
                    }
                }
                    .font(.caption)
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
        // Reading a large selection takes real time, and a silent composer
        // during it reads as a hang.
        voiceStateOverrideMessage
            ?? dictation.errorMessage
            ?? dictation.preparationMessage
            ?? statusText
            ?? photoImportText
            ?? (draftStore.isAdding ? "Adding attachment…" : nil)
            ?? draftStore.restoreNotice
            ?? (sendsToConversation ? pendingStore.notice : nil)
    }

    private var photoImportText: String? {
        draftStore.draft.photoImport.map { "Adding photos — \($0.finished) of \($0.picked)" }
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
        } else if isVoicePausedForSpeech {
            pausedMicrophoneButton
        } else if voiceTurn.isActive || isVoiceRecording || isVoiceStarting {
            if isVoiceRecording == false, isVoiceStarting {
                startingDictationButton
            } else {
                composerButton(
                    systemImage: "stop.fill",
                    accessibilityLabel: "Stop continuous dictation",
                    controlID: "bbx-composer-stop-dictation",
                    does: "ends the dictation turn and keeps what was heard in the composer",
                    // Solid red only while the phone listens, as on the web.
                    foregroundStyle: isVoiceRecording ? .white : .red,
                    backgroundStyle: isVoiceRecording ? .red : Color(uiColor: .tertiarySystemFill),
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
            foregroundStyle: .white,
            backgroundStyle: .accentColor,
            action: requestMicrophone
        )
        .disabled(callActive)
        .accessibilityHint(voiceKeywordAccessibilityHint)
    }

    /// Not during a call, which owns the microphone: the tap would open it.
    private var isVoicePausedForSpeech: Bool {
        pausedForSpeechOverride || (voiceTurn.isPausedForSpeech && callActive == false
            && isVoiceRecording == false && isVoiceStarting == false)
    }

    /// The web composer's paused face. A tap is a press on record: the speech
    /// stops, the microphone opens, and the turn carries on.
    private var pausedMicrophoneButton: some View {
        let label = "Paused while the box speaks. Tap to stop the speech and talk."
        return Button(action: requestMicrophone) {
            PausedMicrophoneFace()
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .controlAnchor(
            "bbx-composer-mic",
            label: label,
            does: "resumes dictation — recording is paused while the box speaks; "
                + "tap to stop the speech and pick the mic back up"
        )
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
        let blockers = draftStore.blockers(for: .send, isPreparingSend: isPreparingSend)
        guard blockers.isEmpty else {
            statusText = ComposerSendBlocker.refusalStatus(for: blockers)
            return
        }
        guard sendDisabled == false else {
            return
        }
        // Words typed or changed after the recording ended are not in the
        // recording, so its HQ text must not take their place: the text goes as
        // it stands. The web composer has the same rule (`voice-edit.ts`).
        let editedAfterDictation = isVoiceRecording == false
            && SpeechDictation.sameWords(message, dictation.transcript) == false
        if voiceTurn.isActive || isVoiceRecording {
            stopMicrophoneWithEarcon()
        } else {
            applyVoiceTurn(.microphoneStopped)
        }
        let origin: NativeChatEmission.Origin = dictation.hasDictatedText ? .voice : .typed
        let audioURL = origin == .voice ? dictation.consumeRecordedAudioURL() : nil
        if origin == .voice, editedAfterDictation == false {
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
        // A spoken send asks the same question as the Send button, before the
        // draft or the dictation is consumed: a message saved with an
        // unfinished file could never be delivered, and it would hold up every
        // message after it. The other commands stop only for the lock.
        let blockers = draftStore.blockers(for: intent.action, isPreparingSend: isPreparingSend)
        if blockers.isEmpty == false {
            // The tag substitution is still held inside `dictation` — nothing of
            // this command has touched the composer, and dropping it here is what
            // keeps `<erase-message …/>` (and the spoken words that produced it)
            // out of a draft whose command never ran.
            dictation.discardKeywordSubstitution()
            statusText = ComposerSendBlocker.refusalStatus(for: blockers)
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
        // commits the held substitution; the rest keep the transcript
        // without the command words — see `SpeechKeywordAction.commitsKeywordSubstitution`.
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

    /// The composer itself is busy. Unfinished attachments block a send but not
    /// this: the person keeps writing and adding while they upload.
    private var isSending: Bool {
        sendBlockers.contains(where: \.isLock)
    }

    /// Everything that keeps this draft from being sent, tapped or spoken.
    private var sendBlockers: [ComposerSendBlocker] {
        draftStore.sendBlockers(isPreparingSend: isPreparingSend)
    }

    /// Gates only the TEXT SURFACE.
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
        where blocker.isLock && warnedSendBlockers.contains(blocker) == false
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
            || sendBlockers.isEmpty == false || hasSendableContent == false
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
            && draftStore.draft.photoImport == nil
            && draftStore.isAdding == false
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
        selectedPhotoItems = []
        statusText = nil
        let outcome = await draftStore.importPhotos(count: items.count) { index in
            try await PickedPhotoFile.read(items[index])
        }
        if let failureStatus = outcome.failureStatus {
            statusText = failureStatus
        }
        uploadWaitingFiles()
        for image in outcome.images
        where draftStore.draft.images.contains(where: { $0.filename == image.filename }) {
            await processImage(image)
        }
    }

    private func cancelPhotoImport() {
        Task {
            if let status = await draftStore.cancelPhotoImport() {
                statusText = status
            }
        }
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
            draftStore.add { addID in
                await appendImage(data: pngData, sourceMimeType: "image/png", addID: addID)
            }
            return
        }
        guard let image = UIPasteboard.general.image else {
            statusText = "The clipboard does not contain an image."
            return
        }
        draftStore.add { addID in
            await appendCameraImage(image, addID: addID)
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

    private func importFiles(_ urls: [URL], addID: UUID) async {
        for url in urls {
            await importFile(url, addID: addID)
        }
        uploadWaitingFiles()
    }

    private func importFile(_ url: URL, addID: UUID) async {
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
            _ = await draftStore.addFile(
                from: url,
                originalName: name,
                mimeType: mimeType,
                size: size,
                addID: addID
            )
        } catch {
            statusText = "File could not be imported: \(error.localizedDescription)"
        }
    }

    private func retryFile(_ file: DraftFile) {
        Task {
            await draftStore.retryFile(filename: file.filename, boxID: box.id)
        }
    }

    private func uploadWaitingFiles() {
        let api = ChatAPI(box: box)
        draftStore.uploadWaitingFiles(boxID: box.id) { name, mimeType, data, batch, onProgress in
            try await api.uploadFile(
                data: data,
                filename: name,
                mimeType: mimeType,
                batch: batch,
                onProgress: onProgress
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

    private func appendCameraImage(_ image: UIImage, addID: UUID) async {
        guard let sourceData = image.jpegData(compressionQuality: 1) else {
            statusText = "The camera image could not be prepared."
            return
        }
        await appendImage(data: sourceData, sourceMimeType: "image/jpeg", addID: addID)
    }

    private func appendImage(data: Data, sourceMimeType: String, addID: UUID) async {
        guard let image = await draftStore.beginImageImport(data: data, mimeType: sourceMimeType, addID: addID) else {
            return
        }
        await processImage(image)
    }

    private func retryImage(_ image: DraftImage) {
        Task {
            await draftStore.setImageState(
                filename: image.filename,
                state: .uploading(progress: 0),
                boxID: box.id
            )
            await processImage(image)
        }
    }

    private func processImage(_ image: DraftImage) async {
        guard let sourceData = await draftStore.imageData(for: image, boxID: box.id) else {
            await draftStore.failImageImport(
                filename: image.filename,
                message: "Local image data is missing.",
                boxID: box.id
            )
            return
        }
        guard let encoded = ComposerImageEncoder.encode(data: sourceData, sourceMimeType: image.mimeType) else {
            await draftStore.failImageImport(
                filename: image.filename,
                message: "The image could not be processed.",
                boxID: box.id
            )
            return
        }
        guard await draftStore.completeImageImport(
            filename: image.filename,
            data: encoded.data,
            mimeType: encoded.mimeType,
            fileExtension: encoded.fileExtension,
            boxID: box.id
        ) != nil else {
            return
        }
        uploadWaitingFiles()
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

/// What keeps the composer's draft from being sent, named.
///
/// The refusal has to say what is actually blocking, and the diagnostics have
/// to name a stuck term after the phone is disconnected.
enum ComposerSendBlocker: String, CaseIterable, Hashable {
    /// A send/stage call is in flight. It should span one enqueue.
    case preparingSend
    /// The draft store has not finished loading this box's draft. True from
    /// launch until activation completes, so it is also the default state.
    case draftNotReady
    /// An attachment needs the person: waiting will not finish it.
    case attachmentFailed
    /// An attachment is still being read into the draft, or an inline photo is processing.
    /// An inline photo whose original FAILED does not count: the message goes
    /// out with the pixels and no file line.
    case attachmentsLoading
    case filesUploading

    /// The composer itself is busy, so its controls stop too.
    var isLock: Bool {
        self == .preparingSend || self == .draftNotReady
    }

    static func blockers(
        isPreparingSend: Bool,
        isDraftReady: Bool,
        isAdding: Bool,
        draft: ComposerDraft
    ) -> [ComposerSendBlocker] {
        var found: Set<ComposerSendBlocker> = []
        if isPreparingSend {
            found.insert(.preparingSend)
        }
        if isDraftReady == false {
            found.insert(.draftNotReady)
        }
        if isAdding || draft.photoImport != nil {
            found.insert(.attachmentsLoading)
        }
        for image in draft.images {
            switch image.state {
            case .local:
                if case .uploading = image.original?.state {
                    found.insert(.attachmentsLoading)
                }
            case .uploading, .uploaded:
                found.insert(.attachmentsLoading)
            case .failed:
                found.insert(.attachmentFailed)
            }
        }
        for file in draft.files {
            switch file.state {
            case .uploaded:
                break
            case .local, .uploading:
                found.insert(.filesUploading)
            case .failed:
                found.insert(.attachmentFailed)
            }
        }
        return allCases.filter(found.contains)
    }

    /// The blockers that stop one spoken command. Only a send needs the
    /// attachments finished; erasing or canceling the draft does not.
    static func blocking(
        _ action: SpeechKeywordAction,
        blockers: [ComposerSendBlocker]
    ) -> [ComposerSendBlocker] {
        action.commitsKeywordSubstitution ? blockers : blockers.filter(\.isLock)
    }

    /// What a refused send says. It promises an end only for work that ends by
    /// itself.
    static func refusalStatus(for blockers: [ComposerSendBlocker]) -> String {
        switch allCases.first(where: blockers.contains) {
        case .preparingSend:
            "Still saving the last message — voice commands stay off until it finishes."
        case .draftNotReady:
            "The draft has not finished loading — voice commands stay off until it does."
        case .attachmentFailed:
            "An attachment failed. Retry it or remove it, then send."
        case .attachmentsLoading:
            "Attachments are still being added — send when they finish."
        case .filesUploading:
            "Files are still uploading — send when they finish."
        case nil:
            "This message cannot be sent right now."
        }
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
        case .failed:
            true
        case .local, .uploading, .uploaded:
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

/// A half-strength microphone with a small pause mark, pulsing as the web's
/// `animate-pulse` does (2s, down to half and back) unless Reduce Motion is on.
private struct PausedMicrophoneFace: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Image(systemName: "mic.fill")
            .font(.system(size: 25, weight: .semibold))
            .foregroundStyle(.white)
            .frame(width: 58, height: 58)
            .background(Color.accentColor.opacity(0.5), in: Circle())
            .overlay(alignment: .bottomTrailing) {
                Image(systemName: "pause.fill")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundStyle(Color.accentColor)
                    .frame(width: 21, height: 21)
                    .background(.white, in: Circle())
            }
            .phaseAnimator(reduceMotion ? [1.0] : [1.0, 0.5]) { face, opacity in
                face.opacity(opacity)
            } animation: { _ in
                .timingCurve(0.4, 0, 0.6, 1, duration: 1)
            }
    }
}
