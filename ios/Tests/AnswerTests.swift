import XCTest

final class AnswerTests: XCTestCase {
    private let server = ServerSecret(url: "https://server.example.ts.net", token: String(repeating: "t", count: 43))
    private let permission = Push(session: "claude-demo-app", kind: "permission", since: 1766300000000)
    private let question = Push(session: "claude-demo-app", kind: "question", since: 1, ask: .init(rid: "r1", question: "Which \"database\"?", options: ["Postgres", "SQLite"]))

    private func request(_ push: Push, _ action: String, text: String? = nil) throws -> URLRequest {
        let answer = try XCTUnwrap(Answer(push: push, action: action, text: text))
        return try XCTUnwrap(server.request(answer.path, body: answer.body))
    }

    private func body(_ push: Push, _ action: String, text: String? = nil) throws -> NSDictionary {
        let request = try request(push, action, text: text)
        XCTAssertEqual(request.httpMethod, "POST")
        XCTAssertEqual(request.value(forHTTPHeaderField: "content-type"), "application/json")
        return try XCTUnwrap(JSONSerialization.jsonObject(with: XCTUnwrap(request.httpBody)) as? NSDictionary)
    }

    func testPermissionRequest() throws {
        XCTAssertEqual(try body(permission, "allow"), ["session": "claude-demo-app", "since": 1766300000000, "choice": "allow"])
        XCTAssertEqual(try body(permission, "deny"), ["session": "claude-demo-app", "since": 1766300000000, "choice": "deny"])
        XCTAssertEqual(try request(permission, "allow").url?.absoluteString, "https://server.example.ts.net/api/answer")
    }

    func testTheTokenTravelsInTheHeaderOnly() throws {
        let request = try request(question, "option.0")
        XCTAssertEqual(request.value(forHTTPHeaderField: "authorization"), "Bearer \(server.token)")
        XCTAssertEqual(request.url?.absoluteString, "https://server.example.ts.net/api/hl-answer")
        XCTAssertFalse(String(decoding: try XCTUnwrap(request.httpBody), as: UTF8.self).contains(server.token))
    }

    func testNothingIsAnsweredWithoutSince() {
        XCTAssertNil(Answer(push: Push(session: "claude-demo-app", kind: "permission"), action: "allow", text: nil))
        XCTAssertNil(Answer(push: question, action: "allow", text: nil))
        let undated = Push(session: "claude-demo-app", kind: "question", ask: .init(rid: "r1", question: "Which?", options: ["A"]))
        XCTAssertNil(Answer(push: undated, action: "option.0", text: nil))
        XCTAssertNil(Answer(push: undated, action: "reply", text: "A"))
    }

    func testQuestionRequest() throws {
        let expected: NSDictionary = ["session": "claude-demo-app", "since": 1, "rid": "r1", "decision": "allow", "answers": ["Which \"database\"?": "SQLite"]]
        XCTAssertEqual(try body(question, "option.1"), expected)
        XCTAssertEqual(try body(question, "reply", text: " SQLite\n"), expected)
    }

    func testANumberPicksFromALongList() {
        let long = Push(session: "s", kind: "question", since: 1, ask: .init(rid: "r", question: "q", options: ["A", "B", "C", "D"]))
        XCTAssertEqual(Answer(push: long, action: "reply", text: "4"), .question(session: "s", since: 1, rid: "r", question: "q", answer: "D"))
        XCTAssertEqual(Answer(push: long, action: "reply", text: "9"), .question(session: "s", since: 1, rid: "r", question: "q", answer: "9"))
    }

    func testAnAnswerTheServerWouldCutIsNotSent() {
        XCTAssertEqual(Answer(push: question, action: "reply", text: String(repeating: "a", count: 2000))?.isTooLong, false)
        XCTAssertEqual(Answer(push: question, action: "reply", text: String(repeating: "a", count: 2001))?.isTooLong, true)
    }

    func testNothingToSend() {
        XCTAssertNil(Answer(push: question, action: "option.2", text: nil))
        XCTAssertNil(Answer(push: question, action: "option.-1", text: nil))
        XCTAssertNil(Answer(push: question, action: "reply", text: "  "))
        XCTAssertNil(Answer(push: permission, action: "reply", text: "yes"))
    }

    func testAnUnusableServerSendsNothing() {
        let token = server.token
        for url in ["", "server.example.ts.net", "ftp://server.example.ts.net", "https://", "https://user:pass@server.example.ts.net"] {
            XCTAssertNil(ServerSecret(url: url, token: token).request("answer", body: [:]), url)
        }
        for bad in ["", "short", token + "\n", token + "x"] {
            XCTAssertNil(ServerSecret(url: server.url, token: bad).request("answer", body: [:]))
        }
    }

    func testOnlyAConfirmedAnswerIsSilent() {
        XCTAssertNil(ServerSecret.failure(status: 200, data: Data(#"{"ok":true}"#.utf8)))
        XCTAssertEqual(ServerSecret.failure(status: 409, data: Data(#"{"ok":false,"error":"that question is no longer open"}"#.utf8)), "that question is no longer open")
        XCTAssertNotNil(ServerSecret.failure(status: 200, data: Data("<html>".utf8)))
        XCTAssertNotNil(ServerSecret.failure(status: 302, data: Data()))
        XCTAssertNotNil(ServerSecret.failure(status: 502, data: Data()))
        XCTAssertEqual(ServerSecret.failure(status: 401, data: Data(#"{"pair":true}"#.utf8)), "This phone is not paired any more. Pair it again.")
    }
}
