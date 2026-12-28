import BeeBoxShared
import UIKit

/// What the person is asked before an opened `beebox://pair` link is redeemed.
struct PairingQuestion: Equatable {
    /// The name the link carries, if any.
    var name: String?
    /// Where the box is, without any `user@` part that could pose as the host.
    var address: String

    init(name: String?, address: String) {
        self.name = name
        self.address = address
    }

    init(link: PairingLink) {
        let label = link.label.split(whereSeparator: \.isNewline).joined(separator: " ")
        name = label.isEmpty || label == PairingLink.defaultLabel ? nil : String(label.prefix(60))
        var components = URLComponents(url: link.baseURL, resolvingAgainstBaseURL: false)
        components?.user = nil
        components?.password = nil
        address = components?.string ?? link.baseURL.host() ?? ""
    }

    var message: String {
        [name.map { "Name: \($0)" }, "Address: \(address)"].compactMap(\.self).joined(separator: "\n")
    }
}

@MainActor
protocol PairingAlerts: AnyObject {
    /// False once the question is answered, or if it never reached the screen.
    var isShowingQuestion: Bool { get }
    func ask(
        _ question: PairingQuestion,
        add: @escaping @MainActor () async -> Void,
        cancel: @escaping @MainActor () -> Void
    ) async
    func reportFailure(_ message: String) async
}

/// A pairing link opened from outside the app: nothing is sent to its address
/// until the person says Add. The in-app QR scanner does not come through here,
/// since scanning is already asking to pair.
@MainActor
final class PairingPrompt {
    private let store: PairedBoxStore
    private let alerts: any PairingAlerts
    /// The link being asked about. It holds the ticket, so it is dropped as
    /// soon as the question is answered.
    private var asking: URL?

    init(store: PairedBoxStore, alerts: any PairingAlerts) {
        self.store = store
        self.alerts = alerts
    }

    func open(_ url: URL) async {
        #if DEBUG
        let allowDirectAuthToken = true
        #else
        let allowDirectAuthToken = false
        #endif
        guard let link = PairingLink.parse(url, allowDirectAuthToken: allowDirectAuthToken) else {
            await report(.notAPairingLink)
            return
        }
        // Both URL callbacks deliver one link; the second finds it asked about
        // or already being redeemed. A different link waits to be opened again.
        if let ticket = link.pairingToken, store.hasClaimedTicket(ticket) {
            return
        }
        guard asking == nil || alerts.isShowingQuestion == false else {
            BoxLog.info("pairing link ignored reason=question-open", category: .pairing)
            return
        }
        asking = url
        BoxLog.info("pairing question asked", category: .pairing)
        await alerts.ask(
            PairingQuestion(link: link),
            add: { [weak self] in await self?.add(url) },
            cancel: { [weak self] in self?.cancel(url) }
        )
    }

    private func add(_ url: URL) async {
        guard asking == url else {
            return
        }
        asking = nil
        await report(await store.pair(from: url))
    }

    private func cancel(_ url: URL) {
        guard asking == url else {
            return
        }
        asking = nil
        BoxLog.info("pairing declined", category: .pairing)
    }

    private func report(_ outcome: PairingOutcome) async {
        if let message = outcome.failureMessage {
            await alerts.reportFailure(message)
        }
    }
}

/// Alerts over whatever is on screen. A SwiftUI `.alert` on the root view does
/// not appear while a sheet is up, and the pairing sheet is one.
@MainActor
final class TopmostAlerts: PairingAlerts {
    private weak var question: UIAlertController?
    /// The question is waiting for a window, as on a cold launch.
    private var isPresentingQuestion = false

    var isShowingQuestion: Bool {
        isPresentingQuestion || question?.presentingViewController != nil
    }

    func ask(
        _ question: PairingQuestion,
        add: @escaping @MainActor () async -> Void,
        cancel: @escaping @MainActor () -> Void
    ) async {
        let alert = UIAlertController(title: "Add this box?", message: question.message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in cancel() })
        alert.addAction(UIAlertAction(title: "Add", style: .default) { _ in
            Task { await add() }
        })
        self.question = alert
        isPresentingQuestion = true
        await present(alert)
        isPresentingQuestion = false
    }

    func reportFailure(_ message: String) async {
        let alert = UIAlertController(title: "Pairing Failed", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .cancel))
        await present(alert)
    }

    /// Retries while there is no window yet (a cold launch from the link) or
    /// the screen on top is still coming or going.
    private func present(_ alert: UIAlertController) async {
        for _ in 0..<20 {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            var top = scenes.compactMap(\.keyWindow).first?.rootViewController
            while let next = top?.presentedViewController {
                top = next
            }
            if let top, top.isBeingPresented == false, top.isBeingDismissed == false {
                top.present(alert, animated: true)
                if alert.presentingViewController != nil {
                    return
                }
            }
            try? await Task.sleep(for: .milliseconds(250))
        }
        BoxLog.warn("pairing alert could not be shown", category: .pairing)
    }
}
