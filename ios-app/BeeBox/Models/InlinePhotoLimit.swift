import Foundation

/// When a photo selection is too big to ride inline in a chat message.
///
/// **Mirrored constant.** The web composer holds the same rule in
/// `beebox/src/frontend/src/components/chat/InteractiveChat-attachments/file-routing.ts`
/// (`INLINE_PHOTO_LIMIT` / `routeAddedFiles`). Swift cannot import it, so the
/// two are kept honest by `beebox/docs/mobile-contract.md` §8 — change one,
/// change both, and change the doc.
///
/// The limit is far below where the payload breaks, because there is no
/// documented ceiling for a `WKScriptMessage`: the failure is memory pressure
/// (`issues/closed/bugs/2026-07-30-many-photos-to-chat-fails-ios.md`).
enum InlinePhotoLimit {
    /// The most photos allowed to ride inline in one chat message.
    static let count = 3

    /// Whether a newly picked selection rides inline. When it does not, the
    /// whole selection is attached as files to the same message.
    static func fits(existingInline: Int, incoming: Int) -> Bool {
        existingInline + incoming <= count
    }
}
