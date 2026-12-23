import XCTest
@testable import BeeBox

/// Photos and files on the message being written: how a picked selection is
/// read into the draft, how its files upload, and when the draft may be sent.
/// The Photos picker and the network are stubbed; reading from iCloud and
/// memory under a real camera roll can only be confirmed on a phone.
@MainActor
final class ComposerAttachmentTests: XCTestCase {
    private var rootURL: URL!
    private var defaults: UserDefaults!
    private var suite: String!
    private let boxID = UUID()

    override func setUp() async throws {
        rootURL = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: rootURL, withIntermediateDirectories: true)
        suite = "ComposerAttachments.\(UUID().uuidString)"
        defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    }

    override func tearDown() async throws {
        defaults.removePersistentDomain(forName: suite)
        try? FileManager.default.removeItem(at: rootURL)
    }

    // MARK: - Routing

    /// Mirrors the photo cases of the web's `file-routing.test.ts`
    /// (mobile-contract §8).
    func testInlineLimitMatchesTheWebRule() {
        XCTAssertEqual(InlinePhotoLimit.count, 3)
        XCTAssertTrue(InlinePhotoLimit.fits(existingInline: 0, incoming: 3))
        XCTAssertFalse(InlinePhotoLimit.fits(existingInline: 0, incoming: 4))
        XCTAssertTrue(InlinePhotoLimit.fits(existingInline: 2, incoming: 1))
        XCTAssertFalse(InlinePhotoLimit.fits(existingInline: 2, incoming: 2))
    }

    /// The web's client limit: 50 MB less the multipart framing.
    func testFileLimitLeavesRoomForFraming() {
        XCTAssertEqual(ChatUploadLimits.maximumFileBytes, 50 * 1024 * 1024 - 16 * 1024)
    }

    func testPhotosAlreadyInlineStayInlineWhenTheNextSelectionDoesNotFit() async throws {
        let store = await makeStore()

        let first = await store.importPhotos(count: 2, read: photo)
        let second = await store.importPhotos(count: 2, read: photo)

        XCTAssertEqual(first.images.map(\.id), [1, 2])
        XCTAssertTrue(second.images.isEmpty)
        XCTAssertEqual(store.draft.images.map(\.id), [1, 2])
        XCTAssertEqual(store.draft.files.map(\.id), [1, 2])
    }

    /// Two quick selections must not both count an empty composer.
    func testASecondSelectionWaitsForTheFirstToBeCounted() async throws {
        let store = await makeStore()
        let gate = Gate<Void>()
        let first = Task {
            await store.importPhotos(count: 3) { index in
                if index == 0 {
                    try await gate.wait()
                }
                return try self.photo(index)
            }
        }
        try await waitUntil { gate.waiting == 1 }
        let second = Task { await store.importPhotos(count: 3, read: self.photo) }
        try await waitUntil { store.draft.photoImport?.picked == 6 }

        gate.resumeNext(with: .success(()))
        _ = await first.value
        _ = await second.value

        XCTAssertEqual(store.draft.images.count, 3)
        XCTAssertEqual(store.draft.files.count, 3)
        XCTAssertNil(store.draft.photoImport)
    }

    // MARK: - The whole path

    func testTwentyPhotosSendOnlyWhenEveryOneIsReadAndUploaded() async throws {
        let store = await makeStore()
        store.setText("Trip")
        store.setSelection(NSRangeValue(location: 4, length: 0))
        let firstRead = Gate<Void>()
        let box = StubBox()
        store.uploadWaitingFiles(boxID: boxID, using: box.upload)

        // The first photo is still coming from iCloud.
        let importing = Task {
            await store.importPhotos(count: 20) { index in
                if index == 0 {
                    try await firstRead.wait()
                }
                return try self.photo(index)
            }
        }
        try await waitUntil { firstRead.waiting == 1 }
        XCTAssertEqual(blockers(store), [.attachmentsLoading])

        firstRead.resumeNext(with: .success(()))
        let outcome = await importing.value
        XCTAssertNil(outcome.failureStatus)
        XCTAssertEqual(store.draft.files.count, 20)
        XCTAssertEqual(
            store.draft.text,
            "Trip " + (1...20).map { "[file#\($0)]" }.joined(separator: " ")
        )
        XCTAssertEqual(box.started, [], "nothing uploads until the selection is in the draft")
        XCTAssertEqual(blockers(store), [.filesUploading])

        store.uploadWaitingFiles(boxID: boxID, using: box.upload)
        for count in 1...20 {
            try await waitUntil { box.gate.waiting == min(2, 21 - count) }
            XCTAssertNotEqual(blockers(store), [])
            box.gate.resumeNext(with: count == 7 ? .failure(URLError(.networkConnectionLost)) : .success(()))
        }
        try await waitUntil { self.blockers(store) == [.attachmentFailed] }
        XCTAssertEqual(box.peak, 2)

        let failed = try XCTUnwrap(store.draft.files.first { file in
            if case .failed = file.state { return true }
            return false
        })
        await store.retryFile(filename: failed.filename, boxID: boxID)
        XCTAssertEqual(blockers(store), [.filesUploading])
        try await waitUntil { box.gate.waiting == 1 }
        box.gate.resumeNext(with: .success(()))
        try await waitUntil { self.blockers(store).isEmpty }

        let files = try store.emissionFiles(from: store.draft)
        XCTAssertEqual(files.map(\.id), Array(1...20))
        XCTAssertEqual(Set(files.map(\.path)).count, 20)
        XCTAssertEqual(box.started.count, 21)
    }

    // MARK: - Import

    func testAnImportCutShortSaysHowManyArrivedAfterRelaunch() async throws {
        let store = await makeStore()
        let gate = Gate<Void>()
        let importing = Task {
            await store.importPhotos(count: 20) { index in
                if index == 12 {
                    try await gate.wait()
                }
                return try self.photo(index)
            }
        }
        try await waitUntil { gate.waiting == 1 }

        let relaunched = await makeStore()
        XCTAssertEqual(relaunched.restoreNotice, "12 of 20 photos were added. Choose the rest again.")
        XCTAssertEqual(relaunched.draft.files.count, 12)
        XCTAssertNil(relaunched.draft.photoImport)
        let box = StubBox()
        relaunched.uploadWaitingFiles(boxID: boxID, using: box.upload)
        try await box.finishAll(12, in: relaunched)
        XCTAssertEqual(blockers(relaunched), [])

        gate.resumeNext(with: .failure(CancellationError()))
        _ = await importing.value
    }

    func testAnUnreadablePhotoIsNamedAndTheRestAreAdded() async throws {
        let store = await makeStore()
        let outcome = await store.importPhotos(count: 5) { index in
            if index == 2 {
                throw PickedPhotoFile.ReadError.unavailable
            }
            return try self.photo(index)
        }

        XCTAssertEqual(
            outcome.failureStatus,
            "Photo 3 of 5 was not added. The photo could not be read from the library."
        )
        XCTAssertEqual(store.draft.files.count, 4)
        XCTAssertNil(store.draft.photoImport)
    }

    func testErasingTheDraftEndsItsImport() async throws {
        let store = await makeStore()
        let gate = Gate<Void>()
        let importing = Task {
            await store.importPhotos(count: 6) { index in
                if index == 1 {
                    try await gate.wait()
                }
                return try self.photo(index)
            }
        }
        try await waitUntil { gate.waiting == 1 }
        _ = store.detachCurrentDraftForDiscard()
        store.setText("A new message")
        gate.resumeNext(with: .success(()))
        _ = await importing.value

        XCTAssertEqual(store.draft.text, "A new message")
        XCTAssertTrue(store.draft.files.isEmpty)
        XCTAssertEqual(blockers(store), [])
    }

    func testTokensStayTogetherWhileThePersonTypes() {
        var draft = ComposerDraft.empty
        ComposerDraftReducer.reduce(&draft, .addFile(file(1)))
        draft.text = "[file#1] these are fr"
        draft.selection = NSRangeValue(location: 21, length: 0)
        ComposerDraftReducer.reduce(&draft, .addFile(file(2), afterFileID: 1))

        XCTAssertEqual(draft.text, "[file#1] [file#2] these are fr")
        XCTAssertEqual(draft.selection, NSRangeValue(location: 30, length: 0))
    }

    // MARK: - Uploads

    /// Numbers start again after a send, so a late upload of the last message's
    /// `[file#1]` must not mark this message's `[file#1]` as done.
    func testALateUploadCannotFinishAnotherMessagesFile() async throws {
        let store = await makeStore()
        let box = StubBox()
        let first = try await addFile(to: store)
        store.uploadWaitingFiles(boxID: boxID, using: box.upload)
        try await waitUntil { box.gate.waiting == 1 }
        await store.discardCurrentDraft()

        let second = try await addFile(to: store)
        XCTAssertEqual(second.id, first.id)
        await store.setFileProgress(filename: first.filename, progress: 0.9, boxID: boxID)
        await store.markFileUploaded(
            filename: first.filename,
            upload: UploadedChatFile(path: "_tmp/late", originalName: "late", size: 1, mimetype: "image/heic"),
            boxID: boxID
        )

        XCTAssertEqual(store.draft.files.map(\.state), [.local])
        box.gate.resumeNext(with: .success(()))
    }

    func testAnUploadFinishedAfterABoxSwitchIsKeptForTheReturn() async throws {
        let store = await makeStore()
        let box = StubBox()
        _ = try await addFile(to: store)
        store.uploadWaitingFiles(boxID: boxID, using: box.upload)
        try await waitUntil { box.gate.waiting == 1 }
        await store.activate(boxID: UUID())
        box.gate.resumeNext(with: .success(()))
        let repository = makeRepository()
        try await waitUntil {
            guard let stored = try? await repository.load(boxID: self.boxID, scope: .conversation),
                  case .uploaded = stored.files.first?.state else { return false }
            return true
        }

        await store.activate(boxID: boxID)
        XCTAssertEqual(blockers(store), [])
        XCTAssertEqual(box.started.count, 1)
    }

    func testAFileUploadedOverSixDaysAgoUploadsAgainBeforeTheSend() async throws {
        let clock = Clock()
        let store = await makeStore(clock)
        let box = StubBox()
        _ = try await addFile(to: store)
        store.uploadWaitingFiles(boxID: boxID, using: box.upload)
        try await box.finishAll(1, in: store)

        clock.now += 6 * 24 * 60 * 60 - 60
        store.requeueExpiredFiles()
        XCTAssertEqual(blockers(store), [])

        clock.now += 120
        store.requeueExpiredFiles()
        XCTAssertEqual(blockers(store), [.filesUploading])
        try await box.finishAll(1, in: store)
        XCTAssertEqual(blockers(store), [])
        XCTAssertEqual(box.started.count, 2)
    }

    /// The shape the build before this one saved: no upload date, no import.
    func testADraftSavedByThePreviousBuildLoadsAndUploadsAgain() async throws {
        let repository = makeRepository()
        try await repository.savePayload(Data("a".utf8), filename: "file-a.pdf", boxID: boxID)
        let json = """
        {"version":1,"boxID":"\(boxID.uuidString)","draft":{"text":"[file#1]","selection":{"location":8,"length":0},
        "images":[],"files":[{"id":1,"filename":"file-a.pdf","originalName":"a.pdf","size":1,
        "mimetype":"application/pdf","state":{"uploaded":{"path":"_tmp/chat/x/a.pdf"}}}],"selections":[],
        "nextImageID":1,"nextFileID":2,"nextSelectionID":1,"processedCommandIDs":[]}}
        """
        try Data(json.utf8).write(to: await repository.manifestURL(boxID: boxID, scope: .conversation))

        let store = await makeStore()
        XCTAssertEqual(store.draft.text, "[file#1]")
        XCTAssertEqual(store.draft.files.map(\.state), [.local])
        XCTAssertNil(store.restoreNotice)
    }

    /// The inline half of the same rule: the erased photo and the new one are
    /// both `[image#1]`.
    func testALateOriginalCannotReachAnotherMessagesPhoto() async throws {
        let store = await makeStore()
        let box = StubBox()
        store.uploadWaitingFiles(boxID: boxID, using: box.upload)
        let first = try await addInlinePhoto(to: store)
        store.uploadWaitingFiles(boxID: boxID, using: box.upload)
        try await waitUntil { box.gate.waiting == 1 }
        await store.discardCurrentDraft()
        let second = try await addInlinePhoto(to: store)
        store.uploadWaitingFiles(boxID: boxID, using: box.upload)
        try await waitUntil { box.gate.waiting == 2 }
        XCTAssertEqual(first.id, second.id)

        box.gate.resumeNext(with: .success(()))
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(store.draft.images.first?.original?.state, second.original?.state)
        let bytes = await store.imageOriginalData(for: second, boxID: boxID)
        XCTAssertNotNil(bytes)

        box.gate.resumeNext(with: .success(()))
        try await waitUntil { self.blockers(store).isEmpty }
        let name = try XCTUnwrap(second.original?.filename)
        XCTAssertTrue(store.draft.images.first?.original?.uploadedPath?.hasSuffix(name) == true)
    }

    /// The same rule while the inline copy is still being made.
    func testALatePreviewCannotReachAnotherMessagesPhoto() async throws {
        let store = await makeStore()
        let begunFirst = await store.beginImageImport(data: Data("erased".utf8), mimeType: "image/heic")
        let first = try XCTUnwrap(begunFirst)
        await store.discardCurrentDraft()
        let begunSecond = await store.beginImageImport(data: Data("kept".utf8), mimeType: "image/heic")
        let second = try XCTUnwrap(begunSecond)
        XCTAssertEqual(first.id, second.id)

        let late = await store.completeImageImport(
            filename: first.filename, data: Data("erased".utf8), mimeType: "image/jpeg", fileExtension: "jpg", boxID: boxID
        )
        XCTAssertNil(late)
        await store.failImageImport(filename: first.filename, message: "Late failure", boxID: boxID)
        XCTAssertEqual(store.draft.images, [second])
    }

    func testALateCallFromAnotherBoxDoesNotStopThisQueue() async throws {
        let store = await makeStore()
        let otherBoxID = UUID()
        await store.activate(boxID: otherBoxID)
        for _ in 0..<3 {
            _ = try await addFile(to: store)
        }
        let box = StubBox()
        store.uploadWaitingFiles(boxID: otherBoxID, using: box.upload)
        store.uploadWaitingFiles(boxID: boxID, using: StubBox().upload)

        try await box.finishAll(3, in: store)
        XCTAssertEqual(blockers(store), [])
    }

    func testTwoUploadsFinishingTogetherAfterABoxSwitchAreBothKept() async throws {
        let store = await makeStore()
        let box = StubBox()
        _ = try await addFile(to: store)
        _ = try await addFile(to: store)
        store.uploadWaitingFiles(boxID: boxID, using: box.upload)
        try await waitUntil { box.gate.waiting == 2 }
        await store.activate(boxID: UUID())
        box.gate.resumeNext(with: .success(()))
        box.gate.resumeNext(with: .success(()))
        try await Task.sleep(for: .milliseconds(200))

        await store.activate(boxID: boxID)
        XCTAssertEqual(blockers(store), [])
        XCTAssertEqual(box.started.count, 2)
    }

    /// On a cold launch the draft is ready before the composer appears, so the
    /// composer's first call must find the interrupted original.
    func testAnInterruptedOriginalResumesWhenTheDraftWasAlreadyReady() async throws {
        let store = await makeStore()
        _ = try await addInlinePhoto(to: store)

        let relaunched = await makeStore()
        XCTAssertEqual(blockers(relaunched), [.attachmentsLoading])
        let box = StubBox()
        relaunched.uploadWaitingFiles(boxID: boxID, using: box.upload)
        relaunched.uploadWaitingFiles(boxID: boxID, using: box.upload)
        try await waitUntil { box.gate.waiting == 1 }
        box.gate.resumeNext(with: .success(()))
        try await waitUntil { self.blockers(relaunched).isEmpty }
        XCTAssertEqual(box.started.count, 1)
    }

    // MARK: - Adds other than the photo library

    func testSendIsBlockedFromTheMomentAPickerReturns() async throws {
        let store = await makeStore()
        store.setText("Caption")
        let gate = Gate<Void>()
        let source = try photo(0)
        let adding = store.add { addID in
            try? await gate.wait()
            _ = await store.addFile(
                from: source.url, originalName: "a.heic", mimeType: "image/heic", size: 7, addID: addID
            )
        }

        // Nothing has run yet: this is the tap as the picker closes.
        XCTAssertEqual(store.blockers(for: .send, isPreparingSend: false), [.attachmentsLoading])
        XCTAssertEqual(store.blockers(for: .erase, isPreparingSend: false), [])

        try await waitUntil { gate.waiting == 1 }
        gate.resumeNext(with: .success(()))
        await adding.value
        XCTAssertEqual(store.blockers(for: .send, isPreparingSend: false), [.filesUploading])
    }

    func testAnAddThatOutlivesItsDraftIsDropped() async throws {
        let store = await makeStore()
        let gate = Gate<Void>()
        let source = try photo(0)
        let adding = store.add { addID in
            try? await gate.wait()
            _ = await store.addFile(
                from: source.url, originalName: "a.heic", mimeType: "image/heic", size: 7, addID: addID
            )
        }
        try await waitUntil { gate.waiting == 1 }
        await store.discardCurrentDraft()
        XCTAssertEqual(blockers(store), [])
        gate.resumeNext(with: .success(()))
        await adding.value
        XCTAssertTrue(store.draft.files.isEmpty)
    }

    // MARK: - Canceling a stalled read

    func testCancelingAStalledReadKeepsWhatArrivedAndFreesTheNextPick() async throws {
        let store = await makeStore()
        let stalled = Gate<Void>()
        var ended = 0
        Task {
            _ = await store.importPhotos(count: 6) { index in
                if index == 2 {
                    try await stalled.wait()
                }
                return try self.photo(index)
            }
            ended += 1
        }
        try await waitUntil { stalled.waiting == 1 }
        Task {
            _ = await store.importPhotos(count: 2, read: self.photo)
            ended += 1
        }
        try await waitUntil { store.draft.photoImport?.picked == 8 }

        let status = await store.cancelPhotoImport()
        XCTAssertEqual(status, "2 of 8 photos were added.")
        try await waitUntil { ended == 2 }
        XCTAssertEqual(store.draft.files.count, 2)
        XCTAssertEqual(blockers(store), [.filesUploading])

        // The library never answered, and the next pick does not care.
        let next = await store.importPhotos(count: 4, read: photo)
        XCTAssertNil(next.failureStatus)
        XCTAssertEqual(store.draft.files.count, 6)

        // An answer after all of that adds nothing.
        stalled.resumeNext(with: .success(()))
        try await Task.sleep(for: .milliseconds(50))
        XCTAssertEqual(store.draft.files.count, 6)
    }

    /// The photos read before the stall still have to be processed, so the
    /// import must hand them back when it is canceled.
    func testCancelingAStalledInlineReadReturnsThePhotosAlreadyAdded() async throws {
        let store = await makeStore()
        let stalled = Gate<Void>()
        var outcome: ComposerDraftStore.PhotoImportOutcome?
        Task {
            outcome = await store.importPhotos(count: 3) { index in
                if index == 1 {
                    try await stalled.wait()
                }
                return try self.photo(index)
            }
        }
        try await waitUntil { stalled.waiting == 1 }
        _ = await store.cancelPhotoImport()
        try await waitUntil { outcome != nil }
        XCTAssertEqual(outcome?.images.map(\.id), [1])
        XCTAssertNil(outcome?.failureStatus)
        stalled.resumeNext(with: .failure(CancellationError()))
    }

    // MARK: - Helpers

    private func addInlinePhoto(to store: ComposerDraftStore) async throws -> DraftImage {
        let begun = await store.beginImageImport(data: Data("original".utf8), mimeType: "image/heic")
        let image = try XCTUnwrap(begun)
        let completed = await store.completeImageImport(
            filename: image.filename, data: Data("small".utf8), mimeType: "image/jpeg", fileExtension: "jpg", boxID: boxID
        )
        return try XCTUnwrap(completed)
    }

    private func blockers(_ store: ComposerDraftStore) -> [ComposerSendBlocker] {
        store.sendBlockers(isPreparingSend: false)
    }

    private func makeRepository() -> ComposerDraftRepository {
        ComposerDraftRepository(rootURL: rootURL.appendingPathComponent("drafts"))
    }

    private func makeStore(_ clock: Clock? = nil) async -> ComposerDraftStore {
        let clock = clock ?? Clock()
        let store = ComposerDraftStore(
            scope: .conversation,
            repository: makeRepository(),
            defaults: defaults,
            now: { clock.now }
        )
        await store.activate(boxID: boxID)
        return store
    }

    private func photo(_ index: Int) throws -> PickedPhotoFile {
        let url = rootURL.appendingPathComponent("picked-\(UUID().uuidString).heic")
        try Data("photo \(index)".utf8).write(to: url)
        return PickedPhotoFile(url: url, mimeType: "image/heic")
    }

    private func addFile(to store: ComposerDraftStore) async throws -> DraftFile {
        let source = try photo(0)
        let added = await store.addFile(from: source.url, originalName: "a.heic", mimeType: "image/heic", size: 7)
        return try XCTUnwrap(added)
    }

    private func file(_ id: Int) -> DraftFile {
        DraftFile(
            id: id, filename: "file-\(id)", originalName: "\(id)", size: 1, mimetype: "image/heic", state: .local
        )
    }
}

@MainActor
private final class Clock {
    var now = Date(timeIntervalSince1970: 1_800_000_000)
}

/// Holds each caller until the test releases it.
@MainActor
private final class Gate<Value: Sendable> {
    private var continuations: [CheckedContinuation<Value, Error>] = []
    var waiting: Int { continuations.count }

    func wait() async throws -> Value {
        try await withCheckedThrowingContinuation { continuations.append($0) }
    }

    func resumeNext(with result: Result<Value, Error>) {
        continuations.removeFirst().resume(with: result)
    }
}

/// Stands in for the box's upload route; every upload waits on `gate`.
@MainActor
private final class StubBox {
    let gate = Gate<Void>()
    private(set) var started: [String] = []
    private(set) var peak = 0
    private var active = 0

    func upload(
        _ name: String,
        _ mimeType: String,
        _ data: Data,
        _ batch: String?,
        _ onProgress: @escaping @Sendable (Double) -> Void
    ) async throws -> UploadedChatFile {
        started.append(name)
        active += 1
        peak = max(peak, active)
        defer { active -= 1 }
        try await gate.wait()
        return UploadedChatFile(
            path: "_tmp/chat/\(batch ?? "none")/\(started.count)-\(name)",
            originalName: name,
            size: data.count,
            mimetype: mimeType
        )
    }

    func finishAll(_ count: Int, in store: ComposerDraftStore) async throws {
        for _ in 0..<count {
            try await waitUntil { self.gate.waiting > 0 }
            gate.resumeNext(with: .success(()))
        }
        try await waitUntil {
            store.draft.files.allSatisfy { file in
                if case .uploaded = file.state { return true }
                return false
            }
        }
    }
}

private struct WaitTimedOut: Error {}

@MainActor
private func waitUntil(_ condition: () async -> Bool) async throws {
    for _ in 0..<1_000 {
        if await condition() {
            return
        }
        try await Task.sleep(for: .milliseconds(5))
    }
    throw WaitTimedOut()
}
