import CryptoKit
import Foundation

struct Push: Codable, Equatable {
    struct Ask: Codable, Equatable {
        let rid: String
        let question: String
        let options: [String]
    }

    static let field = "push"

    var title: String?
    var body: String?
    var url: String?
    var session: String?
    var kind: String?
    var since: Int64?
    var ask: Ask?

    static func decrypt(_ sealed: String, key: Data) -> Data? {
        guard key.count == 32, let combined = Data(base64Encoded: sealed), let box = try? AES.GCM.SealedBox(combined: combined) else { return nil }
        return try? AES.GCM.open(box, using: SymmetricKey(data: key))
    }
}

extension Push {
    init?(json: Data) {
        guard let push = try? JSONDecoder().decode(Push.self, from: json) else { return nil }
        self = push
    }

    init?(userInfo: [AnyHashable: Any]) {
        guard let json = userInfo[Push.field] as? Data else { return nil }
        self.init(json: json)
    }

    var text: String {
        let body = body ?? ""
        guard let options = ask?.options, options.count > PushCategory.maxOptions else { return body }
        return ([body] + options.enumerated().map { "\($0.offset + 1). \($0.element)" }).joined(separator: "\n")
    }
}
