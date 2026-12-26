import XCTest

final class PushEnvironmentTests: XCTestCase {
    private func profile(_ entitlements: String) -> Data {
        let plist = #"<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>Name</key><string>Sample</string><key>Entitlements</key><dict>\#(entitlements)</dict></dict></plist>"#
        return Data([0x30, 0x82, 0xFF, 0x00]) + Data(plist.utf8) + Data([0x00, 0xA0, 0xFE])
    }

    func testDevelopmentProfileUsesTheSandbox() {
        XCTAssertEqual(PushEnvironment.named(in: profile("<key>aps-environment</key><string>development</string>")), "sandbox")
    }

    func testEverythingElseIsProduction() {
        XCTAssertEqual(PushEnvironment.named(in: profile("<key>aps-environment</key><string>production</string>")), "production")
        XCTAssertEqual(PushEnvironment.named(in: profile("")), "production")
        XCTAssertEqual(PushEnvironment.named(in: Data("no plist here".utf8)), "production")
        XCTAssertEqual(PushEnvironment.named(in: nil), "production")
    }
}
