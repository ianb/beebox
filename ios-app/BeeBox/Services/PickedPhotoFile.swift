import Foundation
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

/// A picked photo copied to a temporary file the app owns.
///
/// **Why a file representation and not `Data`.** Loading each pick as `Data`
/// holds whole images in memory, which is fatal for a camera roll. Apple's
/// guidance is to take the file representation and copy it, because the URL
/// handed to the transfer closure is itself temporary.
struct PickedPhotoFile: Transferable {
    var url: URL
    var mimeType = "image/jpeg"

    enum ReadError: LocalizedError {
        case unavailable

        var errorDescription: String? {
            "The photo could not be read from the library."
        }
    }

    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(importedContentType: .image) { received in
            let fileExtension = received.file.pathExtension
            let destination = FileManager.default.temporaryDirectory
                .appendingPathComponent("picked-photo-\(UUID().uuidString)")
                .appendingPathExtension(fileExtension.isEmpty ? "jpg" : fileExtension)
            try FileManager.default.copyItem(at: received.file, to: destination)
            return Self(url: destination)
        }
    }

    static func read(_ item: PhotosPickerItem) async throws -> PickedPhotoFile {
        guard var photo = try await item.loadTransferable(type: PickedPhotoFile.self) else {
            throw ReadError.unavailable
        }
        photo.mimeType = item.supportedContentTypes
            .first(where: { $0.conforms(to: .image) })?.preferredMIMEType ?? photo.mimeType
        return photo
    }
}
