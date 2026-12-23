import Combine
import Foundation

@MainActor
final class ComposerDraftStore: ObservableObject {
    enum DraftError: Error {
        case incompleteFile
        case incompleteImage
    }

    struct DiscardedDraft {
        fileprivate var snapshot: ComposerDraft
        fileprivate var boxID: UUID
    }

    typealias FileUploader = (
        _ name: String,
        _ mimeType: String,
        _ data: Data,
        _ batch: String?,
        _ onProgress: @escaping @Sendable (Double) -> Void
    ) async throws -> UploadedChatFile

    /// What reading one picked selection produced.
    struct PhotoImportOutcome {
        /// Photos that ride inline and still need processing.
        var images: [DraftImage] = []
        /// Photos that were not added, by their 1-based place in the selection.
        var failures: [(position: Int, reason: String)] = []
        var picked = 0

        var failureStatus: String? {
            guard let first = failures.first else {
                return nil
            }
            let positions = failures.map { String($0.position) }.joined(separator: ", ")
            return failures.count == 1
                ? "Photo \(positions) of \(picked) was not added. \(first.reason)"
                : "Photos \(positions) of \(picked) were not added. \(first.reason)"
        }
    }

    /// Each upload holds its whole file in memory, so this bounds memory.
    static let maximumConcurrentUploads = 2

    @Published private(set) var draft = ComposerDraft.empty
    @Published private(set) var isReady = false
    @Published private(set) var restoreNotice: String?

    let scope: ComposerDraftScope
    private let repository: ComposerDraftRepository
    private let defaults: UserDefaults
    private let now: () -> Date
    private var activeBoxID: UUID?
    private var activatingBoxID: UUID?
    private var activationGeneration = UUID()
    private var activationWaiters: [UUID: [CheckedContinuation<Void, Never>]] = [:]
    private var saveTask: Task<Void, Never>?
    private var voiceSelectionContext: VoiceSelectionContext?
    /// Attachments picked but not yet in the draft. Not saved: the pick is gone
    /// after a relaunch. Clearing it ends the adds, so an attachment cannot
    /// arrive in a draft it was not picked for.
    @Published private var addsInProgress: Set<UUID> = []
    /// The library read under way, which `endPhotoRead` can settle early.
    private var photoRead: (id: UUID, task: Task<Void, Never>, continuation: CheckedContinuation<PickedPhotoFile, Error>)?
    private var photoImportTask: Task<PhotoImportOutcome, Never>?
    private var fileUploader: (boxID: UUID, upload: FileUploader)?
    /// Stored names of the files and inline originals being uploaded now.
    private var uploadsInFlight: Set<String> = []

    init(
        scope: ComposerDraftScope,
        repository: ComposerDraftRepository = ComposerDraftRepository(),
        defaults: UserDefaults = .standard,
        now: @escaping () -> Date = { Date() }
    ) {
        self.scope = scope
        self.repository = repository
        self.defaults = defaults
        self.now = now
    }

    func activate(boxID: UUID) async {
        if boxID == activeBoxID {
            await waitForActivation(boxID: boxID)
            return
        }
        let generation = UUID()
        activationGeneration = generation
        saveTask?.cancel()
        let previousBoxID = activeBoxID
        let previousDraft = draft
        let previousWasReady = isReady
        isReady = false
        if let previousBoxID, previousWasReady {
            try? await repository.save(previousDraft, boxID: previousBoxID, scope: scope)
        }
        guard activationGeneration == generation else {
            return
        }
        if let activatingBoxID {
            activationWaiters.removeValue(forKey: activatingBoxID)?.forEach { $0.resume() }
        }
        activeBoxID = boxID
        activatingBoxID = boxID
        isReady = false
        draft = .empty
        addsInProgress = []
        endPhotoRead()
        defer {
            if activationGeneration == generation, activatingBoxID == boxID {
                activatingBoxID = nil
                activationWaiters.removeValue(forKey: boxID)?.forEach { $0.resume() }
            }
        }
        restoreNotice = nil
        do {
            if var restored = try await repository.load(boxID: boxID, scope: scope) {
                let missingImageIDs = await repository.missingImageIDs(restored.images, boxID: boxID)
                let missingOriginalIDs = await repository.missingOriginalIDs(restored.images, boxID: boxID)
                let missingFileIDs = await repository.missingFileIDs(restored.files, boxID: boxID)
                guard activationIsCurrent(boxID: boxID, generation: generation) else {
                    return
                }
                for id in missingImageIDs {
                    ComposerDraftReducer.reduce(&restored, .removeImage(id))
                }
                for id in missingFileIDs {
                    ComposerDraftReducer.reduce(&restored, .removeFile(id))
                }
                var interruptedImage = false
                for var image in restored.images {
                    if missingOriginalIDs.contains(image.id) {
                        // The original is gone, so the upload can never land.
                        // The image itself still sends; it just gets no path.
                        image.original?.state = .failed(
                            message: "The original file is missing. The agent gets the reduced copy only."
                        )
                        ComposerDraftReducer.reduce(&restored, .updateImage(image))
                    }
                    guard case .uploading = image.state else {
                        continue
                    }
                    interruptedImage = true
                    image.state = .failed(message: "Image processing was interrupted. Retry to continue.")
                    ComposerDraftReducer.reduce(&restored, .updateImage(image))
                }
                // A file whose upload was cut short goes back in the queue; the
                // composer starts the queue when the draft is ready.
                for var file in restored.files {
                    guard case .uploading = file.state, uploadsInFlight.contains(file.filename) == false else {
                        continue
                    }
                    file.state = .local
                    ComposerDraftReducer.reduce(&restored, .updateFile(file))
                }
                let interruptedImport = restored.photoImport
                restored.photoImport = nil
                draft = restored
                isReady = true
                requeueExpiredFiles()
                var notices: [String] = []
                if missingImageIDs.isEmpty == false || missingFileIDs.isEmpty == false
                    || missingOriginalIDs.isEmpty == false {
                    notices.append("Some draft attachments were missing and were removed.")
                } else if interruptedImage {
                    notices.append("An interrupted attachment is ready to retry.")
                }
                if let interruptedImport {
                    notices.append(
                        "\(interruptedImport.added) of \(interruptedImport.picked) photos were added."
                            + " Choose the rest again."
                    )
                    BoxLog.warn(
                        "photo import interrupted picked=\(interruptedImport.picked) added=\(interruptedImport.added)",
                        category: .composer,
                        targetBoxID: boxID
                    )
                }
                if notices.isEmpty == false {
                    restoreNotice = notices.joined(separator: " ")
                    await flush()
                }
                return
            }
        } catch {
            guard activationIsCurrent(boxID: boxID, generation: generation) else {
                return
            }
            restoreNotice = "Draft could not be restored."
        }
        guard activationIsCurrent(boxID: boxID, generation: generation) else {
            return
        }
        // The pre-repository text draft was the chat composer's; a new
        // thought must never adopt it.
        let key = legacyDraftKey(boxID: boxID)
        if scope == .conversation, let legacyText = defaults.string(forKey: key) {
            draft = .empty
            ComposerDraftReducer.reduce(&draft, .setText(legacyText))
            defaults.removeObject(forKey: key)
            isReady = true
            await flush()
        } else {
            draft = .empty
            isReady = true
        }
    }

    func setText(_ text: String) {
        ComposerDraftReducer.reduce(&draft, .setText(text))
        scheduleSave()
    }

    func setDictationTranscript(_ text: String) {
        ComposerDraftReducer.reduce(&draft, .setDictationTranscript(text))
        scheduleSave()
    }

    func setSelection(_ selection: NSRangeValue) {
        ComposerDraftReducer.reduce(&draft, .setSelection(selection))
        scheduleSave()
    }

    func setVoiceSelectionContext(transcript: String, active: Bool) {
        let words = transcript.split(whereSeparator: { $0.isWhitespace })
        guard active, words.isEmpty == false else {
            voiceSelectionContext = nil
            return
        }
        voiceSelectionContext = VoiceSelectionContext(
            anchor: words.suffix(8).joined(separator: " "),
            spokenWords: words.count
        )
    }

    func applySelectionCommand(
        _ command: NativeComposerCommand,
        boxID: UUID
    ) async -> NativeComposerCommandAcknowledgement {
        if activeBoxID == nil, activatingBoxID == nil {
            await activate(boxID: boxID)
        }
        await waitForActivation(boxID: boxID)
        guard activeBoxID == boxID, isReady else {
            return .rejected(id: command.id, reason: "The selected box changed before the selection was saved.")
        }
        let source: NativeComposerCommand.Selection
        switch command.payload {
        case .addSelection(let selection), .addFigureSelection(let selection):
            source = selection
        case .scanControls, .pointAtControl:
            // Unreachable through `RootView`, which routes by payload; explicit
            // so a future kind cannot silently land in the selection path.
            return .rejected(id: command.id, reason: "That command does not carry a selection.")
        }
        guard
            // No ref is legitimate (chat-transcript text); a present one must name something.
            source.ref.map({ $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false }) ?? true,
            source.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false,
            source.position.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false
        else {
            return .rejected(id: command.id, reason: "The selection is missing its source, text, or position.")
        }
        if draft.processedCommandIDs.contains(command.id) {
            return .accepted(id: command.id)
        }
        let previous = draft
        let selection = DraftSelection(
            id: draft.nextSelectionID,
            ref: source.ref,
            text: source.text,
            position: source.position,
            anchor: voiceSelectionContext?.anchor,
            spokenWords: voiceSelectionContext?.spokenWords,
            figure: source.figure
        )
        ComposerDraftReducer.reduce(
            &draft,
            .applySelectionCommand(commandID: command.id, selection: selection)
        )
        saveTask?.cancel()
        do {
            try await repository.save(draft, boxID: boxID, scope: scope)
            return .accepted(id: command.id)
        } catch {
            draft = previous
            return .rejected(id: command.id, reason: "The selection could not be saved.")
        }
    }

    func removeSelection(id: Int) async {
        ComposerDraftReducer.reduce(&draft, .removeSelection(id))
        await flush()
    }

    func emissionSelections(from snapshot: ComposerDraft) -> [NativeEmissionSelection] {
        snapshot.selections.map { selection in
            NativeEmissionSelection(
                id: selection.id,
                ref: selection.ref,
                text: selection.text,
                position: selection.position,
                anchor: selection.anchor,
                spokenWords: selection.spokenWords,
                figure: selection.figure
            )
        }
    }

    func addImage(data: Data, mimeType: String, fileExtension: String) async {
        guard let activeBoxID else {
            return
        }
        let safeExtension = fileExtension.lowercased().filter { $0.isLetter || $0.isNumber }
        let filename = "image-\(UUID().uuidString.lowercased()).\(safeExtension.isEmpty ? "jpg" : safeExtension)"
        do {
            try await repository.savePayload(data, filename: filename, boxID: activeBoxID)
            guard self.activeBoxID == activeBoxID else {
                try? await repository.removePayload(filename: filename, boxID: activeBoxID)
                return
            }
            let image = DraftImage(
                id: draft.nextImageID,
                filename: filename,
                mimeType: mimeType,
                state: .local
            )
            ComposerDraftReducer.reduce(&draft, .addImage(image))
            await flush()
        } catch {
            restoreNotice = "Image could not be saved."
        }
    }

    func beginImageImport(data: Data, mimeType: String, importID: UUID? = nil, addID: UUID? = nil) async -> DraftImage? {
        guard let activeBoxID else {
            return nil
        }
        let fileExtension: String
        switch mimeType.lowercased() {
        case "image/png":
            fileExtension = "png"
        case "image/jpeg":
            fileExtension = "jpg"
        case "image/heic", "image/heif":
            fileExtension = "heic"
        default:
            fileExtension = "image"
        }
        let filename = "image-source-\(UUID().uuidString.lowercased()).\(fileExtension)"
        do {
            try await repository.savePayload(data, filename: filename, boxID: activeBoxID)
            guard self.activeBoxID == activeBoxID, isCurrentImport(importID), isCurrentAdd(addID) else {
                try? await repository.removePayload(filename: filename, boxID: activeBoxID)
                return nil
            }
            let image = DraftImage(
                id: draft.nextImageID,
                filename: filename,
                mimeType: mimeType,
                state: .uploading(progress: 0)
            )
            ComposerDraftReducer.reduce(&draft, .addImage(image))
            if importID != nil {
                ComposerDraftReducer.reduce(&draft, .finishPhoto(added: true))
            }
            await flush()
            return image
        } catch {
            restoreNotice = "Image could not be saved."
            return nil
        }
    }

    /// Repoint the image, found by its stored name because numbers start again
    /// in the next message, at its downscaled copy and hand the ORIGINAL payload to
    /// the upload path.
    ///
    /// The source payload is deliberately kept: it is the only copy of the
    /// original bytes on the device, and `markImageOriginalUploaded` removes it
    /// once the box has them. Returns the UPDATED image, because the caller's
    /// value predates `original` and starting the upload from it would upload
    /// nothing.
    func completeImageImport(
        filename sourceFilename: String,
        data: Data,
        mimeType: String,
        fileExtension: String,
        boxID: UUID
    ) async -> DraftImage? {
        guard activeBoxID == boxID,
              var image = draft.images.first(where: { $0.filename == sourceFilename }) else {
            return nil
        }
        let sourceMimeType = image.mimeType
        let filename = "image-\(UUID().uuidString.lowercased()).\(fileExtension)"
        do {
            try await repository.savePayload(data, filename: filename, boxID: boxID)
            guard activeBoxID == boxID,
                  draft.images.contains(where: { $0.filename == sourceFilename }) else {
                try? await repository.removePayload(filename: filename, boxID: boxID)
                return nil
            }
            image.filename = filename
            image.mimeType = mimeType
            image.state = .local
            image.original = DraftOriginal(
                filename: sourceFilename,
                mimeType: sourceMimeType,
                state: .uploading(progress: 0)
            )
            ComposerDraftReducer.reduce(&draft, .updateImage(image))
            await flush()
            return image
        } catch {
            await failImageImport(filename: sourceFilename, message: "The processed image could not be saved.", boxID: boxID)
            return nil
        }
    }

    func failImageImport(filename: String, message: String, boxID: UUID) async {
        await setImageState(filename: filename, state: .failed(message: message), boxID: boxID)
    }

    func setImageState(filename: String, state: DraftTransferState, boxID: UUID) async {
        guard activeBoxID == boxID,
              var image = draft.images.first(where: { $0.filename == filename }) else {
            return
        }
        image.state = state
        ComposerDraftReducer.reduce(&draft, .updateImage(image))
        await flush()
    }

    /// The batch every upload from this draft is filed under, minting it on
    /// first use so an untouched draft never claims a directory.
    ///
    /// Works off the active box or, after a switch, that box's stored draft —
    /// an upload started before the switch must file under the draft it came
    /// from, not the one now on screen.
    func ensureUploadBatchID(boxID: UUID) async -> String? {
        if activeBoxID == boxID {
            if let existing = draft.uploadBatchID {
                return existing
            }
            let batchID = ComposerUploadBatch.newID()
            ComposerDraftReducer.reduce(&draft, .setUploadBatchID(batchID))
            await flush()
            return draft.uploadBatchID
        }
        let batchID = ComposerUploadBatch.newID()
        let updated = await updateDraft(boxID: boxID, persist: .flush) { draft in
            ComposerDraftReducer.reduce(&draft, .setUploadBatchID(batchID))
        }
        return updated?.uploadBatchID
    }

    /// Bytes of the image's ORIGINAL, for the upload. Nil once the upload has
    /// landed and the payload has been removed.
    func imageOriginalData(for image: DraftImage, boxID: UUID) async -> Data? {
        guard let original = image.original, original.hasPayload else {
            return nil
        }
        return try? await repository.loadPayload(filename: original.filename, boxID: boxID)
    }

    /// Images whose original upload was interrupted and whose bytes are still on
    /// disk, so the upload can simply be started again. A relaunch cannot resume
    /// an HTTP request, but it can repeat one.
    func resumableImageOriginals() -> [DraftImage] {
        draft.images.filter { image in
            guard let original = image.original, original.hasPayload else {
                return false
            }
            guard case .uploading = original.state else {
                return false
            }
            return true
        }
    }

    func setImageOriginalState(filename: String, state: DraftTransferState, boxID: UUID) async {
        await updateImageOriginal(filename: filename, boxID: boxID, persist: .flush) { original in
            original.state = state
        }
    }

    func setImageOriginalProgress(filename: String, progress: Double, boxID: UUID) async {
        await updateImageOriginal(filename: filename, boxID: boxID, persist: .schedule) { original in
            guard case .uploading = original.state else {
                return
            }
            original.state = .uploading(progress: min(1, max(0, progress)))
        }
    }

    /// The original landed on the box. Keep the path and drop the local copy:
    /// the bytes now exist somewhere a retry can no longer need them.
    func markImageOriginalUploaded(filename: String, path: String, boxID: UUID) async {
        await updateImageOriginal(filename: filename, boxID: boxID, persist: .flush) { original in
            original.state = .uploaded(path: path)
        }
        try? await repository.removePayload(filename: filename, boxID: boxID)
    }

    private func updateImageOriginal(
        filename: String,
        boxID: UUID,
        persist: AttachmentPersistence,
        _ mutate: @escaping @Sendable (inout DraftOriginal) -> Void
    ) async {
        await updateDraft(boxID: boxID, persist: persist) { draft in
            guard var image = draft.images.first(where: { $0.original?.filename == filename }),
                  var original = image.original else {
                return
            }
            mutate(&original)
            image.original = original
            ComposerDraftReducer.reduce(&draft, .updateImage(image))
        }
    }

    private enum AttachmentPersistence {
        case flush
        case schedule
    }

    /// Change the draft an upload belongs to: the active one or, after a box
    /// switch, that box's stored one.
    ///
    /// Uploads match their attachment on its stored name, never its number:
    /// numbers start again after a send, so a late upload could otherwise mark
    /// the next message's attachment as done. `mutate` can run twice, because
    /// the box may come back while its stored draft is being changed.
    @discardableResult
    private func updateDraft(
        boxID: UUID,
        persist: AttachmentPersistence,
        _ mutate: @escaping @Sendable (inout ComposerDraft) -> Void
    ) async -> ComposerDraft? {
        await waitForActivation(boxID: boxID)
        if activeBoxID != boxID || isReady == false {
            let stored = try? await repository.update(boxID: boxID, scope: scope, mutate)
            await waitForActivation(boxID: boxID)
            guard activeBoxID == boxID, isReady else {
                return stored
            }
        }
        mutate(&draft)
        switch persist {
        case .flush:
            await flush()
        case .schedule:
            scheduleSave()
        }
        return draft
    }

    func removeImage(id: Int) async {
        guard let activeBoxID, let image = draft.images.first(where: { $0.id == id }) else {
            return
        }
        ComposerDraftReducer.reduce(&draft, .removeImage(id))
        await flush()
        do {
            for filename in image.payloadFilenames {
                try await repository.removePayload(filename: filename, boxID: activeBoxID)
            }
        } catch {
            restoreNotice = "Removed image data could not be cleaned up."
        }
    }

    /// Run one add from the moment its picker returns. Send is blocked until
    /// `work` ends; pass the ID on so an erased draft refuses the attachment.
    @discardableResult
    func add(_ work: @escaping (_ addID: UUID) async -> Void) -> Task<Void, Never> {
        let addID = UUID()
        addsInProgress.insert(addID)
        return Task {
            await work(addID)
            addsInProgress.remove(addID)
        }
    }

    var isAdding: Bool {
        addsInProgress.isEmpty == false
    }

    /// Everything that keeps the draft from being sent.
    func sendBlockers(isPreparingSend: Bool) -> [ComposerSendBlocker] {
        ComposerSendBlocker.blockers(
            isPreparingSend: isPreparingSend,
            isDraftReady: isReady,
            isAdding: isAdding,
            draft: draft
        )
    }

    /// What stops a command, tapped or spoken. Asked before the draft or the
    /// dictation is consumed; the Send button is `.send`.
    func blockers(for action: SpeechKeywordAction, isPreparingSend: Bool) -> [ComposerSendBlocker] {
        if action.commitsKeywordSubstitution {
            requeueExpiredFiles()
        }
        return ComposerSendBlocker.blocking(action, blockers: sendBlockers(isPreparingSend: isPreparingSend))
    }

    func addFile(
        from sourceURL: URL,
        originalName: String,
        mimeType: String,
        size: Int,
        importID: UUID? = nil,
        addID: UUID? = nil,
        afterFileID: Int? = nil
    ) async -> DraftFile? {
        guard let activeBoxID else {
            return nil
        }
        let sourceExtension = sourceURL.pathExtension.lowercased().filter { $0.isLetter || $0.isNumber }
        let suffix = sourceExtension.isEmpty ? "" : ".\(sourceExtension)"
        let filename = "file-\(UUID().uuidString.lowercased())\(suffix)"
        do {
            try await repository.importPayload(from: sourceURL, filename: filename, boxID: activeBoxID)
            guard self.activeBoxID == activeBoxID, isCurrentImport(importID), isCurrentAdd(addID) else {
                try? await repository.removePayload(filename: filename, boxID: activeBoxID)
                return nil
            }
            let file = DraftFile(
                id: draft.nextFileID,
                filename: filename,
                originalName: originalName,
                size: size,
                mimetype: mimeType,
                state: .local
            )
            ComposerDraftReducer.reduce(&draft, .addFile(file, afterFileID: afterFileID))
            if importID != nil {
                ComposerDraftReducer.reduce(&draft, .finishPhoto(added: true))
            }
            await flush()
            return file
        } catch {
            restoreNotice = "File could not be saved."
            return nil
        }
    }

    func fileData(for file: DraftFile, boxID: UUID) async -> Data? {
        try? await repository.loadPayload(filename: file.filename, boxID: boxID)
    }

    /// Read a picked selection into the draft, one photo at a time, before any
    /// of it uploads.
    ///
    /// A selection that fits rides inline; otherwise every photo in it becomes
    /// a file on the same message. A second selection waits for the first, so
    /// its share of the inline limit is counted against what really arrived.
    func importPhotos(
        count: Int,
        read: @escaping (_ index: Int) async throws -> PickedPhotoFile
    ) async -> PhotoImportOutcome {
        guard activeBoxID != nil, isReady, count > 0 else {
            return PhotoImportOutcome()
        }
        let earlierImport = draft.photoImport == nil ? nil : photoImportTask
        let importID = draft.photoImport?.id ?? UUID()
        ComposerDraftReducer.reduce(&draft, .beginPhotoImport(id: importID, count: count))
        let task = Task {
            await flush()
            _ = await earlierImport?.value
            return await readPhotos(count: count, importID: importID, read: read)
        }
        photoImportTask = task
        return await task.value
    }

    private func readPhotos(
        count: Int,
        importID: UUID,
        read: @escaping (_ index: Int) async throws -> PickedPhotoFile
    ) async -> PhotoImportOutcome {
        let ridesInline = InlinePhotoLimit.fits(existingInline: draft.images.count, incoming: count)
        let boxID = activeBoxID
        var outcome = PhotoImportOutcome(picked: count)
        var previousFileID: Int?
        for index in 0..<count {
            guard isCurrentImport(importID) else {
                break
            }
            var reason = "The photo could not be saved."
            do {
                let photo = try await readPhoto(index, using: read)
                defer { try? FileManager.default.removeItem(at: photo.url) }
                guard isCurrentImport(importID) else {
                    break
                }
                if ridesInline {
                    let data = try Data(contentsOf: photo.url)
                    if let image = await beginImageImport(data: data, mimeType: photo.mimeType, importID: importID) {
                        outcome.images.append(image)
                        continue
                    }
                } else {
                    let size = try photo.url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
                    guard size <= ChatUploadLimits.maximumFileBytes else {
                        throw ChatAPI.ChatAPIError.fileTooLarge
                    }
                    let number = String(format: "%03d", draft.nextFileID)
                    if let file = await addFile(
                        from: photo.url,
                        originalName: "photo-\(number).\(photo.url.pathExtension)",
                        mimeType: photo.mimeType,
                        size: size,
                        importID: importID,
                        afterFileID: previousFileID
                    ) {
                        previousFileID = file.id
                        continue
                    }
                }
            } catch {
                reason = error.localizedDescription
            }
            guard isCurrentImport(importID) else {
                break
            }
            outcome.failures.append((index + 1, reason))
            ComposerDraftReducer.reduce(&draft, .finishPhoto(added: false))
            await flush()
        }
        if let boxID {
            BoxLog.info(
                "photo import ended picked=\(count) failed=\(outcome.failures.count) inline=\(ridesInline)",
                category: .composer,
                targetBoxID: boxID
            )
        }
        return outcome
    }

    /// Nil is an attachment that belongs to no photo selection.
    private func isCurrentImport(_ importID: UUID?) -> Bool {
        importID == nil || draft.photoImport?.id == importID
    }

    private func isCurrentAdd(_ addID: UUID?) -> Bool {
        addID.map(addsInProgress.contains) ?? true
    }

    /// Stop reading picked photos, including a selection waiting its turn, and
    /// keep the ones already added. Returns what to tell the person.
    func cancelPhotoImport() async -> String? {
        guard let photoImport = draft.photoImport else {
            return nil
        }
        ComposerDraftReducer.reduce(&draft, .endPhotoImport)
        endPhotoRead()
        if let activeBoxID {
            BoxLog.info(
                "photo import canceled picked=\(photoImport.picked) added=\(photoImport.added)",
                category: .composer,
                targetBoxID: activeBoxID
            )
        }
        await flush()
        startWaitingUploads()
        return "\(photoImport.added) of \(photoImport.picked) photos were added."
    }

    /// The photo library can take forever to answer for a photo in iCloud, so
    /// the wait for it can be ended without it.
    private func readPhoto(
        _ index: Int,
        using read: @escaping (_ index: Int) async throws -> PickedPhotoFile
    ) async throws -> PickedPhotoFile {
        let id = UUID()
        return try await withCheckedThrowingContinuation { continuation in
            let task = Task {
                do {
                    let photo = try await read(index)
                    if settlePhotoRead(id, with: .success(photo)) == false {
                        try? FileManager.default.removeItem(at: photo.url)
                    }
                } catch {
                    settlePhotoRead(id, with: .failure(error))
                }
            }
            photoRead = (id, task, continuation)
        }
    }

    @discardableResult
    private func settlePhotoRead(_ id: UUID, with result: Result<PickedPhotoFile, Error>) -> Bool {
        guard let photoRead, photoRead.id == id else {
            return false
        }
        self.photoRead = nil
        photoRead.continuation.resume(with: result)
        return true
    }

    /// Call after the draft has let go of the import, so its loop stops.
    private func endPhotoRead() {
        guard let photoRead else {
            return
        }
        photoRead.task.cancel()
        settlePhotoRead(photoRead.id, with: .failure(CancellationError()))
    }

    /// Upload everything waiting in the active draft. The draft is the queue: a
    /// `.local` file is waiting, so picks, retries, and expired uploads all
    /// join by taking that state. An inline photo's original is waiting while
    /// it is `.uploading` with no upload running, which is also how a relaunch
    /// finds an interrupted one.
    ///
    /// A late call from another box's composer must not replace the uploader of
    /// the box on screen, whose queue would stop.
    func uploadWaitingFiles(boxID: UUID, using upload: @escaping FileUploader) {
        guard boxID == activeBoxID else {
            return
        }
        fileUploader = (boxID, upload)
        startWaitingUploads()
    }

    func retryFile(filename: String, boxID: UUID) async {
        await setFileState(filename: filename, state: .local, boxID: boxID)
        startWaitingUploads()
    }

    /// Put files the box may have deleted by now back in the queue.
    func requeueExpiredFiles() {
        let expired = draft.files.filter { $0.uploadExpired(now: now()) }
        guard expired.isEmpty == false else {
            return
        }
        for var file in expired {
            file.state = .local
            ComposerDraftReducer.reduce(&draft, .updateFile(file))
        }
        if let activeBoxID {
            BoxLog.info(
                "expired uploads queued again count=\(expired.count)",
                category: .composer,
                targetBoxID: activeBoxID
            )
        }
        scheduleSave()
        startWaitingUploads()
    }

    private func startWaitingUploads() {
        guard isReady, let fileUploader, activeBoxID == fileUploader.boxID, draft.photoImport == nil else {
            return
        }
        let (boxID, upload) = fileUploader
        for image in resumableImageOriginals() {
            guard uploadsInFlight.count < Self.maximumConcurrentUploads else {
                return
            }
            guard let original = image.original, uploadsInFlight.insert(original.filename).inserted else {
                continue
            }
            Task {
                await uploadOriginal(original, of: image, boxID: boxID, using: upload)
                uploadsInFlight.remove(original.filename)
                startWaitingUploads()
            }
        }
        for file in draft.files {
            guard uploadsInFlight.count < Self.maximumConcurrentUploads else {
                return
            }
            guard case .local = file.state, uploadsInFlight.insert(file.filename).inserted else {
                continue
            }
            Task {
                await uploadFile(file, boxID: boxID, using: upload)
                uploadsInFlight.remove(file.filename)
                startWaitingUploads()
            }
        }
    }

    /// Upload an inline photo's original so the agent gets a file. A failure
    /// never blocks the send: the inline copy is the primary payload and the
    /// message simply carries no path.
    private func uploadOriginal(
        _ original: DraftOriginal,
        of image: DraftImage,
        boxID: UUID,
        using upload: FileUploader
    ) async {
        let filename = original.filename
        guard let data = await imageOriginalData(for: image, boxID: boxID) else {
            await setImageOriginalState(
                filename: filename,
                state: .failed(message: "The original image data is missing."),
                boxID: boxID
            )
            BoxLog.warn(
                "image original payload missing imageID=\(image.id)",
                category: .composer,
                targetBoxID: boxID
            )
            return
        }
        let batch = await ensureUploadBatchID(boxID: boxID)
        do {
            let uploaded = try await upload(filename, original.mimeType, data, batch) { progress in
                Task {
                    await self.setImageOriginalProgress(filename: filename, progress: progress, boxID: boxID)
                }
            }
            await markImageOriginalUploaded(filename: filename, path: uploaded.path, boxID: boxID)
        } catch {
            await setImageOriginalState(
                filename: filename,
                state: .failed(message: error.localizedDescription),
                boxID: boxID
            )
            BoxLog.warn(
                "image original upload failed imageID=\(image.id) bytes=\(data.count)"
                    + " mime=\(original.mimeType): \(error.localizedDescription)",
                category: .composer,
                targetBoxID: boxID
            )
        }
    }

    private func uploadFile(_ file: DraftFile, boxID: UUID, using upload: FileUploader) async {
        let filename = file.filename
        await setFileState(filename: filename, state: .uploading(progress: 0), boxID: boxID)
        guard let data = await fileData(for: file, boxID: boxID) else {
            await setFileState(filename: filename, state: .failed(message: "Local file data is missing."), boxID: boxID)
            return
        }
        let batch = await ensureUploadBatchID(boxID: boxID)
        do {
            let uploaded = try await upload(file.originalName, file.mimetype, data, batch) { progress in
                Task {
                    await self.setFileProgress(filename: filename, progress: progress, boxID: boxID)
                }
            }
            await markFileUploaded(filename: filename, upload: uploaded, boxID: boxID)
        } catch {
            await setFileState(filename: filename, state: .failed(message: error.localizedDescription), boxID: boxID)
        }
    }

    func setFileState(filename: String, state: DraftTransferState, boxID: UUID) async {
        await updateFile(filename: filename, boxID: boxID, persist: .flush) { file in
            file.state = state
        }
    }

    func setFileProgress(filename: String, progress: Double, boxID: UUID) async {
        await updateFile(filename: filename, boxID: boxID, persist: .schedule) { file in
            guard case .uploading = file.state else {
                return
            }
            file.state = .uploading(progress: min(1, max(0, progress)))
        }
    }

    func markFileUploaded(filename: String, upload: UploadedChatFile, boxID: UUID) async {
        let uploadedAt = now()
        await updateFile(filename: filename, boxID: boxID, persist: .flush) { file in
            file.originalName = upload.originalName
            file.size = upload.size
            file.mimetype = upload.mimetype
            file.state = .uploaded(path: upload.path)
            file.uploadedAt = uploadedAt
        }
    }

    private func updateFile(
        filename: String,
        boxID: UUID,
        persist: AttachmentPersistence,
        _ mutate: @escaping @Sendable (inout DraftFile) -> Void
    ) async {
        await updateDraft(boxID: boxID, persist: persist) { draft in
            guard var file = draft.files.first(where: { $0.filename == filename }) else {
                return
            }
            mutate(&file)
            ComposerDraftReducer.reduce(&draft, .updateFile(file))
        }
    }

    func removeFile(id: Int) async {
        guard let activeBoxID, let file = draft.files.first(where: { $0.id == id }) else {
            return
        }
        ComposerDraftReducer.reduce(&draft, .removeFile(id))
        await flush()
        try? await repository.removePayload(filename: file.filename, boxID: activeBoxID)
    }

    func imageData(for image: DraftImage) async -> Data? {
        guard let activeBoxID else {
            return nil
        }
        return try? await repository.loadPayload(filename: image.filename, boxID: activeBoxID)
    }

    func imageData(for image: DraftImage, boxID: UUID) async -> Data? {
        try? await repository.loadPayload(filename: image.filename, boxID: boxID)
    }

    func emissionImages(from snapshot: ComposerDraft, boxID: UUID) async throws -> [ChatImageAttachment] {
        guard snapshot.images.allSatisfy({ image in
            if case .local = image.state {
                return true
            }
            return false
        }) else {
            throw DraftError.incompleteImage
        }
        return try await repository.emissionImages(snapshot.images, boxID: boxID)
    }

    func emissionFiles(from snapshot: ComposerDraft) throws -> [NativeEmissionFile] {
        try snapshot.files.map { file in
            guard case .uploaded(let path) = file.state else {
                throw DraftError.incompleteFile
            }
            return NativeEmissionFile(
                id: file.id,
                path: path,
                originalName: file.originalName,
                size: file.size,
                mimetype: file.mimetype
            )
        }
    }

    func clearForSending(boxID: UUID) async {
        guard activeBoxID == boxID else {
            try? await repository.save(.empty, boxID: boxID, scope: scope)
            return
        }
        resetDraft()
        await flush()
    }

    func restore(_ snapshot: ComposerDraft, boxID: UUID) async {
        if activeBoxID == boxID {
            draft = snapshot
            await flush()
        } else {
            try? await repository.save(snapshot, boxID: boxID, scope: scope)
        }
    }

    func discard(_ snapshot: ComposerDraft, boxID: UUID) async {
        await repository.removePayloads(for: snapshot.images, boxID: boxID)
        await repository.removePayloads(for: snapshot.files, boxID: boxID)
    }

    private func resetDraft() {
        ComposerDraftReducer.reduce(&draft, .reset)
        restoreNotice = nil
        addsInProgress = []
        endPhotoRead()
    }

    /// Detach the current draft synchronously so a command can begin its next
    /// input generation from the reset composer. Persistence and payload
    /// cleanup may finish later, but they retain ownership of only this
    /// returned snapshot and can never clear text entered after the command.
    func detachCurrentDraftForDiscard() -> DiscardedDraft? {
        guard let activeBoxID else {
            return nil
        }
        let discarded = DiscardedDraft(snapshot: draft, boxID: activeBoxID)
        resetDraft()
        saveTask?.cancel()
        saveTask = Task { [weak self] in
            await self?.flush()
        }
        return discarded
    }

    func finishDiscarding(_ discarded: DiscardedDraft) async {
        await discard(discarded.snapshot, boxID: discarded.boxID)
    }

    func discardCurrentDraft() async {
        guard let activeBoxID else {
            return
        }
        let snapshot = draft
        resetDraft()
        await flush()
        await discard(snapshot, boxID: activeBoxID)
    }

    func flush() async {
        saveTask?.cancel()
        guard let activeBoxID, isReady else {
            return
        }
        let snapshot = draft
        do {
            try await repository.save(snapshot, boxID: activeBoxID, scope: scope)
        } catch {
            if self.activeBoxID == activeBoxID {
                restoreNotice = "Draft could not be saved."
            }
        }
    }

    #if DEBUG
    func replaceForFixture(_ fixtureDraft: ComposerDraft, boxID: UUID) {
        activeBoxID = boxID
        draft = fixtureDraft
        isReady = true
        restoreNotice = nil
    }
    #endif

    private func scheduleSave() {
        saveTask?.cancel()
        saveTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(250))
            guard Task.isCancelled == false else {
                return
            }
            await self?.flush()
        }
    }

    private func waitForActivation(boxID: UUID) async {
        guard activatingBoxID == boxID else {
            return
        }
        await withCheckedContinuation { continuation in
            activationWaiters[boxID, default: []].append(continuation)
        }
    }

    private func activationIsCurrent(boxID: UUID, generation: UUID) -> Bool {
        activeBoxID == boxID && activationGeneration == generation
    }

    private func legacyDraftKey(boxID: UUID) -> String {
        "draft.\(boxID.uuidString)"
    }
}

private struct VoiceSelectionContext {
    var anchor: String
    var spokenWords: Int
}
