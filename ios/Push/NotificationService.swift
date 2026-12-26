import UserNotifications

final class NotificationService: UNNotificationServiceExtension {
    private static let registering = DispatchQueue(label: "push.categories")

    private let lock = NSLock()
    private var deliver: (() -> Void)?

    override func didReceive(_ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
        guard let content = request.content.mutableCopy() as? UNMutableNotificationContent else { return contentHandler(request.content) }
        deliver = { contentHandler(content) }
        guard let sealed = content.userInfo["e"] as? String,
              let key = DeviceKey.read(),
              let json = Push.decrypt(sealed, key: key),
              let push = Push(json: json) else { return finish() }
        content.title = push.title ?? content.title
        content.body = push.text
        content.threadIdentifier = push.session ?? ""
        content.userInfo = [Push.field: json]
        guard let category = PushCategory.make(for: push) else { return finish() }
        content.categoryIdentifier = category.identifier
        Self.registering.async {
            Self.register(category)
            self.finish()
        }
    }

    override func serviceExtensionTimeWillExpire() {
        finish()
    }

    private func finish() {
        lock.lock()
        let deliver = deliver
        self.deliver = nil
        lock.unlock()
        deliver?()
    }

    // setNotificationCategories replaces the whole set and returns before the change is visible.
    private static func register(_ category: UNNotificationCategory) {
        let center = UNUserNotificationCenter.current()
        for _ in 0..<20 {
            guard let known = wait({ center.getNotificationCategories(completionHandler: $0) }) else { continue }
            if known.contains(where: { $0.identifier == category.identifier }) { return }
            guard let delivered = wait({ center.getDeliveredNotifications(completionHandler: $0) }) else { continue }
            let used = Set(delivered.map(\.request.content.categoryIdentifier))
            center.setNotificationCategories(PushCategory.merge(category, into: known, delivered: used))
            Thread.sleep(forTimeInterval: 0.1)
        }
    }

    private static func wait<Value>(_ start: (@escaping (Value) -> Void) -> Void) -> Value? {
        let ready = DispatchSemaphore(value: 0)
        var value: Value?
        start {
            value = $0
            ready.signal()
        }
        _ = ready.wait(timeout: .now() + 2)
        return value
    }
}
