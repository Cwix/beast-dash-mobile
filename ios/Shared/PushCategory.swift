import Foundation
import UserNotifications

enum PushCategory {
    static let allow = "allow"
    static let deny = "deny"
    static let reply = "reply"
    static let maxOptions = 3

    private static let askPrefix = "ask."
    private static let optionPrefix = "option."
    private static let graceSeconds: TimeInterval = 600

    static let permission = UNNotificationCategory(
        identifier: "permission",
        actions: [
            UNNotificationAction(identifier: allow, title: "Allow", options: .authenticationRequired),
            UNNotificationAction(identifier: deny, title: "Deny", options: [.authenticationRequired, .destructive]),
        ],
        intentIdentifiers: []
    )

    static func make(for push: Push, now: Date = Date()) -> UNNotificationCategory? {
        guard push.session != nil else { return nil }
        if push.kind == "permission" { return push.since == nil ? nil : permission }
        guard let ask = push.ask else { return nil }
        let options = ask.options.prefix(maxOptions).enumerated().map {
            UNNotificationAction(identifier: "\(optionPrefix)\($0.offset)", title: $0.element, options: .authenticationRequired)
        }
        let typed = UNTextInputNotificationAction(identifier: reply, title: "Reply", options: .authenticationRequired, textInputButtonTitle: "Send", textInputPlaceholder: "Your answer")
        return UNNotificationCategory(
            identifier: "\(askPrefix)\(Int(now.timeIntervalSince1970)).\(UUID().uuidString)",
            actions: options + [typed],
            intentIdentifiers: []
        )
    }

    static func option(_ action: String, in ask: Push.Ask) -> String? {
        guard action.hasPrefix(optionPrefix), let index = Int(action.dropFirst(optionPrefix.count)), ask.options.indices.contains(index) else { return nil }
        return ask.options[index]
    }

    static func numbered(_ reply: String, in ask: Push.Ask) -> String? {
        guard ask.options.count > maxOptions, let number = Int(reply), ask.options.indices.contains(number - 1) else { return nil }
        return ask.options[number - 1]
    }

    static func merge(_ category: UNNotificationCategory, into known: Set<UNNotificationCategory>, delivered: Set<String>, now: Date = Date()) -> Set<UNNotificationCategory> {
        let kept = known.filter { old in
            if old.identifier == category.identifier || old.identifier == permission.identifier { return false }
            return delivered.contains(old.identifier) || isRecent(old.identifier, now: now)
        }
        return kept.union([permission, category])
    }

    private static func isRecent(_ identifier: String, now: Date) -> Bool {
        let parts = identifier.split(separator: ".")
        guard identifier.hasPrefix(askPrefix), parts.count == 3, let made = TimeInterval(parts[1]) else { return false }
        return now.timeIntervalSince1970 - made < graceSeconds
    }
}
