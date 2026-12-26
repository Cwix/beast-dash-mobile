import UIKit
@preconcurrency import UserNotifications

@MainActor
final class PushCenter: NSObject {
    static let shared = PushCenter()

    private static let command = Notification.Name("BDPush.command")
    private static let reply = Notification.Name("BDPush.reply")
    private static let finished = Notification.Name("BDPush.finished")
    private static let openedChat = Notification.Name("BDPush.opened")
    private static let failurePrefix = "answer-failed."
    private static let failureSeconds: TimeInterval = 10

    private let registration = PushRegistration()
    private var opened: String?
    private var activeChat: String?

    func install() {
        UNUserNotificationCenter.current().delegate = self
        NotificationCenter.default.addObserver(self, selector: #selector(received(_:)), name: Self.command, object: nil)
    }

    func registered(_ token: Data) {
        registration.received(token)
    }

    func registrationFailed() {
        registration.refused()
    }

    @objc private func received(_ note: Notification) {
        guard let id = note.userInfo?["id"] as? String, let name = note.userInfo?["name"] as? String else { return }
        let value = note.userInfo?["value"] as? String
        var answer = ["id": id]
        switch name {
        case "register":
            Task { finish(id, await registration.register(ask: value != nil)) }
        case "unregister":
            Task {
                let result = await registration.unregister()
                UNUserNotificationCenter.current().removeAllDeliveredNotifications()
                finish(id, result)
            }
        case "takeOpened":
            answer["value"] = opened
            opened = nil
        case "setActiveChat":
            activeChat = value
        case "clear":
            if let value { Task { await clear(value) } }
        default:
            return
        }
        NotificationCenter.default.post(name: Self.reply, object: nil, userInfo: answer)
    }

    private func finish(_ id: String, _ result: PushResult) {
        NotificationCenter.default.post(name: Self.finished, object: nil, userInfo: ["id": id, "state": result.state, "message": result.message])
    }

    private func clear(_ session: String) async {
        let center = UNUserNotificationCenter.current()
        let old = await center.deliveredNotifications().filter {
            let request = $0.request
            guard Push(userInfo: request.content.userInfo)?.session == session else { return false }
            return !request.identifier.hasPrefix(Self.failurePrefix) || Date().timeIntervalSince($0.date) > Self.failureSeconds
        }
        center.removeDeliveredNotifications(withIdentifiers: old.map(\.request.identifier))
    }

    private func open(_ content: UNNotificationContent) {
        let json = content.userInfo[Push.field] as? Data
        opened = json.map { String(decoding: $0, as: UTF8.self) } ?? "{}"
        NotificationCenter.default.post(name: Self.openedChat, object: nil)
    }

    private func answer(_ push: Push?, action: String, text: String?) async {
        guard let push, let answer = Answer(push: push, action: action, text: text) else {
            return await showFailure("There was nothing to send. Open the chat to answer.", push: push)
        }
        if let failure = await answer.send() { await showFailure(failure, push: push) }
    }

    private func showFailure(_ message: String, push: Push?) async {
        let content = UNMutableNotificationContent()
        content.title = "Answer not confirmed"
        content.body = message
        content.sound = .default
        content.threadIdentifier = push?.session ?? ""
        if let push, let json = try? JSONEncoder().encode(push) { content.userInfo = [Push.field: json] }
        let request = UNNotificationRequest(identifier: Self.failurePrefix + UUID().uuidString, content: content, trigger: nil)
        try? await UNUserNotificationCenter.current().add(request)
    }
}

extension PushCenter: @MainActor UNUserNotificationCenterDelegate {
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (Int) -> Void) {
        let request = notification.request
        let session = Push(userInfo: request.content.userInfo)?.session
        let onScreen = session != nil && session == activeChat && !request.identifier.hasPrefix(Self.failurePrefix)
        let options: UNNotificationPresentationOptions = onScreen ? [] : [.banner, .list, .sound]
        completionHandler(Int(options.rawValue))
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        let content = response.notification.request.content
        let action = response.actionIdentifier
        if action == UNNotificationDismissActionIdentifier { return completionHandler() }
        if action == UNNotificationDefaultActionIdentifier {
            open(content)
            return completionHandler()
        }
        let push = Push(userInfo: content.userInfo)
        let text = (response as? UNTextInputNotificationResponse)?.userText
        let time = BackgroundTime()
        time.start()
        Task {
            await answer(push, action: action, text: text)
            completionHandler()
            time.end()
        }
    }
}

@MainActor
private final class BackgroundTime {
    private var task = UIBackgroundTaskIdentifier.invalid

    func start() {
        task = UIApplication.shared.beginBackgroundTask { self.end() }
    }

    func end() {
        UIApplication.shared.endBackgroundTask(task)
        task = .invalid
    }
}
