import AVFAudio
import XCTest
import UIKit
@testable import BeeBox

@MainActor
final class ComposerTextViewTests: XCTestCase {
    func testUserDrivenTextMatchDoesNotReplayStaleSelection() {
        let textView = UITextView()
        textView.text = "swiped"
        textView.selectedRange = NSRange(location: 6, length: 0)

        ComposerTextView.reconcileTextAndSelection(
            in: textView,
            text: "swiped",
            selection: NSRangeValue(location: 0, length: 0)
        )

        XCTAssertEqual(textView.selectedRange, NSRange(location: 6, length: 0))
    }

    func testProgrammaticTextReplacementAlsoPlacesSelection() {
        let textView = UITextView()
        textView.text = "draft"
        textView.selectedRange = NSRange(location: 2, length: 0)

        ComposerTextView.reconcileTextAndSelection(
            in: textView,
            text: "draft [file1]",
            selection: NSRangeValue(location: 13, length: 0)
        )

        XCTAssertEqual(textView.text, "draft [file1]")
        XCTAssertEqual(textView.selectedRange, NSRange(location: 13, length: 0))
    }
}

final class NativeComposerLayoutTests: XCTestCase {
    func testStatusOnlyContextDoesNotUseCappedScrollContainer() {
        XCTAssertFalse(
            NativeComposerView.contextNeedsScrolling(
                pendingCount: 0,
                voicePreparationCount: 0,
                imageCount: 0,
                fileCount: 0,
                selectionCount: 0
            )
        )
    }

    func testAttachmentContextRemainsCappedAndScrollable() {
        XCTAssertTrue(
            NativeComposerView.contextNeedsScrolling(
                pendingCount: 0,
                voicePreparationCount: 0,
                imageCount: 1,
                fileCount: 0,
                selectionCount: 0
            )
        )
    }
}

final class NativeVoiceTurnTests: XCTestCase {
    func testPlainVoiceSendListensWhileWaitingAndPausesOnlyForSpeech() {
        var turn = NativeVoiceTurnState()

        XCTAssertEqual(turn.handle(.microphoneStarted), .startDictation)
        XCTAssertEqual(turn.handle(.voiceMessageSent(closeMicrophone: false)), .startDictation)
        XCTAssertEqual(turn.handle(.speechPlaybackChanged(playing: true)), .stopDictation)
        XCTAssertEqual(turn.handle(.speechPlaybackChanged(playing: true)), .none)
        XCTAssertEqual(turn.handle(.speechPlaybackChanged(playing: false)), .startDictation)
        XCTAssertTrue(turn.isActive)
    }

    func testSendAndCloseDoesNotResumeAfterSpeech() {
        var turn = NativeVoiceTurnState()
        _ = turn.handle(.microphoneStarted)

        XCTAssertEqual(
            turn.handle(.voiceMessageSent(closeMicrophone: true)),
            .stopDictation
        )
        XCTAssertEqual(turn.handle(.speechPlaybackChanged(playing: true)), .none)
        XCTAssertEqual(turn.handle(.speechPlaybackChanged(playing: false)), .none)
        XCTAssertFalse(turn.isActive)
    }

    /// Pressing record while the box is talking is barge-in: the turn listens
    /// immediately and the speech is cut off, matching the web composer's
    /// `START_DICTATION`. Waiting instead is what made the button look broken
    /// with the volume down.
    func testPressingRecordDuringSpeechInterruptsInsteadOfWaiting() {
        var turn = NativeVoiceTurnState()

        XCTAssertEqual(turn.handle(.speechPlaybackChanged(playing: true)), .none)
        XCTAssertEqual(turn.handle(.microphoneStarted), .startDictationInterruptingSpeech)
        XCTAssertTrue(turn.isActive)
    }

    /// A recognizer can stop without saying why — an audio session that never
    /// associates, a route change, the microphone taken by another app. The
    /// turn must end there. It used to stay active, so the composer showed a
    /// stop control for a recording that was not happening and held the screen
    /// awake for it.
    func testATurnEndsWhenDictationGoesIdleWithoutReportingFailure() {
        var turn = NativeVoiceTurnState()
        _ = turn.handle(.microphoneStarted)

        XCTAssertEqual(turn.handle(.dictationWentIdle), .none)
        XCTAssertFalse(turn.isActive)
    }

    /// The pause while the box speaks IS idle, deliberately, and must survive:
    /// closing the turn there would drop the mic the turn owes the user when
    /// the speech ends.
    func testATurnPausedForSpeechSurvivesIdleAndStillResumes() {
        var turn = NativeVoiceTurnState()
        _ = turn.handle(.microphoneStarted)
        XCTAssertEqual(turn.handle(.speechPlaybackChanged(playing: true)), .stopDictation)

        XCTAssertEqual(turn.handle(.dictationWentIdle), .none)
        XCTAssertTrue(turn.isActive)
        XCTAssertEqual(turn.handle(.speechPlaybackChanged(playing: false)), .startDictation)
    }

    /// Idle arriving after the turn is already closed is not a second ending.
    func testIdleAfterTheTurnClosedChangesNothing() {
        var turn = NativeVoiceTurnState()
        _ = turn.handle(.microphoneStarted)
        _ = turn.handle(.microphoneStopped)

        XCTAssertEqual(turn.handle(.dictationWentIdle), .none)
        XCTAssertFalse(turn.isActive)
    }

    /// The `playing:false` a barge-in causes must not restart the dictation the
    /// press already started: only a mic that was deferred *for* the speech
    /// resumes when it ends.
    func testBargeInDoesNotRestartItselfWhenTheSpeechReportsStopped() {
        var turn = NativeVoiceTurnState()
        _ = turn.handle(.speechPlaybackChanged(playing: true))
        _ = turn.handle(.microphoneStarted)

        XCTAssertEqual(turn.handle(.speechPlaybackChanged(playing: false)), .none)
        XCTAssertTrue(turn.isActive)
    }

    func testATurnPausedForSpeechReportsItAndATapResumesTheSameTurn() {
        var turn = NativeVoiceTurnState()
        _ = turn.handle(.microphoneStarted)
        XCTAssertFalse(turn.isPausedForSpeech)
        _ = turn.handle(.speechPlaybackChanged(playing: true))
        XCTAssertTrue(turn.isPausedForSpeech)

        XCTAssertEqual(turn.handle(.microphoneStarted), .startDictationInterruptingSpeech)
        XCTAssertTrue(turn.isActive)
        XCTAssertFalse(turn.isPausedForSpeech)
        // The stop the tap asked for must not restart or end anything.
        XCTAssertEqual(turn.handle(.speechPlaybackChanged(playing: false)), .none)
        XCTAssertTrue(turn.isActive)
    }

    /// The speech can end between the button being drawn and the tap landing.
    func testATapAfterTheSpeechAlreadyEndedKeepsTheTurn() {
        var turn = NativeVoiceTurnState()
        _ = turn.handle(.microphoneStarted)
        _ = turn.handle(.speechPlaybackChanged(playing: true))
        _ = turn.handle(.speechPlaybackChanged(playing: false))

        XCTAssertEqual(turn.handle(.microphoneStarted), .startDictation)
        XCTAssertTrue(turn.isActive)
        XCTAssertFalse(turn.isPausedForSpeech)
    }

    /// A reopen deferred after a send is the same pause; a closed turn is not.
    func testPausedForSpeechAfterASendAndNeverOnAClosedTurn() {
        var turn = NativeVoiceTurnState()
        _ = turn.handle(.speechPlaybackChanged(playing: true))
        XCTAssertFalse(turn.isPausedForSpeech)
        _ = turn.handle(.microphoneStarted)
        _ = turn.handle(.voiceMessageSent(closeMicrophone: false))
        XCTAssertTrue(turn.isPausedForSpeech)
        _ = turn.handle(.microphoneStopped)
        XCTAssertFalse(turn.isPausedForSpeech)
    }

    /// The automatic reopen after a send is the system resuming, not the user
    /// talking, so it keeps waiting for the box to finish its reply.
    func testSendingWhileTheBoxSpeaksStillWaitsForTheReplyToEnd() {
        var turn = NativeVoiceTurnState()
        _ = turn.handle(.microphoneStarted)
        _ = turn.handle(.speechPlaybackChanged(playing: true))

        XCTAssertEqual(turn.handle(.voiceMessageSent(closeMicrophone: false)), .none)
        XCTAssertEqual(turn.handle(.speechPlaybackChanged(playing: false)), .startDictation)
        XCTAssertTrue(turn.isActive)
    }

    /// Erasing a draft mid-speech is also automatic; it may not cut the box off.
    func testErasingDraftDuringSpeechWaitsRatherThanInterrupting() {
        var turn = NativeVoiceTurnState()
        _ = turn.handle(.microphoneStarted)
        _ = turn.handle(.speechPlaybackChanged(playing: true))

        XCTAssertEqual(turn.handle(.draftErased), .none)
        XCTAssertEqual(turn.handle(.speechPlaybackChanged(playing: false)), .startDictation)
    }

    func testErasingDraftKeepsActiveVoiceTurnListening() {
        var turn = NativeVoiceTurnState()
        _ = turn.handle(.microphoneStarted)

        XCTAssertEqual(turn.handle(.draftErased), .startDictation)
        XCTAssertTrue(turn.isActive)
    }

    func testErasingDraftDoesNotStartAnInactiveVoiceTurn() {
        var turn = NativeVoiceTurnState()

        XCTAssertEqual(turn.handle(.draftErased), .none)
        XCTAssertFalse(turn.isActive)
    }

    /// A turn whose dictation died is over. Left "active" it would keep the
    /// screen awake for a microphone that is not open, and would reopen that
    /// microphone the next time the box stopped speaking.
    func testFailedDictationEndsTheTurnWithoutReissuingAStop() {
        var turn = NativeVoiceTurnState()
        _ = turn.handle(.microphoneStarted)

        XCTAssertEqual(turn.handle(.dictationFailed), .none)
        XCTAssertFalse(turn.isActive)
        XCTAssertEqual(turn.handle(.speechPlaybackChanged(playing: true)), .none)
        XCTAssertEqual(turn.handle(.speechPlaybackChanged(playing: false)), .none)
    }

    func testFailureWhileWaitingForSpeechDoesNotLeaveAPendingResume() {
        var turn = NativeVoiceTurnState()
        _ = turn.handle(.microphoneStarted)
        _ = turn.handle(.speechPlaybackChanged(playing: true))

        XCTAssertEqual(turn.handle(.dictationFailed), .none)
        XCTAssertEqual(turn.handle(.speechPlaybackChanged(playing: false)), .none)
        XCTAssertFalse(turn.isActive)
    }

    func testMicrophoneOffStillStopsAfterErasingDraft() {
        var turn = NativeVoiceTurnState()
        _ = turn.handle(.microphoneStarted)
        _ = turn.handle(.draftErased)

        XCTAssertEqual(turn.handle(.microphoneStopped), .stopDictation)
        XCTAssertFalse(turn.isActive)
    }
}

final class NativeEarconStateTests: XCTestCase {
    func testFreshRecordingGetsStartCueButAutomaticResumeStaysQuiet() {
        var state = NativeEarconState()

        XCTAssertEqual(state.handle(.microphoneRequested), [])
        XCTAssertEqual(
            state.handle(.dictationStateChanged(.recording)),
            [.play(.recordingStart)]
        )
        XCTAssertEqual(state.handle(.dictationStateChanged(.editableResult)), [.stopStillListening])
        XCTAssertEqual(state.handle(.dictationStateChanged(.recording)), [])
    }

    func testStartFailureAndMidRecordingFailureUseDistinctWebCues() {
        var startup = NativeEarconState()
        _ = startup.handle(.microphoneRequested)
        XCTAssertEqual(
            startup.handle(.dictationStateChanged(.failed(message: "denied"))),
            [.play(.recordingError), .stopStillListening]
        )

        var interrupted = NativeEarconState()
        _ = interrupted.handle(.microphoneRequested)
        _ = interrupted.handle(.dictationStateChanged(.recording))
        XCTAssertEqual(
            interrupted.handle(.recordingInterrupted),
            [.play(.recordingDropped), .stopStillListening]
        )
    }

    func testSendTicksUntilObservedResponseFinishes() {
        var state = NativeEarconState()

        XCTAssertEqual(
            state.handle(.voiceMessageSent(responseAlreadyActive: false)),
            [.play(.send), .startWaitingTicks]
        )
        XCTAssertEqual(state.handle(.responseActiveChanged(false)), [])
        XCTAssertEqual(state.handle(.responseActiveChanged(true)), [])
        XCTAssertEqual(
            state.handle(.responseActiveChanged(false)),
            [.stopWaitingTicks]
        )
    }

    func testSendDuringActiveResponseStopsAtItsNextFinishedEdge() {
        var state = NativeEarconState()

        _ = state.handle(.voiceMessageSent(responseAlreadyActive: true))
        XCTAssertEqual(
            state.handle(.responseActiveChanged(false)),
            [.stopWaitingTicks]
        )
    }

    func testStillListeningTimerRestartsWithEachTranscriptUpdate() {
        var state = NativeEarconState()
        _ = state.handle(.dictationStateChanged(.recording))

        XCTAssertEqual(
            state.handle(.transcriptChanged(hasText: true)),
            [.restartStillListening]
        )
        XCTAssertEqual(
            state.handle(.transcriptChanged(hasText: true)),
            [.restartStillListening]
        )
        XCTAssertEqual(
            state.handle(.transcriptChanged(hasText: false)),
            [.stopStillListening]
        )
    }

    func testEarconsUseTheSameFilesAndVolumesAsWeb() {
        XCTAssertEqual(NativeEarcon.send.resource, .init(filename: "beeprising.wav", volume: 0.3))
        XCTAssertEqual(NativeEarcon.tick.resource, .init(filename: "tick2.wav", volume: 0.3))
        XCTAssertEqual(NativeEarcon.stillListening.resource, .init(filename: "book-close.wav", volume: 0.3))
        XCTAssertEqual(NativeEarcon.recordingStart.resource, .init(filename: "recording-start.mp3", volume: 0.7))
        XCTAssertEqual(NativeEarcon.recordingStop.resource, .init(filename: "recording-stop.mp3", volume: 0.7))
        XCTAssertEqual(NativeEarcon.recordingError.resource, .init(filename: "recording-error.wav", volume: 0.7))
        XCTAssertEqual(NativeEarcon.recordingDropped.resource, .init(filename: "mic-lost.wav", volume: 0.5))
    }

    func testAppBundleContainsEveryEarconResource() throws {
        let bundle = Bundle(for: NativeEarconPlayer.self)
        for earcon in NativeEarcon.allCases {
            let resource = earcon.resource
            let file = resource.filename as NSString
            let url = try XCTUnwrap(
                bundle.url(
                    forResource: file.deletingPathExtension,
                    withExtension: file.pathExtension
                ),
                resource.filename
            )
            XCTAssertNoThrow(try AVAudioPlayer(contentsOf: url), resource.filename)
        }
    }
}

final class ComposerDraftReducerTests: XCTestCase {
    func testLiveDictationMovesCaretToNewestTranscript() {
        var draft = ComposerDraft.empty
        ComposerDraftReducer.reduce(&draft, .setText("older words"))
        ComposerDraftReducer.reduce(
            &draft,
            .setSelection(NSRangeValue(location: 0, length: 0))
        )

        ComposerDraftReducer.reduce(
            &draft,
            .setDictationTranscript("older words followed by the newest spoken words")
        )

        XCTAssertEqual(
            draft.selection,
            NSRangeValue(location: (draft.text as NSString).length, length: 0)
        )
    }

    func testVoiceCompositionStateTransitionsAreExplicit() {
        var state = VoiceCompositionState.idle
        VoiceCompositionReducer.reduce(&state, .requestPermission)
        XCTAssertEqual(state, .requestingPermission)
        VoiceCompositionReducer.reduce(&state, .permissionGranted)
        XCTAssertEqual(state, .recording)
        VoiceCompositionReducer.reduce(&state, .keywordDetected)
        XCTAssertEqual(state, .preparingHQ)
        VoiceCompositionReducer.reduce(&state, .preparationCompleted)
        XCTAssertEqual(state, .idle)
        VoiceCompositionReducer.reduce(&state, .recordingStopped(hasText: true))
        XCTAssertEqual(state, .editableResult)
        VoiceCompositionReducer.reduce(&state, .fail(message: "interrupted"))
        XCTAssertEqual(state, .failed(message: "interrupted"))
        VoiceCompositionReducer.reduce(&state, .reset)
        XCTAssertEqual(state, .idle)
    }

    @MainActor
    func testResettingDictationClearsInterruptionNotice() {
        let dictation = SpeechDictation()
        dictation.failPreparation("Dictation was interrupted.")

        dictation.resetDictationState()

        XCTAssertNil(dictation.errorMessage)
        XCTAssertEqual(dictation.state, .idle)
        XCTAssertEqual(dictation.interruptionCount, 0)
    }

    /// A finished recording that no send took is deleted with the dictation it
    /// belongs to; one that a send took is that send's to delete.
    @MainActor
    func testAnUnsentRecordingIsDeletedAndASentOneIsKept() throws {
        func recording() throws -> URL {
            let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).wav")
            try Data("voice".utf8).write(to: url)
            addTeardownBlock { try? FileManager.default.removeItem(at: url) }
            return url
        }
        let exists = { (url: URL) in FileManager.default.fileExists(atPath: url.path) }
        let dictation = SpeechDictation()

        let canceled = try recording()
        dictation.beginRecordingForTesting(to: canceled)
        dictation.stop()
        XCTAssertTrue(exists(canceled))
        dictation.resetDictationState()
        XCTAssertFalse(exists(canceled))

        let replaced = try recording()
        let sent = try recording()
        dictation.beginRecordingForTesting(to: replaced)
        dictation.stop()
        dictation.beginRecordingForTesting(to: sent)
        dictation.stop()
        XCTAssertFalse(exists(replaced))
        XCTAssertEqual(dictation.consumeRecordedAudioURL(), sent)
        dictation.resetDictationState()
        XCTAssertTrue(exists(sent))

        let abandoned = try recording()
        var closing: SpeechDictation? = SpeechDictation()
        closing?.beginRecordingForTesting(to: abandoned)
        closing?.stop()
        closing = nil
        XCTAssertFalse(exists(abandoned))
    }

    @MainActor
    func testCancellationDuringDictationStartupIsExpected() {
        XCTAssertTrue(
            SpeechDictation.isExpectedCancellation(
                CancellationError(),
                taskWasCancelled: false
            )
        )
        XCTAssertTrue(
            SpeechDictation.isExpectedCancellation(
                CocoaError(.fileReadUnknown),
                taskWasCancelled: true
            )
        )
        XCTAssertFalse(
            SpeechDictation.isExpectedCancellation(
                CocoaError(.fileReadUnknown),
                taskWasCancelled: false
            )
        )
    }

    @MainActor
    func testCancelledStartupCannotClearNewerStartupHandle() async {
        var permissionRequests: [CheckedContinuation<Bool, Never>] = []
        var completedStartups = 0
        let dictation = SpeechDictation(
            permissionRequester: {
                await withCheckedContinuation { continuation in
                    permissionRequests.append(continuation)
                }
            },
            startupDidFinish: {
                completedStartups += 1
            }
        )

        dictation.toggle(currentText: "")
        await waitUntil { permissionRequests.count == 1 }
        dictation.stop()
        dictation.toggle(currentText: "")
        await waitUntil { permissionRequests.count == 2 }

        permissionRequests[0].resume(returning: true)
        await waitUntil { completedStartups == 1 }

        XCTAssertTrue(dictation.hasPendingStart)
        XCTAssertEqual(dictation.state, .requestingPermission)
        dictation.toggle(currentText: "")
        await Task.yield()
        XCTAssertEqual(permissionRequests.count, 2)
        permissionRequests[1].resume(returning: false)
        await waitUntil { completedStartups == 2 }
        XCTAssertFalse(dictation.hasPendingStart)
    }

    @MainActor
    private func waitUntil(_ condition: @MainActor () -> Bool) async {
        for _ in 0..<100 {
            if condition() {
                return
            }
            await Task.yield()
        }
        XCTFail("Timed out waiting for the dictation startup state")
    }

    func testVoicePreparationResolutionPreservesFallbackAndRebuildsHQText() {
        let preparation = VoicePreparation(
            id: UUID(),
            boxID: UUID(),
            draft: .empty,
            liveTranscript: "live words <send-message phrase=\"send now\" />",
            priorInput: "typed first",
            action: .send,
            matchedPhrase: "send now",
            audioFilename: "voice.wav",
            createdAt: Date()
        )

        XCTAssertEqual(
            VoicePreparationResolver.text(for: preparation, hqTranscript: nil),
            preparation.liveTranscript
        )
        XCTAssertEqual(
            VoicePreparationResolver.text(for: preparation, hqTranscript: "clearer words"),
            "typed first clearer words <send-message phrase=\"send now\" heard=\"live\" />"
        )
    }

    func testHQKeywordForADifferentCommandDoesNotReplaceTheLiveOne() {
        let preparation = VoicePreparation(
            id: UUID(),
            boxID: UUID(),
            draft: .empty,
            liveTranscript: "part one <send-checkpoint-message phrase=\"send checkpoint\" />",
            priorInput: "",
            action: .sendCheckpoint,
            matchedPhrase: "send checkpoint",
            audioFilename: "voice.wav",
            createdAt: Date()
        )

        XCTAssertEqual(
            VoicePreparationResolver.text(for: preparation, hqTranscript: "part one, send message"),
            "part one, send message <send-checkpoint-message phrase=\"send checkpoint\" heard=\"live\" />"
        )
        XCTAssertEqual(
            VoicePreparationResolver.text(for: preparation, hqTranscript: "part one, send checkpoint"),
            "part one, <send-checkpoint-message phrase=\"send checkpoint\" />"
        )
    }

    func testButtonVoicePreparationDoesNotAppendKeywordTag() {
        let preparation = VoicePreparation(
            id: UUID(),
            boxID: UUID(),
            draft: .empty,
            liveTranscript: "live words",
            priorInput: "typed first",
            action: .send,
            matchedPhrase: "",
            appendsKeywordTag: false,
            audioFilename: "voice.wav",
            createdAt: Date()
        )

        XCTAssertEqual(
            VoicePreparationResolver.text(for: preparation, hqTranscript: "clearer words"),
            "typed first clearer words"
        )
    }

    func testUnicodeCaretInsertionUsesUTF16Offsets() {
        var draft = ComposerDraft.empty
        ComposerDraftReducer.reduce(&draft, .setText("A 👩🏽‍💻 Z"))
        let emojiRange = (draft.text as NSString).range(of: "👩🏽‍💻")
        ComposerDraftReducer.reduce(
            &draft,
            .setSelection(NSRangeValue(location: NSMaxRange(emojiRange), length: 0))
        )
        ComposerDraftReducer.reduce(&draft, .addFile(DraftFile(
            id: 7,
            filename: "payload.pdf",
            originalName: "payload.pdf",
            size: 12,
            mimetype: "application/pdf",
            state: .local
        )))

        XCTAssertEqual(draft.text, "A 👩🏽‍💻 [file#7] Z")
        XCTAssertEqual(draft.selection.location, ("A 👩🏽‍💻 [file#7]" as NSString).length)
        XCTAssertEqual(draft.nextFileID, 8)
    }

    func testRemovingAnItemKeepsMonotonicIDsAndStripsOnlyItsToken() {
        var draft = ComposerDraft.empty
        ComposerDraftReducer.reduce(&draft, .addImage(DraftImage(id: 2, filename: "a.jpg", mimeType: "image/jpeg", state: .local)))
        ComposerDraftReducer.reduce(&draft, .addImage(DraftImage(id: 5, filename: "b.jpg", mimeType: "image/jpeg", state: .local)))
        ComposerDraftReducer.reduce(&draft, .removeImage(2))

        XCTAssertEqual(draft.images.map(\.id), [5])
        XCTAssertFalse(draft.text.contains("[image#2]"))
        XCTAssertTrue(draft.text.contains("[image#5]"))
        XCTAssertEqual(draft.nextImageID, 6)
    }

    func testRemovingAnItemStripsThePreRenameTokenForm() {
        // A draft persisted before 2026-08-25 says `[image3]`, without the `#`.
        // Taking that attachment out has to strip the token the text actually
        // holds, or the message ships a reference to a photo that is gone.
        var draft = ComposerDraft.empty
        draft.text = "look at [image3] here"
        draft.images = [DraftImage(id: 3, filename: "old.jpg", mimeType: "image/jpeg", state: .local)]
        ComposerDraftReducer.reduce(&draft, .removeImage(3))

        XCTAssertTrue(draft.images.isEmpty)
        XCTAssertFalse(draft.text.contains("[image3]"))
    }

    func testCaretInsideComposedEmojiFallsBackToEnd() {
        let text = "👩🏽‍💻 then"
        let emojiRange = (text as NSString).range(of: "👩🏽‍💻")
        let invalid = NSRangeValue(location: emojiRange.location + 1, length: 0)

        XCTAssertEqual(invalid.clamped(to: text), NSRange(location: (text as NSString).length, length: 0))
    }

    func testResetKeepsCommandDedupHistoryOutsideEditableContent() {
        var draft = ComposerDraft.empty
        ComposerDraftReducer.reduce(
            &draft,
            .applySelectionCommand(
                commandID: "command-1",
                selection: DraftSelection(
                    id: 1,
                    ref: "/plan.md",
                    text: "selected",
                    position: "line 1",
                    anchor: nil,
                    spokenWords: nil
                )
            )
        )

        ComposerDraftReducer.reduce(&draft, .reset)

        XCTAssertEqual(draft.processedCommandIDs, ["command-1"])
        XCTAssertTrue(draft.text.isEmpty)
        XCTAssertTrue(draft.selections.isEmpty)
    }
}

final class ComposerDraftRepositoryTests: XCTestCase {
    private var testBinding: NativeSendBinding {
        NativeSendBinding(boxSlug: "test1", target: NativeConversationTarget(
            kind: .session, sessionId: "fixture-session", contextDir: "_content"),
            attention: NativeAttentionSnapshot(surface: .chat, transcript: .visible))
    }

    private var rootURL: URL!

    override func setUpWithError() throws {
        rootURL = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: rootURL, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: rootURL)
    }

    @MainActor
    func testStartupAssignmentDoesNotSelectAndSurvivesAcceptedFirstSend() async throws {
        let boxID = UUID()
        let box = PairedBox(id: boxID, label: "Test", baseURL: URL(string: "https://example.com/test1")!,
            sessionID: nil, authToken: nil, requiresDeviceUnlock: false)
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let store = PendingEmissionStore(repository: repository)
        await store.activate(boxID: boxID)
        var binding = testBinding
        binding.target = NativeConversationTarget(kind: .start, clientConversationId: "start-one",
            contextDir: "_content", engine: .codex)
        let first = try await store.enqueue(draft: .empty, text: "first", origin: .typed,
            diarized: false, boxID: boxID, binding: binding, bindingRevision: 1)
        await store.handleReceipt(NativeEmissionReceipt(emissionID: first.id, disposition: .sent))
        let second = try await store.enqueue(draft: .empty, text: "second", origin: .typed,
            diarized: false, boxID: boxID, binding: binding, bindingRevision: 1)
        XCTAssertTrue(store.deliveries.isEmpty)
        let relaunched = PendingEmissionStore(repository: repository)
        await relaunched.activate(boxID: boxID)
        XCTAssertTrue(relaunched.deliveries.isEmpty)
        await relaunched.receiveBinding(NativeComposerBinding(version: 1, kind: .assigned,
            boxSlug: "test1", clientConversationId: "start-one", sessionId: "assigned-one",
            contextDir: "_content"), box: box)
        XCTAssertNil(relaunched.composerBinding)
        XCTAssertEqual(relaunched.deliveries.first?.id, second.id)
        XCTAssertEqual(relaunched.deliveries.first?.binding?.target.sessionId, "assigned-one")
    }

    @MainActor
    func testLegacyPendingNeedsExplicitBindingAndKeepsID() async throws {
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let boxID = UUID()
        let old = PendingEmission(id: UUID(), boxID: boxID, draft: .empty, text: "old",
            origin: .typed, diarized: false, state: .pending(deliveryAttempts: 0, lastAttemptAt: nil),
            createdAt: Date())
        try await repository.savePendingEmissions([old], boxID: boxID)
        let store = PendingEmissionStore(repository: repository)
        await store.activate(boxID: boxID)
        XCTAssertTrue(store.deliveries.isEmpty)
        XCTAssertEqual(store.pending.first?.id, old.id)
        XCTAssertNil(store.pending.first?.binding)
    }

    @MainActor
    func testMissingStartupLedgerCannotTurnRestoredFollowupIntoFreshStart() async throws {
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let boxID = UUID()
        var binding = testBinding
        binding.target = NativeConversationTarget(kind: .start, clientConversationId: "lost-start",
            contextDir: "_content", engine: .codex)
        let pending = PendingEmission(binding: binding, bindingRevision: 1, id: UUID(), boxID: boxID,
            draft: .empty, text: "held followup", origin: .typed, diarized: false,
            state: .pending(deliveryAttempts: 0, lastAttemptAt: nil), createdAt: Date())
        try await repository.savePendingEmissions([pending], boxID: boxID)
        let store = PendingEmissionStore(repository: repository)
        await store.activate(boxID: boxID)
        XCTAssertTrue(store.deliveries.isEmpty)
        XCTAssertEqual(store.pending.first?.id, pending.id)
        guard case .rejected = store.pending.first?.state else {
            XCTFail("Missing startup metadata must require explicit target review")
            return
        }
    }

    @MainActor
    func testDefinitiveStartupRefusalRetriesOnlyOriginalID() async throws {
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let boxID = UUID()
        let store = PendingEmissionStore(repository: repository)
        await store.activate(boxID: boxID)
        var binding = testBinding
        binding.target = NativeConversationTarget(kind: .start, clientConversationId: "refused-start",
            contextDir: "_content", engine: .codex)
        let first = try await store.enqueue(draft: .empty, text: "first", origin: .typed,
            diarized: false, boxID: boxID, binding: binding, bindingRevision: 1)
        let second = try await store.enqueue(draft: .empty, text: "second", origin: .typed,
            diarized: false, boxID: boxID, binding: binding, bindingRevision: 1)
        await store.handleReceipt(NativeEmissionReceipt(emissionID: first.id, disposition: .rejected,
            reason: "invalid model", definitive: true))
        let ledger = try await repository.loadConversationStartups(boxID: boxID)
        XCTAssertEqual(ledger.first?.state, .prepared)
        XCTAssertEqual(ledger.first?.firstEmissionId, first.id)
        await store.retry(id: first.id)
        XCTAssertEqual(store.deliveries.map(\.id), [first.id])
        XCTAssertTrue(store.pending.contains { $0.id == second.id })
    }

    @MainActor
    func testNewGestureAfterRefusalCanReplaceFirstButDelayedCaptureCannot() async throws {
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let boxID = UUID()
        let store = PendingEmissionStore(repository: repository)
        await store.activate(boxID: boxID)
        var binding = testBinding
        binding.target = NativeConversationTarget(kind: .start, clientConversationId: "replace-start",
            contextDir: "_content", engine: .codex)
        let first = try await store.enqueue(draft: .empty, text: "first", origin: .typed,
            diarized: false, boxID: boxID, binding: binding)
        let delayedPermission = store.replacementFirstEmissionID(for: binding)
        XCTAssertNil(delayedPermission)
        await store.handleReceipt(NativeEmissionReceipt(emissionID: first.id, disposition: .rejected,
            reason: "invalid request", definitive: true))
        let delayed = try await store.enqueue(draft: .empty, text: "delayed", origin: .typed,
            diarized: false, boxID: boxID, binding: binding, replacesFirstEmissionID: delayedPermission)
        XCTAssertTrue(store.deliveries.isEmpty)
        guard case .rejected = store.pending.first(where: { $0.id == delayed.id })?.state else {
            XCTFail("A capture from before refusal must settle visibly")
            return
        }
        let replacementPermission = store.replacementFirstEmissionID(for: binding)
        XCTAssertEqual(replacementPermission, first.id)
        let edited = try await store.enqueue(draft: .empty, text: "restored and edited", origin: .typed,
            diarized: false, boxID: boxID, binding: binding, replacesFirstEmissionID: replacementPermission)
        XCTAssertEqual(store.deliveries.map(\.id), [edited.id])
        let ledger = try await repository.loadConversationStartups(boxID: boxID)
        XCTAssertEqual(ledger.first?.firstEmissionId, edited.id)
        XCTAssertEqual(ledger.first?.state, .attempted)
        XCTAssertTrue(store.pending.contains { $0.id == delayed.id })
        let restored = try await repository.loadPendingEmissions(boxID: boxID)
        XCTAssertEqual(restored.first { $0.id == edited.id }?.replacesFirstEmissionID, first.id)
    }

    func testAtomicManifestReloadsForItsBox() async throws {
        let boxID = UUID()
        let repository = ComposerDraftRepository(rootURL: rootURL)
        var draft = ComposerDraft.empty
        ComposerDraftReducer.reduce(&draft, .setText("durable text"))
        try await repository.save(draft, boxID: boxID, scope: .conversation)

        let restored = try await ComposerDraftRepository(rootURL: rootURL).load(boxID: boxID, scope: .conversation)
        XCTAssertEqual(restored, draft)
        let files = try FileManager.default.contentsOfDirectory(atPath: rootURL.appendingPathComponent(boxID.uuidString.lowercased()).path)
        XCTAssertEqual(files, ["manifest.json"])
    }

    @MainActor
    func testConversationDraftStoredBeforeScopesStillLoads() async throws {
        let suite = "ComposerDraftScopeLegacy.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let boxID = UUID()
        var draft = ComposerDraft.empty
        ComposerDraftReducer.reduce(&draft, .setText("written by an older build"))
        let boxDirectory = rootURL.appendingPathComponent(boxID.uuidString.lowercased(), isDirectory: true)
        try FileManager.default.createDirectory(at: boxDirectory, withIntermediateDirectories: true)
        try JSONEncoder().encode(ComposerDraftManifest(boxID: boxID, draft: draft))
            .write(to: boxDirectory.appendingPathComponent("manifest.json"))
        let repository = ComposerDraftRepository(rootURL: rootURL)

        let conversation = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        await conversation.activate(boxID: boxID)
        let newThought = ComposerDraftStore(scope: .newThought, repository: repository, defaults: defaults)
        await newThought.activate(boxID: boxID)

        XCTAssertEqual(conversation.draft.text, "written by an older build")
        XCTAssertEqual(newThought.draft.text, "")
    }

    @MainActor
    func testScopesKeepSeparateDraftsForOneBox() async throws {
        let suite = "ComposerDraftScopes.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let boxID = UUID()
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let conversation = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        let newThought = ComposerDraftStore(scope: .newThought, repository: repository, defaults: defaults)
        await conversation.activate(boxID: boxID)
        await newThought.activate(boxID: boxID)

        conversation.setText("half a chat message")
        newThought.setText("half a new thought")
        await conversation.flush()
        await newThought.flush()
        await newThought.clearForSending(boxID: boxID)

        let relaunchedConversation = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        let relaunchedNewThought = ComposerDraftStore(scope: .newThought, repository: repository, defaults: defaults)
        await relaunchedConversation.activate(boxID: boxID)
        await relaunchedNewThought.activate(boxID: boxID)
        XCTAssertEqual(relaunchedConversation.draft.text, "half a chat message", "sending a new thought leaves the chat draft")
        XCTAssertEqual(relaunchedNewThought.draft.text, "")
        let files = try FileManager.default.contentsOfDirectory(
            atPath: rootURL.appendingPathComponent(boxID.uuidString.lowercased()).path
        )
        XCTAssertEqual(Set(files), ["manifest.json", "new-thought.json"])
    }

    @MainActor
    func testNewThoughtNeverAdoptsTheLegacyTextDraft() async throws {
        let suite = "ComposerDraftScopeDefaults.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let boxID = UUID()
        defaults.set("an old chat draft", forKey: "draft.\(boxID.uuidString)")
        let repository = ComposerDraftRepository(rootURL: rootURL)

        let newThought = ComposerDraftStore(scope: .newThought, repository: repository, defaults: defaults)
        await newThought.activate(boxID: boxID)
        XCTAssertEqual(newThought.draft.text, "")

        let conversation = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        await conversation.activate(boxID: boxID)
        XCTAssertEqual(conversation.draft.text, "an old chat draft")
    }

    func testCorruptManifestIsQuarantined() async throws {
        let boxID = UUID()
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let manifestURL = await repository.manifestURL(boxID: boxID, scope: .conversation)
        try FileManager.default.createDirectory(at: manifestURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data("not json".utf8).write(to: manifestURL)

        await XCTAssertThrowsErrorAsync {
            _ = try await repository.load(boxID: boxID, scope: .conversation)
        }
        let files = try FileManager.default.contentsOfDirectory(atPath: manifestURL.deletingLastPathComponent().path)
        XCTAssertFalse(files.contains("manifest.json"))
        XCTAssertTrue(files.contains { $0.hasPrefix("manifest.corrupt-") })
    }

    func testPayloadRoundTripAndFilenameValidation() async throws {
        let boxID = UUID()
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let expected = Data("image bytes".utf8)

        try await repository.savePayload(expected, filename: "image-1.jpg", boxID: boxID)
        let restored = try await repository.loadPayload(filename: "image-1.jpg", boxID: boxID)
        XCTAssertEqual(restored, expected)
        await XCTAssertThrowsErrorAsync {
            try await repository.savePayload(expected, filename: "../outside.jpg", boxID: boxID)
        }
        try await repository.removePayload(filename: "image-1.jpg", boxID: boxID)
        await XCTAssertThrowsErrorAsync {
            _ = try await repository.loadPayload(filename: "image-1.jpg", boxID: boxID)
        }
    }

    @MainActor
    func testEraseDetachesOldDraftBeforeTakingDictationRestartSeed() async throws {
        let suite = "ComposerDraftErase.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let boxID = UUID()
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let store = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        await store.activate(boxID: boxID)
        store.setText("old dictated words")

        let discarded = try XCTUnwrap(store.detachCurrentDraftForDiscard())
        let restartSeed = store.draft.text
        store.setText("new words after erase")
        await store.finishDiscarding(discarded)
        await store.flush()

        XCTAssertEqual(restartSeed, "")
        XCTAssertEqual(store.draft.text, "new words after erase")
        let relaunched = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        await relaunched.activate(boxID: boxID)
        XCTAssertEqual(relaunched.draft.text, "new words after erase")
    }

    @MainActor
    func testStoredImagesKeepStableIDsAcrossRemovalAndRelaunch() async throws {
        let suite = "ComposerDraftImages.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let boxID = UUID()
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let store = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        await store.activate(boxID: boxID)

        await store.addImage(data: Data("first".utf8), mimeType: "image/jpeg", fileExtension: "jpg")
        await store.addImage(data: Data("second".utf8), mimeType: "image/jpeg", fileExtension: "jpg")
        await store.removeImage(id: 1)

        XCTAssertEqual(store.draft.images.map(\.id), [2])
        XCTAssertEqual(store.draft.nextImageID, 3)
        XCTAssertFalse(store.draft.text.contains("[image#1]"))
        XCTAssertTrue(store.draft.text.contains("[image#2]"))

        let relaunched = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        await relaunched.activate(boxID: boxID)
        XCTAssertEqual(relaunched.draft.images.map(\.id), [2])
        let attachments = try await relaunched.emissionImages(from: relaunched.draft, boxID: boxID)
        XCTAssertEqual(attachments.map(\.id), [2])
        XCTAssertEqual(attachments.first?.dataBase64, Data("second".utf8).base64EncodedString())
    }

    @MainActor
    func testInterruptedImageProcessingRestoresAsRetryableFailure() async throws {
        let suite = "ComposerDraftImageProcessing.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let boxID = UUID()
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let store = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        await store.activate(boxID: boxID)

        let imported = await store.beginImageImport(data: Data("source".utf8), mimeType: "image/png")
        let image = try XCTUnwrap(imported)
        XCTAssertEqual(image.state, .uploading(progress: 0))

        let relaunched = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        await relaunched.activate(boxID: boxID)
        XCTAssertEqual(
            relaunched.draft.images.first?.state,
            .failed(message: "Image processing was interrupted. Retry to continue.")
        )
        XCTAssertEqual(relaunched.restoreNotice, "An interrupted attachment is ready to retry.")
        let restoredData = await relaunched.imageData(for: image, boxID: boxID)
        XCTAssertEqual(restoredData, Data("source".utf8))
    }

    @MainActor
    func testRelaunchRemovesManifestImagesWithMissingPayloads() async throws {
        let suite = "ComposerDraftMissingImage.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let boxID = UUID()
        let repository = ComposerDraftRepository(rootURL: rootURL)
        var draft = ComposerDraft.empty
        ComposerDraftReducer.reduce(
            &draft,
            .addImage(DraftImage(id: 4, filename: "missing.jpg", mimeType: "image/jpeg", state: .local))
        )
        try await repository.save(draft, boxID: boxID, scope: .conversation)

        let store = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        await store.activate(boxID: boxID)

        XCTAssertTrue(store.draft.images.isEmpty)
        XCTAssertFalse(store.draft.text.contains("[image#4]"))
        XCTAssertEqual(store.restoreNotice, "Some draft attachments were missing and were removed.")
    }

    @MainActor
    func testFileImportUploadAndEmissionSurviveRelaunch() async throws {
        let suite = "ComposerDraftFile.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let boxID = UUID()
        let sourceURL = rootURL.appendingPathComponent("report.pdf")
        let payload = Data("report".utf8)
        try payload.write(to: sourceURL)
        let repository = ComposerDraftRepository(rootURL: rootURL.appendingPathComponent("drafts"))
        let store = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        await store.activate(boxID: boxID)

        let imported = await store.addFile(
            from: sourceURL,
            originalName: "report.pdf",
            mimeType: "application/pdf",
            size: payload.count
        )
        let file = try XCTUnwrap(imported)
        await store.setFileState(filename: file.filename, state: .uploading(progress: 0.5), boxID: boxID)
        await store.setFileProgress(filename: file.filename, progress: 0.75, boxID: boxID)
        XCTAssertEqual(store.draft.files.first?.state, .uploading(progress: 0.75))
        await store.markFileUploaded(filename: file.filename, upload: UploadedChatFile(
            path: "_tmp/report.pdf",
            originalName: "report.pdf",
            size: payload.count,
            mimetype: "application/pdf"
        ), boxID: boxID)

        let relaunched = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        await relaunched.activate(boxID: boxID)
        let emitted = try relaunched.emissionFiles(from: relaunched.draft)
        XCTAssertEqual(emitted.map(\.path), ["_tmp/report.pdf"])
        XCTAssertEqual(relaunched.draft.text, "[file#1]")
    }

    @MainActor
    func testSelectionCommandIsDurableIdempotentAndEmitsTypedSelection() async throws {
        let suite = "ComposerDraftSelectionCommand.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let boxID = UUID()
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let store = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        await store.activate(boxID: boxID)
        let command = NativeComposerCommand(
            id: "selection-command-1",
            selection: NativeComposerCommand.Selection(
                ref: "/notes/plan.md",
                text: "Ship the complete contract",
                position: "body; paragraph 2"
            )
        )

        let first = await store.applySelectionCommand(command, boxID: boxID)
        let duplicate = await store.applySelectionCommand(command, boxID: boxID)

        XCTAssertTrue(first.accepted)
        XCTAssertEqual(duplicate, first)
        XCTAssertEqual(store.draft.selections.count, 1)
        XCTAssertEqual(store.draft.text, "[selection#1]")
        XCTAssertEqual(store.draft.processedCommandIDs, [command.id])

        let relaunched = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        await relaunched.activate(boxID: boxID)
        let afterRelaunch = await relaunched.applySelectionCommand(command, boxID: boxID)
        XCTAssertEqual(afterRelaunch, first)
        XCTAssertEqual(relaunched.draft.selections.count, 1)
        XCTAssertEqual(relaunched.draft.text, "[selection#1]")
        XCTAssertEqual(
            relaunched.emissionSelections(from: relaunched.draft),
            [NativeEmissionSelection(
                id: 1,
                ref: "/notes/plan.md",
                text: "Ship the complete contract",
                position: "body; paragraph 2",
                anchor: nil,
                spokenWords: nil
            )]
        )

        await relaunched.removeSelection(id: 1)
        XCTAssertTrue(relaunched.draft.selections.isEmpty)
        XCTAssertEqual(relaunched.draft.text, "")
    }

    /// A point in a figure keeps everything the page recorded about it through the
    /// draft, a relaunch and the emission. The input is the shared fixture.
    @MainActor
    func testFigureSelectionSurvivesRelaunchAndReachesTheEmission() async throws {
        let fixture = try XCTUnwrap(MobileContractFixtures.load("composer-command").first { $0.name == "add-figure-selection" }?.fixture)
        let input = try XCTUnwrap(fixture["input"] as? [String: Any])
        let command = try JSONDecoder().decode(NativeComposerCommand.self, from: MobileContractFixtures.jsonData(from: input))
        let suite = "ComposerDraftFigureSelection.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let boxID = UUID()
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let store = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        await store.activate(boxID: boxID)
        let acknowledgement = await store.applySelectionCommand(command, boxID: boxID)
        XCTAssertTrue(acknowledgement.accepted)

        let relaunched = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        await relaunched.activate(boxID: boxID)
        XCTAssertEqual(relaunched.draft.selections.map(\.sourceLabel), ["Point in Orbit, on moon"])
        XCTAssertEqual(relaunched.emissionSelections(from: relaunched.draft).map(\.figure), [FigurePoint(
            x: 300, y: 200, width: 640, height: 400, tapError: 26, targets: ["moon", "planets"], embed: "speed=2",
            host: .init(ref: "/_content/courses/Tides.doc.card", position: "body; heading: Eclipses (#eclipses); ~line 12"),
            state: "tick 240, playing; speed=2; seed 42",
            stateFile: "_tmp/chat/0b6c1f0e-6b1f-4a52-9d53-3f1f6f0f2a11/figure-state.json"
        )])
    }

    @MainActor
    func testSelectionCommandUsesActiveVoiceAnchorThenReturnsToTypedTokens() async throws {
        let suite = "ComposerDraftVoiceSelection.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let boxID = UUID()
        let store = ComposerDraftStore(
            scope: .conversation,
            repository: ComposerDraftRepository(rootURL: rootURL),
            defaults: defaults
        )
        await store.activate(boxID: boxID)
        store.setVoiceSelectionContext(
            transcript: "one two three four five six seven eight nine ten",
            active: true
        )
        let voiceCommand = NativeComposerCommand(
            id: "voice-selection",
            selection: NativeComposerCommand.Selection(ref: "/voice.md", text: "voice", position: "line 1")
        )

        let voiceAcknowledgement = await store.applySelectionCommand(voiceCommand, boxID: boxID)
        XCTAssertTrue(voiceAcknowledgement.accepted)
        XCTAssertEqual(store.draft.selections.first?.anchor, "three four five six seven eight nine ten")
        XCTAssertEqual(store.draft.selections.first?.spokenWords, 10)
        XCTAssertFalse(store.draft.text.contains("[selection#1]"))

        store.setVoiceSelectionContext(transcript: "", active: false)
        let typedCommand = NativeComposerCommand(
            id: "typed-selection",
            selection: NativeComposerCommand.Selection(ref: "/typed.md", text: "typed", position: "line 2")
        )
        let typedAcknowledgement = await store.applySelectionCommand(typedCommand, boxID: boxID)
        XCTAssertTrue(typedAcknowledgement.accepted)
        XCTAssertTrue(store.draft.text.contains("[selection#2]"))
        XCTAssertNil(store.draft.selections.last?.anchor)
        XCTAssertNil(store.draft.selections.last?.spokenWords)
    }

    @MainActor
    func testSelectionCommandBeforeStartupActivationRestoresThenPersists() async throws {
        let boxID = UUID()
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let store = ComposerDraftStore(scope: .conversation, repository: repository)
        let command = NativeComposerCommand(
            id: "startup-selection",
            selection: NativeComposerCommand.Selection(
                ref: "/startup.md",
                text: "arrived early",
                position: "line 1"
            )
        )

        let acknowledgement = await store.applySelectionCommand(command, boxID: boxID)

        XCTAssertTrue(acknowledgement.accepted)
        XCTAssertTrue(store.isReady)
        let relaunched = ComposerDraftStore(scope: .conversation, repository: repository)
        await relaunched.activate(boxID: boxID)
        XCTAssertEqual(relaunched.draft.selections.first?.text, "arrived early")
        XCTAssertTrue(relaunched.draft.text.contains("[selection#1]"))
    }

    @MainActor
    func testRapidActivationCannotLetOlderBoxOverwriteNewerBox() async throws {
        let firstBoxID = UUID()
        let secondBoxID = UUID()
        let repository = ComposerDraftRepository(rootURL: rootURL)
        var firstDraft = ComposerDraft.empty
        ComposerDraftReducer.reduce(&firstDraft, .setText("first"))
        var secondDraft = ComposerDraft.empty
        ComposerDraftReducer.reduce(&secondDraft, .setText("second"))
        try await repository.save(firstDraft, boxID: firstBoxID, scope: .conversation)
        try await repository.save(secondDraft, boxID: secondBoxID, scope: .conversation)
        let store = ComposerDraftStore(scope: .conversation, repository: repository)

        let firstActivation = Task { await store.activate(boxID: firstBoxID) }
        await Task.yield()
        await store.activate(boxID: secondBoxID)
        await firstActivation.value

        XCTAssertTrue(store.isReady)
        XCTAssertEqual(store.draft.text, "second")
    }

    func testLegacyManifestWithoutProcessedCommandIDsStillDecodes() throws {
        let json = #"{"text":"","selection":{"location":0,"length":0},"images":[],"files":[],"selections":[],"nextImageID":1,"nextFileID":1,"nextSelectionID":1}"#
        let draft = try JSONDecoder().decode(ComposerDraft.self, from: Data(json.utf8))

        XCTAssertEqual(draft, .empty)
    }

    @MainActor
    func testPendingEmissionsPersistReplayAndHandleOutOfOrderReceipts() async throws {
        let boxID = UUID()
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let store = PendingEmissionStore(repository: repository)
        await store.activate(boxID: boxID)
        var firstDraft = ComposerDraft.empty
        ComposerDraftReducer.reduce(&firstDraft, .setText("first"))
        var secondDraft = ComposerDraft.empty
        ComposerDraftReducer.reduce(&secondDraft, .setText("second"))

        let first = try await store.enqueue(
            draft: firstDraft,
            text: "first",
            origin: .typed,
            diarized: false,
            boxID: boxID, binding: testBinding, bindingRevision: 1
        )
        let second = try await store.enqueue(
            draft: secondDraft,
            text: "second",
            origin: .voice,
            diarized: true,
            boxID: boxID, binding: testBinding, bindingRevision: 1
        )
        await store.markDeliveryAttempt(id: first.id, at: Date(timeIntervalSince1970: 10))
        await store.markDeliveryAttempt(id: second.id, at: Date(timeIntervalSince1970: 11))

        let relaunched = PendingEmissionStore(repository: repository)
        await relaunched.activate(boxID: boxID)
        XCTAssertEqual(relaunched.deliveries.map(\.id), [first.id, second.id])
        XCTAssertEqual(
            relaunched.pending.map(\.state),
            [
                .pending(deliveryAttempts: 1, lastAttemptAt: Date(timeIntervalSince1970: 10)),
                .pending(deliveryAttempts: 1, lastAttemptAt: Date(timeIntervalSince1970: 11))
            ]
        )
        await relaunched.markDeliveryAttempt(id: first.id, at: Date(timeIntervalSince1970: 12))
        XCTAssertEqual(
            relaunched.pending.first?.state,
            .pending(deliveryAttempts: 2, lastAttemptAt: Date(timeIntervalSince1970: 12))
        )

        await relaunched.handleReceipt(NativeEmissionReceipt(
            emissionID: second.id,
            disposition: .queued,
            reason: nil
        ))
        await relaunched.handleReceipt(NativeEmissionReceipt(
            emissionID: first.id,
            disposition: .rejected,
            reason: "offline"
        ))
        XCTAssertEqual(relaunched.pending.map(\.id), [first.id])
        XCTAssertEqual(relaunched.pending.first?.state, .rejected(reason: "offline"))
        XCTAssertTrue(relaunched.deliveries.isEmpty)

        await relaunched.retry(id: first.id)
        XCTAssertEqual(relaunched.deliveries.map(\.id), [first.id])
        await relaunched.handleReceipt(NativeEmissionReceipt(
            emissionID: first.id,
            disposition: .sent,
            reason: nil
        ))
        XCTAssertTrue(relaunched.pending.isEmpty)
        XCTAssertTrue(relaunched.deliveries.isEmpty)
    }

    @MainActor
    func testPendingRestoreKeepsPayloadWhileDiscardDeletesIt() async throws {
        let boxID = UUID()
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let store = PendingEmissionStore(repository: repository)
        await store.activate(boxID: boxID)
        let filename = "image-pending.jpg"
        try await repository.savePayload(Data("image".utf8), filename: filename, boxID: boxID)
        var draft = ComposerDraft.empty
        ComposerDraftReducer.reduce(
            &draft,
            .addImage(DraftImage(id: 1, filename: filename, mimeType: "image/jpeg", state: .local))
        )

        let first = try await store.enqueue(
            draft: draft,
            text: draft.text,
            origin: .typed,
            diarized: false,
            boxID: boxID, binding: testBinding, bindingRevision: 1
        )
        let restored = await store.takeForRestore(id: first.id)
        let restoredPayload = try await repository.loadPayload(filename: filename, boxID: boxID)
        XCTAssertNotNil(restored)
        XCTAssertEqual(restoredPayload, Data("image".utf8))

        let second = try await store.enqueue(
            draft: draft,
            text: draft.text,
            origin: .typed,
            diarized: false,
            boxID: boxID, binding: testBinding, bindingRevision: 1
        )
        await store.discard(id: second.id)
        await XCTAssertThrowsErrorAsync {
            _ = try await repository.loadPayload(filename: filename, boxID: boxID)
        }
    }

    @MainActor
    func testPendingStoreSwitchesBoxesWithoutCrossDelivery() async throws {
        let firstBoxID = UUID()
        let secondBoxID = UUID()
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let store = PendingEmissionStore(repository: repository)
        await store.activate(boxID: firstBoxID)
        let first = try await store.enqueue(
            draft: .empty,
            text: "first box",
            origin: .typed,
            diarized: false,
            boxID: firstBoxID, binding: testBinding, bindingRevision: 1
        )

        await store.activate(boxID: secondBoxID)
        XCTAssertTrue(store.pending.isEmpty)
        XCTAssertTrue(store.deliveries.isEmpty)
        let second = try await store.enqueue(
            draft: .empty,
            text: "second box",
            origin: .typed,
            diarized: false,
            boxID: secondBoxID, binding: testBinding, bindingRevision: 1
        )
        XCTAssertEqual(store.deliveries.map(\.id), [second.id])

        await store.activate(boxID: firstBoxID)
        XCTAssertEqual(store.pending.map(\.id), [first.id])
        XCTAssertEqual(store.deliveries.map(\.id), [first.id])
    }

    @MainActor
    func testVoicePreparationSurvivesRelaunchWithoutClobberingNextDraft() async throws {
        let suite = "VoicePreparation.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let boxID = UUID()
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let draftStore = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        let pendingStore = PendingEmissionStore(repository: repository)
        await draftStore.activate(boxID: boxID)
        await pendingStore.activate(boxID: boxID)
        draftStore.setText("original live <send-message phrase=\"send now\" />")
        await draftStore.flush()
        let snapshot = draftStore.draft
        let audioURL = rootURL.deletingLastPathComponent()
            .appendingPathComponent("voice-source-\(UUID().uuidString).wav")
        try Data("voice bytes".utf8).write(to: audioURL)
        defer { try? FileManager.default.removeItem(at: audioURL) }

        let preparation = try await pendingStore.stageVoicePreparation(
            draft: snapshot,
            liveTranscript: snapshot.text,
            priorInput: "original",
            action: .send,
            matchedPhrase: "send now",
            diarizationRequested: true,
            audioURL: audioURL,
            boxID: boxID, binding: testBinding, bindingRevision: 1
        )
        await draftStore.clearForSending(boxID: boxID)
        draftStore.setText("next draft")
        await draftStore.flush()
        let nextEmission = try await pendingStore.enqueue(
            draft: draftStore.draft,
            text: "next draft",
            origin: .typed,
            diarized: false,
            boxID: boxID, binding: testBinding, bindingRevision: 1
        )
        XCTAssertTrue(pendingStore.deliveries.isEmpty, "later sends wait behind durable voice preparation")

        let relaunchedPending = PendingEmissionStore(repository: repository)
        await relaunchedPending.activate(boxID: boxID)
        let relaunchedDraft = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        await relaunchedDraft.activate(boxID: boxID)
        XCTAssertEqual(relaunchedPending.voicePreparations, [preparation])
        XCTAssertEqual(
            relaunchedPending.voicePreparations.first?.diarizationRequested,
            true,
            "a relaunch resumes before the web re-posts its HQ state"
        )
        XCTAssertEqual(relaunchedDraft.draft.text, "next draft")
        XCTAssertTrue(relaunchedPending.deliveries.isEmpty)
        let restoredAudioURL = await relaunchedPending.voiceAudioURL(for: preparation)
        let durableAudioURL = try XCTUnwrap(restoredAudioURL)
        XCTAssertEqual(try Data(contentsOf: durableAudioURL), Data("voice bytes".utf8))

        try await relaunchedPending.finishVoicePreparation(
            id: preparation.id,
            outcome: .hq(
                text: "original HQ <send-message phrase=\"send now\" />",
                diarized: true,
                service: "test-hq"
            )
        )
        XCTAssertTrue(relaunchedPending.voicePreparations.isEmpty)
        XCTAssertEqual(relaunchedPending.pending.map(\.id), [preparation.id, nextEmission.id])
        XCTAssertEqual(relaunchedPending.deliveries.map(\.id), [preparation.id, nextEmission.id])
        XCTAssertEqual(relaunchedPending.pending.first?.draft, snapshot)
        XCTAssertEqual(relaunchedPending.pending.first?.diarized, true)
        XCTAssertEqual(relaunchedPending.deliveries.first?.hqText, true)
        XCTAssertEqual(relaunchedPending.deliveries.first?.hqService, "test-hq")
        XCTAssertEqual(relaunchedDraft.draft.text, "next draft")
        await XCTAssertThrowsErrorAsync {
            _ = try await repository.loadPayload(
                filename: try XCTUnwrap(preparation.audioFilename),
                boxID: boxID
            )
        }
    }

    @MainActor
    func testVoicePreparationFallbackProvenanceSurvivesRelaunch() async throws {
        let boxID = UUID()
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let store = PendingEmissionStore(repository: repository)
        await store.activate(boxID: boxID)
        let audioURL = rootURL.deletingLastPathComponent()
            .appendingPathComponent("voice-fallback-\(UUID().uuidString).wav")
        try Data("voice bytes".utf8).write(to: audioURL)
        defer { try? FileManager.default.removeItem(at: audioURL) }
        let preparation = try await store.stageVoicePreparation(
            draft: .empty,
            liveTranscript: "realtime text",
            priorInput: "",
            action: .send,
            matchedPhrase: "send message",
            audioURL: audioURL,
            boxID: boxID,
            binding: testBinding,
            bindingRevision: 1
        )

        try await store.finishVoicePreparation(
            id: preparation.id,
            outcome: .fallback(text: "realtime text")
        )
        XCTAssertEqual(store.pending.first?.hqFallback, true)
        XCTAssertNil(store.pending.first?.hqText)
        XCTAssertEqual(store.deliveries.first?.hqFallback, true)

        let relaunched = PendingEmissionStore(repository: repository)
        await relaunched.activate(boxID: boxID)
        XCTAssertEqual(relaunched.pending.first?.hqFallback, true)
        XCTAssertEqual(relaunched.deliveries.first?.hqFallback, true)
    }

    @MainActor
    func testLegacyTextMigratesOnceAndBoxSwitchingRestoresIndependentDrafts() async throws {
        let suite = "ComposerDraftTests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let firstBox = UUID()
        let secondBox = UUID()
        defaults.set("legacy text", forKey: "draft.\(firstBox.uuidString)")
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let store = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)

        await store.activate(boxID: firstBox)
        XCTAssertEqual(store.draft.text, "legacy text")
        XCTAssertNil(defaults.string(forKey: "draft.\(firstBox.uuidString)"))
        store.setText("first box")
        await store.flush()
        await store.activate(boxID: secondBox)
        XCTAssertEqual(store.draft.text, "")
        store.setText("second box")
        await store.flush()
        await store.activate(boxID: firstBox)
        XCTAssertEqual(store.draft.text, "first box")
    }

    func testLegacyAwaitingWebViewStateDecodesAsNeverAttemptedPending() throws {
        let json = #"{"awaitingWebView":{}}"#
        let state = try JSONDecoder().decode(PendingEmissionState.self, from: Data(json.utf8))

        XCTAssertEqual(state, .pending(deliveryAttempts: 0, lastAttemptAt: nil))
    }

    func testLegacyAwaitingReceiptStateDecodesPreservingAttemptAndDate() throws {
        let sentAt = Date(timeIntervalSince1970: 1_000)
        let json = """
        {"awaitingReceipt":{"attempt":3,"sentAt":\(sentAt.timeIntervalSinceReferenceDate)}}
        """
        let state = try JSONDecoder().decode(PendingEmissionState.self, from: Data(json.utf8))

        XCTAssertEqual(state, .pending(deliveryAttempts: 3, lastAttemptAt: sentAt))
    }

    func testPendingEmissionStateRoundTripsThroughItsNewEncoding() throws {
        let states: [PendingEmissionState] = [
            .pending(deliveryAttempts: 0, lastAttemptAt: nil),
            .pending(deliveryAttempts: 4, lastAttemptAt: Date(timeIntervalSince1970: 2_000)),
            .rejected(reason: "offline")
        ]

        for state in states {
            let encoded = try JSONEncoder().encode(state)
            XCTAssertEqual(try JSONDecoder().decode(PendingEmissionState.self, from: encoded), state)
        }

        let neverAttempted = try JSONEncoder().encode(PendingEmissionState.pending(deliveryAttempts: 0, lastAttemptAt: nil))
        XCTAssertEqual(String(decoding: neverAttempted, as: UTF8.self), #"{"pending":{"deliveryAttempts":0}}"#)
    }

    @MainActor
    func testStoredEmissionWithLegacyStateReplaysWithItsOriginalAttemptCount() async throws {
        let boxID = UUID()
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let store = PendingEmissionStore(repository: repository)
        await store.activate(boxID: boxID)
        var draft = ComposerDraft.empty
        ComposerDraftReducer.reduce(&draft, .setText("stuck"))
        let emission = try await store.enqueue(
            draft: draft,
            text: "stuck",
            origin: .typed,
            diarized: false,
            boxID: boxID, binding: testBinding, bindingRevision: 1
        )
        let sentAt = Date(timeIntervalSince1970: 1_500)
        await store.markDeliveryAttempt(id: emission.id, at: sentAt)

        // Rewrite the persisted manifest in the pre-collapse encoding, reusing the
        // encoder's own numbers so the fixture matches what a real device holds.
        let url = await repository.pendingManifestURL(boxID: boxID)
        var manifest = try XCTUnwrap(
            JSONSerialization.jsonObject(with: try Data(contentsOf: url)) as? [String: Any]
        )
        var emissions = try XCTUnwrap(manifest["emissions"] as? [[String: Any]])
        let state = try XCTUnwrap(emissions[0]["state"] as? [String: Any])
        let pendingPayload = try XCTUnwrap(state["pending"] as? [String: Any])
        emissions[0]["state"] = [
            "awaitingReceipt": [
                "attempt": try XCTUnwrap(pendingPayload["deliveryAttempts"]),
                "sentAt": try XCTUnwrap(pendingPayload["lastAttemptAt"])
            ]
        ]
        manifest["emissions"] = emissions
        try JSONSerialization.data(withJSONObject: manifest).write(to: url)

        let relaunched = PendingEmissionStore(repository: repository)
        await relaunched.activate(boxID: boxID)
        XCTAssertEqual(
            relaunched.pending.map(\.state),
            [.pending(deliveryAttempts: 1, lastAttemptAt: sentAt)]
        )
        XCTAssertEqual(relaunched.deliveries.map(\.id), [emission.id])

        await relaunched.markDeliveryAttempt(id: emission.id, at: Date(timeIntervalSince1970: 1_600))
        XCTAssertEqual(
            relaunched.pending.first?.state,
            .pending(deliveryAttempts: 2, lastAttemptAt: Date(timeIntervalSince1970: 1_600))
        )
    }

    @MainActor
    func testMarkDeliveryAttemptIncrementsPendingAndLeavesRejectedAlone() async throws {
        let boxID = UUID()
        let store = PendingEmissionStore(repository: ComposerDraftRepository(rootURL: rootURL))
        await store.activate(boxID: boxID)
        var draft = ComposerDraft.empty
        ComposerDraftReducer.reduce(&draft, .setText("hello"))
        let emission = try await store.enqueue(
            draft: draft,
            text: "hello",
            origin: .typed,
            diarized: false,
            boxID: boxID, binding: testBinding, bindingRevision: 1
        )
        XCTAssertEqual(store.pending.first?.state, .pending(deliveryAttempts: 0, lastAttemptAt: nil))

        await store.markDeliveryAttempt(id: emission.id, at: Date(timeIntervalSince1970: 30))
        XCTAssertEqual(
            store.pending.first?.state,
            .pending(deliveryAttempts: 1, lastAttemptAt: Date(timeIntervalSince1970: 30))
        )
        await store.markDeliveryAttempt(id: emission.id, at: Date(timeIntervalSince1970: 31))
        XCTAssertEqual(
            store.pending.first?.state,
            .pending(deliveryAttempts: 2, lastAttemptAt: Date(timeIntervalSince1970: 31))
        )

        await store.handleReceipt(NativeEmissionReceipt(
            emissionID: emission.id,
            disposition: .rejected,
            reason: "offline"
        ))
        await store.markDeliveryAttempt(id: emission.id, at: Date(timeIntervalSince1970: 32))
        XCTAssertEqual(store.pending.first?.state, .rejected(reason: "offline"))

        await store.retry(id: emission.id)
        XCTAssertEqual(store.pending.first?.state, .pending(deliveryAttempts: 0, lastAttemptAt: nil))
    }

    func testRedeliveryBackoffLengthensWithAttemptsAndNeverCaps() {
        XCTAssertEqual(EmissionRedeliveryPolicy.retryDelay(afterDeliveryAttempts: 1), 10)
        XCTAssertEqual(EmissionRedeliveryPolicy.retryDelay(afterDeliveryAttempts: 2), 30)
        XCTAssertEqual(EmissionRedeliveryPolicy.retryDelay(afterDeliveryAttempts: 3), 60)
        XCTAssertEqual(EmissionRedeliveryPolicy.retryDelay(afterDeliveryAttempts: 4), 120)
        XCTAssertEqual(EmissionRedeliveryPolicy.retryDelay(afterDeliveryAttempts: 99), 120)
        // Never delivered: the ordinary delivery path handles it, unthrottled.
        XCTAssertEqual(EmissionRedeliveryPolicy.retryDelay(afterDeliveryAttempts: 0), 0)
    }

    func testRedeliveryWaitsOutTheBackoffThenFiresAtEachThreshold() {
        let sent = Date(timeIntervalSince1970: 1_000)
        XCTAssertFalse(EmissionRedeliveryPolicy.shouldRedeliver(
            deliveryAttempts: 1,
            lastAttemptAt: sent,
            now: sent.addingTimeInterval(9)
        ))
        XCTAssertTrue(EmissionRedeliveryPolicy.shouldRedeliver(
            deliveryAttempts: 1,
            lastAttemptAt: sent,
            now: sent.addingTimeInterval(10)
        ))
        XCTAssertFalse(EmissionRedeliveryPolicy.shouldRedeliver(
            deliveryAttempts: 2,
            lastAttemptAt: sent,
            now: sent.addingTimeInterval(29)
        ))
        XCTAssertTrue(EmissionRedeliveryPolicy.shouldRedeliver(
            deliveryAttempts: 2,
            lastAttemptAt: sent,
            now: sent.addingTimeInterval(30)
        ))
        XCTAssertFalse(EmissionRedeliveryPolicy.shouldRedeliver(
            deliveryAttempts: 7,
            lastAttemptAt: sent,
            now: sent.addingTimeInterval(119)
        ))
        XCTAssertTrue(EmissionRedeliveryPolicy.shouldRedeliver(
            deliveryAttempts: 7,
            lastAttemptAt: sent,
            now: sent.addingTimeInterval(120)
        ))
    }

    func testRedeliveryIgnoresUndeliveredAndRejectedAndBackwardsClocks() {
        let sent = Date(timeIntervalSince1970: 1_000)
        XCTAssertFalse(EmissionRedeliveryPolicy.shouldRedeliver(
            state: .pending(deliveryAttempts: 0, lastAttemptAt: nil),
            now: sent.addingTimeInterval(10_000)
        ))
        XCTAssertFalse(EmissionRedeliveryPolicy.shouldRedeliver(
            state: .rejected(reason: "offline"),
            now: sent.addingTimeInterval(10_000)
        ))
        XCTAssertFalse(EmissionRedeliveryPolicy.shouldRedeliver(
            deliveryAttempts: 1,
            lastAttemptAt: sent,
            now: sent.addingTimeInterval(-600)
        ))
    }

    func testEmissionStuckSinceBeforeASleepRedeliversImmediatelyOnWake() {
        let attemptedBeforeSleep = Date(timeIntervalSince1970: 1_000)
        let wake = attemptedBeforeSleep.addingTimeInterval(8 * 60 * 60)
        XCTAssertTrue(EmissionRedeliveryPolicy.shouldRedeliver(
            state: .pending(deliveryAttempts: 5, lastAttemptAt: attemptedBeforeSleep),
            now: wake
        ))
        XCTAssertTrue(EmissionRedeliveryPolicy.isLongPending(
            createdAt: attemptedBeforeSleep,
            now: wake
        ))
    }

    func testLongPendingAgeAppliesOnlyToPendingEmissions() {
        let created = Date(timeIntervalSince1970: 1_000)
        XCTAssertFalse(EmissionRedeliveryPolicy.isLongPending(
            createdAt: created,
            now: created.addingTimeInterval(29)
        ))
        XCTAssertTrue(EmissionRedeliveryPolicy.isLongPending(
            createdAt: created,
            now: created.addingTimeInterval(30)
        ))

        var emission = PendingEmission(
            id: UUID(),
            boxID: UUID(),
            draft: .empty,
            text: "hello",
            origin: .typed,
            diarized: false,
            state: .pending(deliveryAttempts: 1, lastAttemptAt: created),
            createdAt: created
        )
        XCTAssertTrue(EmissionRedeliveryPolicy.isLongPending(
            emission,
            now: created.addingTimeInterval(120)
        ))
        emission.state = .rejected(reason: "offline")
        XCTAssertFalse(EmissionRedeliveryPolicy.isLongPending(
            emission,
            now: created.addingTimeInterval(120)
        ))
    }
}

/// The inline image's ORIGINAL bytes: kept through the downscale, uploaded to
/// the box, and carried to the emission as `path`. Plan:
/// `beebox/docs/plans/chat-image-files.md` Track 4.
final class ComposerImageOriginalTests: XCTestCase {
    private var rootURL: URL!

    override func setUpWithError() throws {
        rootURL = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: rootURL, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: rootURL)
    }

    @MainActor
    private func makeStore(
        _ repository: ComposerDraftRepository,
        suite: String
    ) throws -> (ComposerDraftStore, UserDefaults) {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        return (ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults), defaults)
    }

    @MainActor
    func testImportKeepsTheOriginalAndTheLandedUploadRemovesIt() async throws {
        let suite = "ComposerImageOriginal.\(UUID().uuidString)"
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let (store, defaults) = try makeStore(repository, suite: suite)
        defer { defaults.removePersistentDomain(forName: suite) }
        let boxID = UUID()
        await store.activate(boxID: boxID)

        let begunImage = await store.beginImageImport(data: Data("original".utf8), mimeType: "image/heic")
        let begun = try XCTUnwrap(begunImage)
        let sourceFilename = begun.filename
        XCTAssertTrue(sourceFilename.hasPrefix("image-source-"))

        let importedImage = await store.completeImageImport(
            filename: begun.filename,
            data: Data("downscaled".utf8),
            mimeType: "image/jpeg",
            fileExtension: "jpg",
            boxID: boxID
        )
        let imported = try XCTUnwrap(importedImage)
        XCTAssertNotEqual(imported.filename, sourceFilename)
        XCTAssertEqual(imported.state, .local)
        XCTAssertEqual(imported.original?.filename, sourceFilename)
        XCTAssertEqual(imported.original?.mimeType, "image/heic")
        XCTAssertEqual(imported.original?.state, .uploading(progress: 0))
        XCTAssertEqual(imported.payloadFilenames, [imported.filename, sourceFilename])
        // The source payload is the only copy of the original bytes.
        let keptBytes = try await repository.loadPayload(filename: sourceFilename, boxID: boxID)
        XCTAssertEqual(keptBytes, Data("original".utf8))
        let originalBytes = await store.imageOriginalData(for: imported, boxID: boxID)
        XCTAssertEqual(originalBytes, Data("original".utf8))

        await store.setImageOriginalProgress(filename: begun.filename, progress: 0.5, boxID: boxID)
        XCTAssertEqual(store.draft.images.first?.original?.state, .uploading(progress: 0.5))

        await store.markImageOriginalUploaded(filename: begun.filename, path: "_tmp/original.heic", boxID: boxID)
        let uploaded = try XCTUnwrap(store.draft.images.first)
        XCTAssertEqual(uploaded.original?.state, .uploaded(path: "_tmp/original.heic"))
        XCTAssertEqual(uploaded.payloadFilenames, [uploaded.filename])
        await XCTAssertThrowsErrorAsync {
            _ = try await repository.loadPayload(filename: sourceFilename, boxID: boxID)
        }

        let attachments = try await store.emissionImages(from: store.draft, boxID: boxID)
        XCTAssertEqual(attachments.map(\.path), ["_tmp/original.heic"])
        XCTAssertEqual(attachments.first?.dataBase64, Data("downscaled".utf8).base64EncodedString())
    }

    @MainActor
    func testRemovalAndDiscardClearBothPayloads() async throws {
        let suite = "ComposerImageOriginalCleanup.\(UUID().uuidString)"
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let (store, defaults) = try makeStore(repository, suite: suite)
        defer { defaults.removePersistentDomain(forName: suite) }
        let boxID = UUID()
        await store.activate(boxID: boxID)

        let begunImage = await store.beginImageImport(data: Data("original".utf8), mimeType: "image/png")
        let begun = try XCTUnwrap(begunImage)
        let importedImage = await store.completeImageImport(
            filename: begun.filename,
            data: Data("downscaled".utf8),
            mimeType: "image/png",
            fileExtension: "png",
            boxID: boxID
        )
        let imported = try XCTUnwrap(importedImage)
        let snapshot = store.draft

        await store.removeImage(id: imported.id)
        for filename in imported.payloadFilenames {
            await XCTAssertThrowsErrorAsync {
                _ = try await repository.loadPayload(filename: filename, boxID: boxID)
            }
        }

        // The pending/discard path removes the same list.
        for filename in imported.payloadFilenames {
            try await repository.savePayload(Data("bytes".utf8), filename: filename, boxID: boxID)
        }
        await store.discard(snapshot, boxID: boxID)
        for filename in imported.payloadFilenames {
            await XCTAssertThrowsErrorAsync {
                _ = try await repository.loadPayload(filename: filename, boxID: boxID)
            }
        }
    }

    func testDraftJSONRoundTripsWithAndWithoutTheOriginalKey() throws {
        var draft = ComposerDraft.empty
        ComposerDraftReducer.reduce(&draft, .addImage(DraftImage(
            id: 1,
            filename: "image-1.jpg",
            mimeType: "image/jpeg",
            state: .local,
            original: DraftOriginal(
                filename: "image-source-1.heic",
                mimeType: "image/heic",
                state: .uploaded(path: "_tmp/a.heic")
            )
        )))
        let encoded = try JSONEncoder().encode(draft)
        XCTAssertEqual(try JSONDecoder().decode(ComposerDraft.self, from: encoded), draft)

        // A draft persisted by a build that had no originals carries no key.
        var object = try XCTUnwrap(JSONSerialization.jsonObject(with: encoded) as? [String: Any])
        var images = try XCTUnwrap(object["images"] as? [[String: Any]])
        XCTAssertNotNil(images[0]["original"])
        images[0].removeValue(forKey: "original")
        object["images"] = images
        let legacy = try JSONSerialization.data(withJSONObject: object)
        let decoded = try JSONDecoder().decode(ComposerDraft.self, from: legacy)
        XCTAssertNil(decoded.images.first?.original)
        XCTAssertEqual(decoded.images.first?.payloadFilenames, ["image-1.jpg"])
    }

    func testEmissionImageEncodesPathOnlyWhenTheOriginalLanded() throws {
        let withoutPath = ChatImageAttachment(id: 1, mimeType: "image/png", dataBase64: "aW1n")
        let withPath = ChatImageAttachment(id: 2, mimeType: "image/png", dataBase64: "aW1n", path: "_tmp/a.png")

        let bare = try XCTUnwrap(
            JSONSerialization.jsonObject(with: try JSONEncoder().encode(withoutPath)) as? [String: Any]
        )
        XCTAssertNil(bare["path"])
        XCTAssertEqual(Set(bare.keys), ["id", "mimeType", "dataBase64"])

        let full = try XCTUnwrap(
            JSONSerialization.jsonObject(with: try JSONEncoder().encode(withPath)) as? [String: Any]
        )
        XCTAssertEqual(full["path"] as? String, "_tmp/a.png")

        // An emission from a build that sent no path still decodes.
        let decoded = try JSONDecoder().decode(
            ChatImageAttachment.self,
            from: Data(#"{"id":3,"mimeType":"image/png","dataBase64":"aW1n"}"#.utf8)
        )
        XCTAssertNil(decoded.path)
    }

    func testSendGateBlocksOnlyWhileTheOriginalIsStillUploading() {
        func draft(_ original: DraftOriginal?) -> ComposerDraft {
            var value = ComposerDraft.empty
            value.images = [DraftImage(
                id: 1,
                filename: "image-1.jpg",
                mimeType: "image/jpeg",
                state: .local,
                original: original
            )]
            return value
        }
        func blocks(_ draft: ComposerDraft) -> Bool {
            ComposerSendBlocker.blockers(isPreparingSend: false, isDraftReady: true, isAdding: false, draft: draft).isEmpty == false
        }
        let source = "image-source-1.heic"
        XCTAssertFalse(blocks(draft(nil)))
        XCTAssertTrue(blocks(draft(DraftOriginal(
            filename: source, mimeType: "image/heic", state: .uploading(progress: 0.4)
        ))))
        // A failed original costs the message its path, not its send.
        XCTAssertFalse(blocks(draft(DraftOriginal(
            filename: source, mimeType: "image/heic", state: .failed(message: "offline")
        ))))
        XCTAssertFalse(blocks(draft(DraftOriginal(
            filename: source, mimeType: "image/heic", state: .uploaded(path: "_tmp/a.heic")
        ))))

        var encoding = draft(nil)
        encoding.images[0].state = .uploading(progress: 0)
        XCTAssertTrue(blocks(encoding))
    }

    @MainActor
    func testUploadBatchIDIsMintedOnceReusedPersistedAndClearedOnSend() async throws {
        let suite = "ComposerUploadBatch.\(UUID().uuidString)"
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let (store, defaults) = try makeStore(repository, suite: suite)
        defer { defaults.removePersistentDomain(forName: suite) }
        let boxID = UUID()
        await store.activate(boxID: boxID)

        // An untouched draft claims no directory.
        XCTAssertNil(store.draft.uploadBatchID)

        let minted = await store.ensureUploadBatchID(boxID: boxID)
        let first = try XCTUnwrap(minted)
        XCTAssertEqual(first.count, ComposerUploadBatch.idLength)
        XCTAssertNil(first.rangeOfCharacter(from: CharacterSet(
            charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
        ).inverted))
        // The draft's other attachments file under the same batch.
        let second = await store.ensureUploadBatchID(boxID: boxID)
        XCTAssertEqual(second, first)
        XCTAssertEqual(store.draft.uploadBatchID, first)

        let relaunched = ComposerDraftStore(scope: .conversation, repository: repository, defaults: defaults)
        await relaunched.activate(boxID: boxID)
        XCTAssertEqual(relaunched.draft.uploadBatchID, first)

        await relaunched.clearForSending(boxID: boxID)
        XCTAssertNil(relaunched.draft.uploadBatchID)
        // The next message gets its own directory.
        let reminted = await relaunched.ensureUploadBatchID(boxID: boxID)
        let next = try XCTUnwrap(reminted)
        XCTAssertNotEqual(next, first)
    }

    @MainActor
    func testRelaunchResumesAnInterruptedOriginalAndFailsAVanishedOne() async throws {
        let repository = ComposerDraftRepository(rootURL: rootURL)
        let boxID = UUID()
        var draft = ComposerDraft.empty
        ComposerDraftReducer.reduce(&draft, .addImage(DraftImage(
            id: 1,
            filename: "image-1.jpg",
            mimeType: "image/jpeg",
            state: .local,
            original: DraftOriginal(
                filename: "image-source-1.heic",
                mimeType: "image/heic",
                state: .uploading(progress: 0.3)
            )
        )))
        try await repository.savePayload(Data("small".utf8), filename: "image-1.jpg", boxID: boxID)
        try await repository.savePayload(Data("original".utf8), filename: "image-source-1.heic", boxID: boxID)
        try await repository.save(draft, boxID: boxID, scope: .conversation)

        let suite = "ComposerImageOriginalRelaunch.\(UUID().uuidString)"
        let (store, defaults) = try makeStore(repository, suite: suite)
        defer { defaults.removePersistentDomain(forName: suite) }
        await store.activate(boxID: boxID)
        // The bytes are still on disk, so the upload is repeated rather than
        // abandoned; a request cannot be resumed but it can be started again.
        XCTAssertEqual(store.draft.images.first?.original?.state, .uploading(progress: 0.3))
        XCTAssertEqual(store.resumableImageOriginals().map(\.id), [1])

        try await repository.removePayload(filename: "image-source-1.heic", boxID: boxID)
        let (relaunched, secondDefaults) = try makeStore(repository, suite: suite + ".2")
        defer { secondDefaults.removePersistentDomain(forName: suite + ".2") }
        await relaunched.activate(boxID: boxID)
        XCTAssertEqual(relaunched.draft.images.map(\.id), [1])
        XCTAssertEqual(
            relaunched.draft.images.first?.original?.state,
            .failed(message: "The original file is missing. The agent gets the reduced copy only.")
        )
        XCTAssertTrue(relaunched.resumableImageOriginals().isEmpty)
        XCTAssertEqual(
            ComposerSendBlocker.blockers(isPreparingSend: false, isDraftReady: true, isAdding: false, draft: relaunched.draft),
            []
        )
    }
}

private func XCTAssertThrowsErrorAsync(
    _ expression: () async throws -> Void,
    file: StaticString = #filePath,
    line: UInt = #line
) async {
    do {
        try await expression()
        XCTFail("Expected expression to throw", file: file, line: line)
    } catch {
        // Expected.
    }
}
