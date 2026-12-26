import UserNotifications
import XCTest

final class PushTests: XCTestCase {
    private let key = Data(base64Encoded: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=")!
    private let sealed = "ZGVmZ2hpamtsbW5vMzmqDw2FM7wEQDuNtwpHnDKyJsg8TJ0XwrXfaIvG1yX9mjOpI3y5KN+RF1uEYPDtSS723QAkMUXahcmlm6FHCpystGXpa8uaH/vPbzP/Q4pGQj0bmLHotLLMVagaZio0oxX3EwRg2Q7D2PLn1mzfyhgJ43OgDN1Rnx323LWZabdCvbSKGlcxWKAmOCezoj/u97KZI30v4/9evB89kDOJ2PtYSTiy5sOQDirMnp8HyqH40+GLRNo8rB0jK3n1tin9+h822pglRDE/2hdowy+K4q/5nNkwBFkGhQ=="

    private func ask(_ options: [String]) -> Push {
        Push(body: "Which one?", session: "claude-demo-app", kind: "question", since: 1, ask: .init(rid: "r1", question: "Which database?", options: options))
    }

    private func actions(_ push: Push) -> [String]? {
        PushCategory.make(for: push)?.actions.map(\.title)
    }

    func testTheServersVectorDecrypts() throws {
        let json = try XCTUnwrap(Push.decrypt(sealed, key: key))
        let push = try XCTUnwrap(Push(userInfo: [Push.field: json]))
        XCTAssertEqual(push, Push(
            title: "demo-app · needs permission",
            body: "Run: npm test — ok? 🔔",
            url: "/?term=claude-demo-app",
            session: "claude-demo-app",
            kind: "permission",
            since: 1766300000000
        ))
    }

    func testAWrongKeyOrDamagedTextDoesNotDecrypt() {
        XCTAssertNil(Push.decrypt(sealed, key: Data(repeating: 1, count: 32)))
        XCTAssertNil(Push.decrypt(sealed, key: Data()))
        XCTAssertNil(Push.decrypt("A" + sealed.dropFirst(), key: key))
        XCTAssertNil(Push.decrypt("", key: key))
        XCTAssertNil(Push(userInfo: [Push.field: "{}"]))
    }

    func testAskIsReadFromTheServersJSON() {
        let json = #"{"title":"t","body":"b","kind":"question","session":"s","since":5,"ask":{"rid":"r","question":"q","options":["a"]}}"#
        XCTAssertEqual(Push(json: Data(json.utf8))?.ask, .init(rid: "r", question: "q", options: ["a"]))
    }

    func testPermissionButtonsNeedASince() {
        let push = Push(session: "claude-demo-app", kind: "permission", since: 1)
        XCTAssertEqual(actions(push), ["Allow", "Deny"])
        XCTAssertNil(actions(Push(session: "claude-demo-app", kind: "permission")))
        XCTAssertNil(actions(Push(kind: "permission", since: 1)))
    }

    func testQuestionButtons() {
        XCTAssertEqual(actions(ask([])), ["Reply"])
        XCTAssertEqual(actions(ask(["Postgres", "SQLite"])), ["Postgres", "SQLite", "Reply"])
        XCTAssertEqual(actions(ask(["A", "B", "C", "D", "E"])), ["A", "B", "C", "Reply"])
        XCTAssertNil(actions(Push(session: "claude-demo-app", kind: "question", since: 1)))
        XCTAssertNil(actions(Push(session: "claude-demo-app", kind: "done")))
        XCTAssertNil(actions(Push(kind: "plan")))
    }

    func testEveryButtonNeedsAnUnlockedPhone() {
        for push in [Push(session: "s", kind: "permission", since: 1), ask(["A", "B"])] {
            let actions = PushCategory.make(for: push)?.actions ?? []
            XCTAssertFalse(actions.isEmpty)
            XCTAssertTrue(actions.allSatisfy { $0.options.contains(.authenticationRequired) })
        }
        XCTAssertTrue(PushCategory.permission.actions[1].options.contains(.destructive))
    }

    func testOnlyALongListIsWrittenOut() {
        XCTAssertEqual(ask(["A", "B", "C"]).text, "Which one?")
        XCTAssertEqual(ask(["A", "B", "C", "D"]).text, "Which one?\n1. A\n2. B\n3. C\n4. D")
    }

    func testMergeKeepsWhatIsStillNeeded() throws {
        let now = Date()
        let shown = try XCTUnwrap(PushCategory.make(for: ask(["A"]), now: now - 3600))
        let gone = try XCTUnwrap(PushCategory.make(for: ask(["A"]), now: now - 3600))
        let arriving = try XCTUnwrap(PushCategory.make(for: ask(["A"]), now: now - 1))
        let new = try XCTUnwrap(PushCategory.make(for: ask(["B"]), now: now))
        let merged = PushCategory.merge(new, into: [shown, gone, arriving], delivered: [shown.identifier], now: now)
        XCTAssertEqual(Set(merged.map(\.identifier)), ["permission", shown.identifier, arriving.identifier, new.identifier])
        XCTAssertEqual(PushCategory.merge(PushCategory.permission, into: merged, delivered: [], now: now).filter { $0.identifier == "permission" }.count, 1)
    }
}
