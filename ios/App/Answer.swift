import Foundation

enum Answer: Equatable {
    private static let maxLength = 2000

    case permission(session: String, since: Int64, choice: String)
    case question(session: String, since: Int64, rid: String, question: String, answer: String)

    init?(push: Push, action: String, text: String?) {
        guard let session = push.session, let since = push.since else { return nil }
        switch action {
        case PushCategory.allow, PushCategory.deny:
            guard push.kind == "permission" else { return nil }
            self = .permission(session: session, since: since, choice: action)
        default:
            guard let ask = push.ask else { return nil }
            let typed = action == PushCategory.reply ? text?.trimmingCharacters(in: .whitespacesAndNewlines) : nil
            guard let answer = typed.map({ PushCategory.numbered($0, in: ask) ?? $0 }) ?? PushCategory.option(action, in: ask), !answer.isEmpty else { return nil }
            self = .question(session: session, since: since, rid: ask.rid, question: ask.question, answer: answer)
        }
    }

    var path: String {
        switch self {
        case .permission: "answer"
        case .question: "hl-answer"
        }
    }

    var body: [String: Any] {
        switch self {
        case let .permission(session, since, choice):
            ["session": session, "since": since, "choice": choice]
        case let .question(session, since, rid, question, answer):
            ["session": session, "since": since, "rid": rid, "decision": "allow", "answers": [question: answer]]
        }
    }

    var isTooLong: Bool {
        guard case let .question(_, _, _, _, answer) = self else { return false }
        return answer.utf16.count > Answer.maxLength
    }

    func send() async -> String? {
        if isTooLong { return "The answer is too long for a notification. Open the chat to answer." }
        guard let server = ServerSecret.read() else { return "This phone is not paired. Open the app to pair it." }
        return await server.post(path, body: body)
    }
}
