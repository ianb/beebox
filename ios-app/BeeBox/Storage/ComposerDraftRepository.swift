import Foundation

struct ComposerDraftManifest: Codable, Equatable, Sendable {
    static let currentVersion = 1

    var version: Int
    var boxID: UUID
    var draft: ComposerDraft

    init(boxID: UUID, draft: ComposerDraft) {
        version = Self.currentVersion
        self.boxID = boxID
        self.draft = draft
    }
}

struct PendingEmissionManifest: Codable, Equatable, Sendable {
    static let currentVersion = 1

    var version: Int
    var boxID: UUID
    var emissions: [PendingEmission]

    init(boxID: UUID, emissions: [PendingEmission]) {
        version = Self.currentVersion
        self.boxID = boxID
        self.emissions = emissions
    }
}

struct VoicePreparationManifest: Codable, Equatable, Sendable {
    static let currentVersion = 1

    var version: Int
    var boxID: UUID
    var preparations: [VoicePreparation]

    init(boxID: UUID, preparations: [VoicePreparation]) {
        version = Self.currentVersion
        self.boxID = boxID
        self.preparations = preparations
    }
}

/// Which composer a draft belongs to. Part of the draft's storage key, so the
/// chat composer and the box screen's new-thought composer never read or write
/// each other's draft.
enum ComposerDraftScope: Equatable, Sendable {
    case conversation
    case newThought
}

actor ComposerDraftRepository {
    enum RepositoryError: Error {
        case unsupportedVersion(Int)
        case boxMismatch
        case corruptManifest
        case invalidPayloadFilename
    }

    private let rootURL: URL
    private let fileManager: FileManager

    init(rootURL: URL? = nil, fileManager: FileManager = .default) {
        self.fileManager = fileManager
        self.rootURL = rootURL ?? fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("composer-drafts", isDirectory: true)
    }

    func load(boxID: UUID, scope: ComposerDraftScope) throws -> ComposerDraft? {
        let url = manifestURL(boxID: boxID, scope: scope)
        guard fileManager.fileExists(atPath: url.path) else {
            return nil
        }
        do {
            let manifest = try JSONDecoder().decode(ComposerDraftManifest.self, from: Data(contentsOf: url))
            guard manifest.version == ComposerDraftManifest.currentVersion else {
                throw RepositoryError.unsupportedVersion(manifest.version)
            }
            guard manifest.boxID == boxID else {
                throw RepositoryError.boxMismatch
            }
            return manifest.draft
        } catch {
            try quarantineManifest(at: url)
            throw error
        }
    }

    func save(_ draft: ComposerDraft, boxID: UUID, scope: ComposerDraftScope) throws {
        let directory = boxDirectory(boxID: boxID)
        try fileManager.createDirectory(at: directory, withIntermediateDirectories: true)
        let data = try JSONEncoder().encode(ComposerDraftManifest(boxID: boxID, draft: draft))
        try data.write(to: manifestURL(boxID: boxID, scope: scope), options: .atomic)
    }

    /// Change a stored draft in one step, so two changes arriving together
    /// cannot each save over the other. Nil when no draft is stored.
    func update(
        boxID: UUID,
        scope: ComposerDraftScope,
        _ mutate: @Sendable (inout ComposerDraft) -> Void
    ) throws -> ComposerDraft? {
        guard var draft = try load(boxID: boxID, scope: scope) else {
            return nil
        }
        mutate(&draft)
        try save(draft, boxID: boxID, scope: scope)
        return draft
    }

    func loadConversationStartups(boxID: UUID) throws -> [NativeConversationStartup] {
        let url = boxDirectory(boxID: boxID).appendingPathComponent("conversation-startups.json")
        guard fileManager.fileExists(atPath: url.path) else { return [] }
        return try JSONDecoder().decode([NativeConversationStartup].self, from: Data(contentsOf: url))
    }

    func saveConversationStartups(_ startups: [NativeConversationStartup], boxID: UUID) throws {
        let directory = boxDirectory(boxID: boxID)
        try fileManager.createDirectory(at: directory, withIntermediateDirectories: true)
        try JSONEncoder().encode(startups).write(
            to: directory.appendingPathComponent("conversation-startups.json"), options: .atomic)
    }

    func loadPendingEmissions(boxID: UUID) throws -> [PendingEmission] {
        let url = pendingManifestURL(boxID: boxID)
        guard fileManager.fileExists(atPath: url.path) else {
            return []
        }
        do {
            let manifest = try JSONDecoder().decode(PendingEmissionManifest.self, from: Data(contentsOf: url))
            guard manifest.version == PendingEmissionManifest.currentVersion else {
                throw RepositoryError.unsupportedVersion(manifest.version)
            }
            guard manifest.boxID == boxID else {
                throw RepositoryError.boxMismatch
            }
            guard manifest.emissions.allSatisfy({ $0.boxID == boxID }) else {
                throw RepositoryError.boxMismatch
            }
            return manifest.emissions
        } catch {
            try quarantineManifest(at: url)
            throw error
        }
    }

    func savePendingEmissions(_ emissions: [PendingEmission], boxID: UUID) throws {
        let directory = boxDirectory(boxID: boxID)
        try fileManager.createDirectory(at: directory, withIntermediateDirectories: true)
        let manifest = PendingEmissionManifest(boxID: boxID, emissions: emissions)
        try JSONEncoder().encode(manifest).write(to: pendingManifestURL(boxID: boxID), options: .atomic)
    }

    func loadVoicePreparations(boxID: UUID) throws -> [VoicePreparation] {
        let url = voicePreparationManifestURL(boxID: boxID)
        guard fileManager.fileExists(atPath: url.path) else {
            return []
        }
        do {
            let manifest = try JSONDecoder().decode(VoicePreparationManifest.self, from: Data(contentsOf: url))
            guard manifest.version == VoicePreparationManifest.currentVersion else {
                throw RepositoryError.unsupportedVersion(manifest.version)
            }
            guard manifest.boxID == boxID,
                  manifest.preparations.allSatisfy({ $0.boxID == boxID }) else {
                throw RepositoryError.boxMismatch
            }
            return manifest.preparations
        } catch {
            try quarantineManifest(at: url)
            throw error
        }
    }

    func saveVoicePreparations(_ preparations: [VoicePreparation], boxID: UUID) throws {
        guard preparations.allSatisfy({ $0.boxID == boxID }) else {
            throw RepositoryError.boxMismatch
        }
        let directory = boxDirectory(boxID: boxID)
        try fileManager.createDirectory(at: directory, withIntermediateDirectories: true)
        let manifest = VoicePreparationManifest(boxID: boxID, preparations: preparations)
        try JSONEncoder().encode(manifest).write(to: voicePreparationManifestURL(boxID: boxID), options: .atomic)
    }

    func clearVoicePreparation(boxID: UUID) throws {
        let url = voicePreparationManifestURL(boxID: boxID)
        guard fileManager.fileExists(atPath: url.path) else {
            return
        }
        try fileManager.removeItem(at: url)
    }

    func loadQuickChatOutbox() throws -> [QuickChatOutboxEntry] {
        let url = quickChatOutboxURL
        guard fileManager.fileExists(atPath: url.path) else {
            return []
        }
        do {
            let manifest = try JSONDecoder().decode(QuickChatOutboxManifest.self, from: Data(contentsOf: url))
            guard manifest.version == QuickChatOutboxManifest.currentVersion else {
                throw RepositoryError.unsupportedVersion(manifest.version)
            }
            return manifest.entries
        } catch {
            try quarantineManifest(at: url)
            throw error
        }
    }

    func saveQuickChatOutbox(_ entries: [QuickChatOutboxEntry]) throws {
        try fileManager.createDirectory(at: rootURL, withIntermediateDirectories: true)
        try JSONEncoder().encode(QuickChatOutboxManifest(entries: entries))
            .write(to: quickChatOutboxURL, options: .atomic)
    }

    /// The last `quickChat.home` answer for a box, so the box screen draws at
    /// once on the next launch, with when it was saved: the file's modification
    /// date, nil when unreadable. A cache: an unreadable copy is dropped.
    func loadQuickChatHome(boxID: UUID) -> (home: QuickChatHome, savedAt: Date?)? {
        let url = boxDirectory(boxID: boxID).appendingPathComponent("quick-chat-home.json")
        guard let data = try? Data(contentsOf: url),
              let home = try? JSONDecoder().decode(QuickChatHome.self, from: data) else {
            return nil
        }
        let savedAt = try? url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
        return (home, savedAt)
    }

    func saveQuickChatHome(_ home: QuickChatHome, boxID: UUID) throws {
        let directory = boxDirectory(boxID: boxID)
        try fileManager.createDirectory(at: directory, withIntermediateDirectories: true)
        try JSONEncoder().encode(home)
            .write(to: directory.appendingPathComponent("quick-chat-home.json"), options: .atomic)
    }

    func savePayload(_ data: Data, filename: String, boxID: UUID) throws {
        let url = try payloadURL(filename: filename, boxID: boxID)
        try fileManager.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try data.write(to: url, options: .atomic)
    }

    func importPayload(from sourceURL: URL, filename: String, boxID: UUID) throws {
        let destinationURL = try payloadURL(filename: filename, boxID: boxID)
        try fileManager.createDirectory(
            at: destinationURL.deletingLastPathComponent(),
            withIntermediateDirectories: true
        )
        let temporaryURL = destinationURL.deletingLastPathComponent()
            .appendingPathComponent(".import-\(UUID().uuidString.lowercased())")
        defer { try? fileManager.removeItem(at: temporaryURL) }
        try fileManager.copyItem(at: sourceURL, to: temporaryURL)
        try fileManager.moveItem(at: temporaryURL, to: destinationURL)
    }

    func loadPayload(filename: String, boxID: UUID) throws -> Data {
        try Data(contentsOf: payloadURL(filename: filename, boxID: boxID))
    }

    func emissionImages(_ images: [DraftImage], boxID: UUID) throws -> [ChatImageAttachment] {
        try images.map { image in
            let data = try Data(contentsOf: payloadURL(filename: image.filename, boxID: boxID))
            return ChatImageAttachment(
                id: image.id,
                mimeType: image.mimeType,
                dataBase64: data.base64EncodedString(),
                path: image.original?.uploadedPath
            )
        }
    }

    func removePayload(filename: String, boxID: UUID) throws {
        let url = try payloadURL(filename: filename, boxID: boxID)
        guard fileManager.fileExists(atPath: url.path) else {
            return
        }
        try fileManager.removeItem(at: url)
    }

    func removePayloads(for images: [DraftImage], boxID: UUID) {
        for filename in images.flatMap(\.payloadFilenames) {
            try? removePayload(filename: filename, boxID: boxID)
        }
    }

    func removePayloads(for files: [DraftFile], boxID: UUID) {
        for file in files {
            try? removePayload(filename: file.filename, boxID: boxID)
        }
    }

    func missingImageIDs(_ images: [DraftImage], boxID: UUID) -> [Int] {
        images.compactMap { image in
            payloadExists(filename: image.filename, boxID: boxID) ? nil : image.id
        }
    }

    /// Images whose ORIGINAL payload is gone while its state still expects it.
    ///
    /// Deliberately separate from `missingImageIDs`: a missing original costs
    /// the message its `[image#N]:` line, while a missing image costs the
    /// message the image, so the two cannot share a verdict.
    func missingOriginalIDs(_ images: [DraftImage], boxID: UUID) -> [Int] {
        images.compactMap { image in
            guard let original = image.original, original.hasPayload else {
                return nil
            }
            return payloadExists(filename: original.filename, boxID: boxID) ? nil : image.id
        }
    }

    private func payloadExists(filename: String, boxID: UUID) -> Bool {
        guard let url = try? payloadURL(filename: filename, boxID: boxID) else {
            return false
        }
        return fileManager.fileExists(atPath: url.path)
    }

    func missingFileIDs(_ files: [DraftFile], boxID: UUID) -> [Int] {
        files.compactMap { file in
            guard
                let url = try? payloadURL(filename: file.filename, boxID: boxID),
                fileManager.fileExists(atPath: url.path)
            else {
                return file.id
            }
            return nil
        }
    }

    /// `.conversation` keeps the location drafts had before scopes existed.
    func manifestURL(boxID: UUID, scope: ComposerDraftScope) -> URL {
        switch scope {
        case .conversation:
            return boxDirectory(boxID: boxID).appendingPathComponent("manifest.json")
        case .newThought:
            return boxDirectory(boxID: boxID).appendingPathComponent("new-thought.json")
        }
    }

    func pendingManifestURL(boxID: UUID) -> URL {
        boxDirectory(boxID: boxID).appendingPathComponent("pending-emissions.json")
    }

    func voicePreparationManifestURL(boxID: UUID) -> URL {
        boxDirectory(boxID: boxID).appendingPathComponent("voice-preparation.json")
    }

    /// One file for every box: each entry carries its own `boxID`, and the
    /// launch attempt covers all of them.
    var quickChatOutboxURL: URL {
        rootURL.appendingPathComponent("quick-chat-outbox.json")
    }

    private func boxDirectory(boxID: UUID) -> URL {
        rootURL.appendingPathComponent(boxID.uuidString.lowercased(), isDirectory: true)
    }

    func payloadURL(filename: String, boxID: UUID) throws -> URL {
        guard
            filename.isEmpty == false,
            filename == (filename as NSString).lastPathComponent,
            filename != ".",
            filename != ".."
        else {
            throw RepositoryError.invalidPayloadFilename
        }
        return boxDirectory(boxID: boxID).appendingPathComponent(filename, isDirectory: false)
    }

    private func quarantineManifest(at url: URL) throws {
        let quarantineURL = url.deletingLastPathComponent()
            .appendingPathComponent("manifest.corrupt-\(UUID().uuidString.lowercased()).json")
        do {
            try fileManager.moveItem(at: url, to: quarantineURL)
        } catch {
            throw RepositoryError.corruptManifest
        }
    }
}
