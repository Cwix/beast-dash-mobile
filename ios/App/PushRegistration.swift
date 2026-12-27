import UIKit
import UserNotifications

struct PushResult {
    let state: String
    let message: String
}

@MainActor
final class PushRegistration {
    private static let tokenSeconds: UInt64 = 20

    private var token: String?
    private var waiting: [UUID: CheckedContinuation<String?, Never>] = [:]

    func register(ask: Bool) async -> PushResult {
        guard let server = ServerSecret.read() else { return PushResult(state: "off", message: "Pair this phone first.") }
        let center = UNUserNotificationCenter.current()
        let granted = ask ? (try? await center.requestAuthorization(options: [.alert, .sound])) == true : await center.notificationSettings().authorizationStatus == .authorized
        guard granted else { return PushResult(state: "denied", message: "Notifications are turned off for this app in the phone settings.") }
        guard let key = DeviceKey.readOrCreate() else { return PushResult(state: "failed", message: "The push key could not be read from the keychain.") }
        guard let token = await freshToken() else { return PushResult(state: "failed", message: "Apple did not give this phone a push token.") }
        let failure = await server.post("push-ios-subscribe", body: [
            "token": token,
            "key": key.base64EncodedString(),
            "env": PushEnvironment.current,
            "label": UIDevice.current.name,
        ])
        return failure.map { PushResult(state: "failed", message: $0) } ?? PushResult(state: "on", message: "")
    }

    func unregister() async -> PushResult {
        DeviceKey.remove()
        guard UIApplication.shared.isRegisteredForRemoteNotifications else { return PushResult(state: "off", message: "") }
        var known = token
        if known == nil { known = await freshToken() }
        var failure: String? = "The dashboard still lists this phone. Remove it in the dashboard settings."
        if let known, let server = ServerSecret.read() {
            failure = await server.post("push-ios-unsubscribe", body: ["token": known])
        }
        UIApplication.shared.unregisterForRemoteNotifications()
        token = nil
        return PushResult(state: "off", message: failure ?? "")
    }

    func received(_ data: Data) {
        let hex = data.map { String(format: "%02x", $0) }.joined()
        token = hex
        finish(hex)
    }

    func refused() {
        finish(nil)
    }

    private func freshToken() async -> String? {
        let id = UUID()
        return await withCheckedContinuation { continuation in
            waiting[id] = continuation
            UIApplication.shared.registerForRemoteNotifications()
            Task {
                try? await Task.sleep(nanoseconds: Self.tokenSeconds * 1_000_000_000)
                waiting.removeValue(forKey: id)?.resume(returning: nil)
            }
        }
    }

    private func finish(_ value: String?) {
        let current = waiting
        waiting.removeAll()
        for continuation in current.values { continuation.resume(returning: value) }
    }
}
