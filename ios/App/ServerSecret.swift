import Foundation
import Security

struct ServerSecret: Decodable, Equatable {
    static let service = "server"
    static let account = "server"

    #if DEBUG
    private static let schemes = ["https", "http"]
    #else
    private static let schemes = ["https"]
    #endif

    let url: String
    let token: String

    static func read() -> ServerSecret? {
        let query: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: service,
            kSecAttrAccount: account,
            kSecReturnData: true,
            kSecMatchLimit: kSecMatchLimitOne,
        ]
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
        return try? JSONDecoder().decode(ServerSecret.self, from: data)
    }

    func request(_ path: String, body: [String: Any]) -> URLRequest? {
        guard let base = URLComponents(string: url), let scheme = base.scheme, ServerSecret.schemes.contains(scheme),
              let host = base.host, !host.isEmpty, base.user == nil, base.password == nil,
              token.range(of: #"\A[A-Za-z0-9_-]{43}\z"#, options: .regularExpression) != nil,
              let json = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        var target = URLComponents()
        target.scheme = scheme
        target.host = host
        target.port = base.port
        target.path = "/api/\(path)"
        guard let address = target.url else { return nil }
        var request = URLRequest(url: address)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "authorization")
        request.httpBody = json
        return request
    }

    func post(_ path: String, body: [String: Any]) async -> String? {
        guard let request = request(path, body: body) else { return "The saved dashboard address cannot be used. Pair the phone again." }
        do {
            let (data, response) = try await URLSession.dashboard.data(for: request)
            return ServerSecret.failure(status: (response as? HTTPURLResponse)?.statusCode ?? 0, data: data)
        } catch {
            return "The dashboard did not confirm it. Check the network."
        }
    }

    static func failure(status: Int, data: Data) -> String? {
        if status == 401 { return "This phone is not paired any more. Pair it again." }
        let reply = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        if status == 200, reply?["ok"] as? Bool == true { return nil }
        return reply?["error"] as? String ?? "The dashboard did not accept it (\(status))."
    }
}

nonisolated final class RefuseRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

extension URLSession {
    static let dashboard: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 12
        config.timeoutIntervalForResource = 15
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.urlCache = nil
        return URLSession(configuration: config, delegate: RefuseRedirects(), delegateQueue: nil)
    }()
}
