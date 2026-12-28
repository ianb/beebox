import AVFAudio
import Foundation
import Speech

enum NativeVoiceTurnCommand: Equatable {
    case none
    case startDictation
    /// Start dictating AND tell the page to stop speaking (contract §4.9).
    /// Only an explicit press produces this: the user talking over the box is
    /// barge-in, while every automatic reopen — after speech ends, after a
    /// send, after an erase — is the system resuming and must not cut the box
    /// off mid-sentence.
    case startDictationInterruptingSpeech
    case stopDictation
}

enum NativeVoiceTurnEvent: Equatable {
    case microphoneStarted
    case microphoneStopped
    case draftErased
    case voiceMessageSent(closeMicrophone: Bool)
    case speechPlaybackChanged(playing: Bool)
    /// Dictation entered `.failed` — a denied permission, an audio-engine
    /// failure, a phone call, a route change, a send that could not be saved.
    /// The microphone is already down in every one of those, so the turn is
    /// over: it must not sit "active" waiting to reopen on the next silence.
    case dictationFailed
    /// Dictation went idle without reporting a failure and without a start
    /// pending. Not every way a recognizer can stop announces itself: an audio
    /// session that never associates, a route change that ends the recording,
    /// a start cancelled below the turn. `.dictationFailed` covers the ones
    /// that say so; this covers the ones that just stop.
    case dictationWentIdle
}

struct NativeVoiceTurnState: Equatable {
    private(set) var isActive = false
    private var speechPlaybackActive = false
    /// Set while this turn's microphone is held closed *because* the box is
    /// speaking, so the `playing:false` edge resumes exactly the mic it
    /// deferred. Without it a barge-in resumes itself: stopping the speech
    /// produces that same edge, and the resume would race the start the press
    /// already commanded.
    private var waitingForSpeech = false

    /// The turn is open and the box is speaking, so nothing is being heard.
    /// `.microphoneStarted` (a tap) leaves this state without ending the turn.
    var isPausedForSpeech: Bool {
        isActive && waitingForSpeech
    }

    mutating func handle(_ event: NativeVoiceTurnEvent) -> NativeVoiceTurnCommand {
        switch event {
        case .microphoneStarted:
            isActive = true
            waitingForSpeech = false
            return speechPlaybackActive ? .startDictationInterruptingSpeech : .startDictation
        case .microphoneStopped:
            isActive = false
            waitingForSpeech = false
            return .stopDictation
        case .draftErased:
            guard isActive else {
                return .none
            }
            return deferUnlessSilent(.startDictation)
        case .voiceMessageSent(let closeMicrophone):
            if closeMicrophone {
                isActive = false
                waitingForSpeech = false
                return .stopDictation
            }
            isActive = true
            return deferUnlessSilent(.startDictation)
        case .dictationFailed:
            isActive = false
            waitingForSpeech = false
            // No `.stopDictation`: whatever failed already tore the recognizer
            // down, and re-issuing the command would only re-run that teardown.
            return .none
        case .dictationWentIdle:
            // A turn holding the microphone closed while the box speaks is idle
            // ON PURPOSE and must survive to reopen — that pause is the whole
            // point of `waitingForSpeech`. Any other idle means the recognizer
            // is down and this turn is over.
            //
            // Without this the turn sat active indefinitely: the composer
            // offered to stop a recording that was not happening, over a text
            // field its own lock had already released, with the screen held
            // awake for a turn nobody was in. Like `.dictationFailed`, it
            // issues no `.stopDictation` — the recognizer is already down.
            guard isActive, waitingForSpeech == false else {
                return .none
            }
            isActive = false
            return .none
        case .speechPlaybackChanged(let playing):
            guard playing != speechPlaybackActive else {
                return .none
            }
            speechPlaybackActive = playing
            guard isActive else {
                return .none
            }
            if playing {
                waitingForSpeech = true
                return .stopDictation
            }
            guard waitingForSpeech else {
                return .none
            }
            waitingForSpeech = false
            return .startDictation
        }
    }

    /// Issue `command` if the box is silent; otherwise record that this turn is
    /// waiting on the speech it must not talk over. Only the automatic reopens
    /// go through here — an explicit press interrupts instead.
    private mutating func deferUnlessSilent(_ command: NativeVoiceTurnCommand) -> NativeVoiceTurnCommand {
        guard speechPlaybackActive else {
            return command
        }
        waitingForSpeech = true
        return .none
    }
}

enum VoiceCompositionState: Equatable {
    case idle
    case requestingPermission
    case recording
    case preparingHQ
    case editableResult
    case failed(message: String)
}

enum VoiceCompositionEvent: Equatable {
    case requestPermission
    case permissionGranted
    case recordingStopped(hasText: Bool)
    case keywordDetected
    case preparationCompleted
    case fail(message: String)
    case reset
}

enum VoiceCompositionReducer {
    static func reduce(_ state: inout VoiceCompositionState, _ event: VoiceCompositionEvent) {
        switch event {
        case .requestPermission:
            state = .requestingPermission
        case .permissionGranted:
            state = .recording
        case .recordingStopped(let hasText):
            state = hasText ? .editableResult : .idle
        case .keywordDetected:
            state = .preparingHQ
        case .preparationCompleted, .reset:
            state = .idle
        case .fail(let message):
            state = .failed(message: message)
        }
    }
}

@MainActor
final class SpeechDictation: ObservableObject {
    @Published private(set) var state: VoiceCompositionState = .idle
    @Published private(set) var interruptionCount = 0
    @Published private(set) var hasDictatedText = false
    @Published private(set) var keywordIntent: SpeechKeywordResult?
    @Published private(set) var preparationMessage: String?
    @Published var transcript = ""
    @Published var errorMessage: String?
    /// Whether spoken send keywords end the recording as commands. Off, every
    /// word is transcript.
    var detectsKeywords = true

    private let audioEngine = AVAudioEngine()
    private let audioSession: any AudioSessionControlling
    private let permissionRequester: (@MainActor () async -> Bool)?
    private let startupDidFinish: @MainActor () -> Void
    private let legacyRecognizer = SFSpeechRecognizer(locale: Locale.current)
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private var analyzerSession: LiveSpeechRecognitionSession?
    private var startTask: Task<Void, Never>?
    private var startupGeneration: UUID?
    private var recognitionGeneration: UUID?
    private var seedText = ""
    private var firedKeywordKey: String?
    private var currentRecordingURL: URL?
    private var recordedAudioURL: URL?
    private var recordingFile: AVAudioFile?
    private var keywordSeedText = ""
    /// A detected keyword, whose tag-substituted transcript is withheld from
    /// `transcript` until the composer accepts the command.
    private var heldKeyword: SpeechKeywordResult?
    /// What the composer keeps if the held keyword is discarded.
    private var heldTextWithoutCommand: String?
    private var interruptionObserver: NSObjectProtocol?
    private var tapInstalled = false
    private var holdsAudioSession = false
    private var configurationChangeObserver: NSObjectProtocol?

    init(
        permissionRequester: (@MainActor () async -> Bool)? = nil,
        startupDidFinish: @escaping @MainActor () -> Void = {},
        audioSession: any AudioSessionControlling = SystemAudioSession()
    ) {
        self.audioSession = audioSession
        self.permissionRequester = permissionRequester
        self.startupDidFinish = startupDidFinish
        interruptionObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            Task { @MainActor in
                self?.handleAudioInterruption(notification)
            }
        }
        // A Bluetooth device connecting or disconnecting mid-dictation changes
        // the engine's input format, which the tap installed in `start` no
        // longer matches. Stop and say so rather than run on a broken tap.
        configurationChangeObserver = NotificationCenter.default.addObserver(
            forName: .AVAudioEngineConfigurationChange,
            object: audioEngine,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor in
                self?.handleEngineConfigurationChange()
            }
        }
    }

    deinit {
        if let interruptionObserver {
            NotificationCenter.default.removeObserver(interruptionObserver)
        }
        if let configurationChangeObserver {
            NotificationCenter.default.removeObserver(configurationChangeObserver)
        }
        // The composer closed with a finished recording that no send took.
        // A failed delete is ignored: the file stays temporary, and iOS clears it.
        if let recordedAudioURL {
            try? FileManager.default.removeItem(at: recordedAudioURL)
        }
    }

    var isRecording: Bool {
        state == .recording
    }

    var hasPendingStart: Bool {
        startTask != nil
    }

    /// The recognizer is being brought up — the scheduled start, permissions,
    /// the on-device analyzer session, the audio engine — so a turn is under way
    /// but nothing is being heard yet. `hasPendingStart` covers the hop between
    /// `startIfNeeded` scheduling the task and the task reaching
    /// `.requestingPermission`; without it the composer would wear its recording
    /// face for that frame. Reading an unpublished value is safe here because
    /// the same user action mutates the composer's own turn state, which is what
    /// drives the render.
    var isStarting: Bool {
        state == .requestingPermission || hasPendingStart
    }

    func toggle(currentText: String) {
        if isRecording {
            stop()
            return
        }
        startIfNeeded(currentText: currentText)
    }

    func startIfNeeded(currentText: String) {
        guard isRecording == false else {
            return
        }
        guard startTask == nil else {
            return
        }
        let generation = UUID()
        startupGeneration = generation
        startTask = Task {
            await start(currentText: currentText, generation: generation)
        }
    }

    func stop() {
        startTask?.cancel()
        startTask = nil
        startupGeneration = nil
        preparationMessage = nil
        endRecording(cancelTranscription: false)
        if state == .requestingPermission {
            VoiceCompositionReducer.reduce(&state, .reset)
        }
    }

    private func endRecording(cancelTranscription: Bool) {
        if audioEngine.isRunning {
            audioEngine.stop()
        }
        // Not conditional on `isRunning`: an engine configuration change stops
        // the engine on its own, and a tap left installed makes the next
        // `installTap` on this bus a fatal exception.
        if tapInstalled {
            audioEngine.inputNode.removeTap(onBus: 0)
            tapInstalled = false
        }
        if currentRecordingURL != nil {
            // A recording nobody took is replaced here, so its file goes too.
            discardRecordedAudio()
            recordedAudioURL = currentRecordingURL
        }
        currentRecordingURL = nil
        recordingFile = nil
        if cancelTranscription {
            recognitionGeneration = nil
            recognitionRequest?.endAudio()
            recognitionTask?.cancel()
            analyzerSession?.cancel()
            analyzerSession = nil
        } else {
            recognitionRequest?.endAudio()
            recognitionTask?.finish()
            analyzerSession?.finish()
        }
        recognitionRequest = nil
        recognitionTask = nil
        if state == .recording {
            VoiceCompositionReducer.reduce(
                &state,
                .recordingStopped(hasText: transcript.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false)
            )
        }
        // Only tear down a session this instance actually activated —
        // `AVAudioSession` is process-global, and `start` calls this before it
        // acquires anything. Deactivating alone would leave the recording
        // category installed, so later playback would stay quiet and off
        // Bluetooth; `deactivate()` also restores the idle configuration.
        if holdsAudioSession {
            holdsAudioSession = false
            audioSession.deactivate()
        }
    }

    func resetDictationState() {
        recognitionGeneration = nil
        analyzerSession?.cancel()
        analyzerSession = nil
        hasDictatedText = false
        errorMessage = nil
        preparationMessage = nil
        transcript = ""
        keywordIntent = nil
        heldKeyword = nil
        firedKeywordKey = nil
        discardRecordedAudio()
        keywordSeedText = ""
        VoiceCompositionReducer.reduce(&state, .reset)
    }

    func noteManualTextChange(_ text: String) {
        if isRecording == false, isStarting == false, Self.sameWords(text, transcript) == false {
            abandonLateResults()
        }
        guard isRecording == false, text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return
        }
        hasDictatedText = false
        transcript = ""
        seedText = ""
        keywordSeedText = ""
        VoiceCompositionReducer.reduce(&state, .reset)
    }

    /// The person changed the words after the recording ended. A result that is
    /// still on its way describes the old words, and a command in it would send
    /// or erase the corrected draft. The recording itself is kept.
    private func abandonLateResults() {
        recognitionGeneration = nil
        analyzerSession?.cancel()
        analyzerSession = nil
        heldKeyword = nil
        keywordIntent = nil
    }

    func clearKeywordIntent() {
        keywordIntent = nil
    }

    /// Publish the tag substitution for a keyword the composer accepted. Until
    /// this is called the tag exists only inside the intent, so a refused
    /// command leaves the composer exactly as it was.
    func commitKeywordSubstitution() {
        guard let held = heldKeyword?.processedTranscript else {
            return
        }
        heldKeyword = nil
        transcript = held
        hasDictatedText = held.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false
    }

    /// Drop a held substitution: the command was refused, or it writes no tag.
    /// The composer keeps the text without the command words. That can differ
    /// from the text on screen: a partial result shows "Stop" before
    /// "microphone" arrives and completes the command.
    func discardKeywordSubstitution() {
        if heldKeyword != nil, let kept = heldTextWithoutCommand {
            transcript = kept
            hasDictatedText = kept.isEmpty == false
        }
        heldKeyword = nil
        keywordSeedText = ""
    }

    /// Whether two composer texts hold the same words. Attachment tokens and
    /// spacing do not count: adding a photo to a dictated message is not an
    /// edit of what was said.
    nonisolated static func sameWords(_ first: String, _ second: String) -> Bool {
        words(first) == words(second)
    }

    private nonisolated static func words(_ text: String) -> [Substring] {
        text.replacing(/\[(?:image|file|selection)#?\d+\]/, with: " ")
            .split(whereSeparator: \.isWhitespace)
    }

    func dictationSeedText() -> String {
        seedText
    }

    #if DEBUG
    /// Test seam: deliver a recognizer result without a live audio session, the
    /// way `start`'s recognition callbacks do. The keyword hold/commit/discard
    /// behavior is otherwise only reachable through the microphone.
    func seedDictationForTesting(_ text: String) {
        seedText = text
        transcript = text
    }

    /// Stand in for the microphone: `url` is the file being recorded.
    func beginRecordingForTesting(to url: URL) {
        currentRecordingURL = url
    }

    func beginRecognitionForTesting() -> UUID {
        let generation = UUID()
        recognitionGeneration = generation
        return generation
    }

    /// A result of one particular recognition, which may have been abandoned.
    func ingestRecognizedSpeechForTesting(_ spoken: String, generation: UUID) {
        receiveRecognizedSpeech(spoken, generation: generation)
    }

    func ingestRecognizedSpeechForTesting(_ spoken: String) {
        let generation = recognitionGeneration ?? UUID()
        recognitionGeneration = generation
        receiveRecognizedSpeech(spoken, generation: generation)
    }
    #endif

    func failPreparation(_ message: String) {
        errorMessage = message
        VoiceCompositionReducer.reduce(&state, .fail(message: message))
    }

    /// Hand the finished recording to a send, which then owns its file.
    func consumeRecordedAudioURL() -> URL? {
        let url = recordedAudioURL
        recordedAudioURL = nil
        return url
    }

    /// Delete a finished recording that no send took: it is the person's voice,
    /// and nothing else removes it from the temporary directory.
    private func discardRecordedAudio() {
        guard let url = consumeRecordedAudioURL() else { return }
        do {
            try FileManager.default.removeItem(at: url)
        } catch {
            BoxLog.warn("unused recording not deleted error=\(type(of: error))", category: .audio)
        }
    }

    func consumeKeywordSeedText() -> String {
        let value = keywordSeedText
        keywordSeedText = ""
        return value
    }

    private func start(currentText: String, generation startupID: UUID) async {
        defer {
            if startupGeneration == startupID {
                startTask = nil
                startupGeneration = nil
                preparationMessage = nil
            }
            startupDidFinish()
        }
        errorMessage = nil
        keywordIntent = nil
        heldKeyword = nil
        firedKeywordKey = nil
        endRecording(cancelTranscription: true)
        VoiceCompositionReducer.reduce(&state, .requestPermission)
        let permissionsGranted = await requestPermissions()
        guard startupGeneration == startupID, Task.isCancelled == false else {
            return
        }
        guard permissionsGranted else {
            let message = "Enable microphone and speech recognition permissions to dictate."
            errorMessage = message
            VoiceCompositionReducer.reduce(&state, .fail(message: message))
            return
        }

        seedText = currentText.trimmingCharacters(in: .whitespacesAndNewlines)
        transcript = currentText

        do {
            try audioSession.activateRecording()
            holdsAudioSession = true

            let inputNode = audioEngine.inputNode
            let format = inputNode.outputFormat(forBus: 0)
            let recognitionID = UUID()
            recognitionGeneration = recognitionID
            let modernSession = await makeAnalyzerSession(
                naturalFormat: format,
                generation: recognitionID
            )
            guard startupGeneration == startupID, Task.isCancelled == false else {
                modernSession?.cancel()
                return
            }

            let legacyRequest: SFSpeechAudioBufferRecognitionRequest?
            if modernSession == nil {
                guard let legacyRecognizer, legacyRecognizer.isAvailable else {
                    let message = "Speech recognition is not available."
                    endRecording(cancelTranscription: true)
                    errorMessage = message
                    VoiceCompositionReducer.reduce(&state, .fail(message: message))
                    return
                }
                let request = SFSpeechAudioBufferRecognitionRequest()
                request.shouldReportPartialResults = true
                recognitionRequest = request
                legacyRequest = request
                recognitionTask = legacyRecognizer.recognitionTask(with: request) { [weak self] result, error in
                    Task { @MainActor in
                        guard let self, self.recognitionGeneration == recognitionID else {
                            return
                        }
                        if let result {
                            self.receiveRecognizedSpeech(
                                result.bestTranscription.formattedString,
                                generation: recognitionID
                            )
                        }
                        if error != nil || result?.isFinal == true {
                            self.endRecording(cancelTranscription: false)
                        }
                    }
                }
            } else {
                analyzerSession = modernSession
                legacyRequest = nil
            }

            let recordingURL = FileManager.default.temporaryDirectory
                .appendingPathComponent("beebox-\(UUID().uuidString)")
                .appendingPathExtension("wav")
            let audioFile = try AVAudioFile(forWriting: recordingURL, settings: format.settings)
            currentRecordingURL = recordingURL
            recordingFile = audioFile
            tapInstalled = true
            inputNode.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
                modernSession?.append(buffer)
                legacyRequest?.append(buffer)
                try? audioFile.write(from: buffer)
            }

            audioEngine.prepare()
            try audioEngine.start()
            VoiceCompositionReducer.reduce(&state, .permissionGranted)
        } catch {
            guard startupGeneration == startupID else {
                return
            }
            endRecording(cancelTranscription: true)
            if Self.isExpectedCancellation(error, taskWasCancelled: Task.isCancelled) {
                if state == .requestingPermission {
                    VoiceCompositionReducer.reduce(&state, .reset)
                }
                return
            }
            errorMessage = error.localizedDescription
            VoiceCompositionReducer.reduce(&state, .fail(message: error.localizedDescription))
        }
    }

    static func isExpectedCancellation(
        _ error: Error,
        taskWasCancelled: Bool
    ) -> Bool {
        taskWasCancelled || error is CancellationError
    }

    private func receiveRecognizedSpeech(_ spoken: String, generation: UUID) {
        guard recognitionGeneration == generation else {
            return
        }
        let currentTranscript = seedText.isEmpty ? spoken : "\(seedText) \(spoken)"
        if detectsKeywords, let keyword = SpeechKeywords.detect(currentTranscript) {
            let key = "\(keyword.action.rawValue):\(keyword.matchedPhrase)"
            if key != firedKeywordKey {
                firedKeywordKey = key
                keywordSeedText = seedText
                // The tag is HELD, not published. `transcript` drives the
                // composer, and the composer must not show a control tag for a
                // command that has not been accepted yet — the in-flight lock in
                // the composer can still refuse it. The composer commits or
                // discards it below.
                heldKeyword = keyword
                heldTextWithoutCommand = textWithoutCommand(spoken, matched: keyword)
                hasDictatedText = transcript.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false
                VoiceCompositionReducer.reduce(&state, .keywordDetected)
                keywordIntent = keyword
                endRecording(cancelTranscription: true)
                return
            }
        }
        transcript = currentTranscript
        hasDictatedText = transcript.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false
    }

    /// The draft with the command words taken out of the spoken part only. The
    /// seed is text the person already had: a match that needs its words
    /// ("bus stop", then "the microphone") must not delete them, so that one
    /// keeps the whole seed and what was spoken after the command.
    private func textWithoutCommand(_ spoken: String, matched: SpeechKeywordResult) -> String {
        let kept = SpeechKeywords.detect(spoken)?.transcriptWithoutCommand ?? matched.textAfterCommand
        return [seedText, kept].filter { $0.isEmpty == false }.joined(separator: " ")
    }

    private func makeAnalyzerSession(
        naturalFormat: AVAudioFormat,
        generation: UUID
    ) async -> LiveSpeechRecognitionSession? {
        guard #available(iOS 26.0, *) else {
            return nil
        }
        preparationMessage = "Preparing on-device transcription..."
        do {
            return try await AppleSpeechAnalyzerSession.create(
                naturalFormat: naturalFormat,
                locale: Locale.current,
                onTranscript: { [weak self] spoken in
                    self?.receiveRecognizedSpeech(spoken, generation: generation)
                },
                onFailure: { [weak self] message in
                    guard let self, self.recognitionGeneration == generation else {
                        return
                    }
                    self.errorMessage = message
                    self.endRecording(cancelTranscription: true)
                    VoiceCompositionReducer.reduce(&self.state, .fail(message: message))
                }
            )
        } catch {
            return nil
        }
    }

    private func requestPermissions() async -> Bool {
        if let permissionRequester {
            return await permissionRequester()
        }
        async let speechAllowed = requestSpeechPermission()
        async let microphoneAllowed = requestMicrophonePermission()
        let permissions = await (speechAllowed, microphoneAllowed)
        return permissions.0 && permissions.1
    }

    private func handleAudioInterruption(_ notification: Notification) {
        guard
            let rawValue = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
            AVAudioSession.InterruptionType(rawValue: rawValue) == .began,
            state == .recording
        else {
            return
        }
        let message = "Dictation was interrupted. Your live transcript is ready to edit or send."
        endRecording(cancelTranscription: true)
        errorMessage = message
        VoiceCompositionReducer.reduce(&state, .fail(message: message))
        interruptionCount += 1
    }

    private func handleEngineConfigurationChange() {
        guard state == .recording else {
            return
        }
        let message = "The audio device changed. Your live transcript is ready to edit or send."
        endRecording(cancelTranscription: true)
        errorMessage = message
        VoiceCompositionReducer.reduce(&state, .fail(message: message))
    }

    private func requestSpeechPermission() async -> Bool {
        await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { status in
                continuation.resume(returning: status == .authorized)
            }
        }
    }

    private func requestMicrophonePermission() async -> Bool {
        await withCheckedContinuation { continuation in
            AVAudioApplication.requestRecordPermission { granted in
                continuation.resume(returning: granted)
            }
        }
    }
}
