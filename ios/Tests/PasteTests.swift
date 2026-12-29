import UIKit
import XCTest

final class PasteTests: XCTestCase {
    private let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 200, height: 200))
    private var taken: [NSItemProvider] = []

    private func paste(_ provider: NSItemProvider) -> UITextView {
        let field = UITextView(frame: window.bounds)
        window.isHidden = false
        window.addSubview(field)
        PasteTarget.attach(to: field) { self.taken.append($0) }
        XCTAssertTrue(field.canPaste([provider]))
        field.paste(itemProviders: [provider])
        RunLoop.main.run(until: Date().addingTimeInterval(0.5))
        return field
    }

    func testAPictureIsTakenOutOfTheText() {
        let picture = UIGraphicsImageRenderer(size: CGSize(width: 40, height: 40)).image { $0.fill(CGRect(x: 0, y: 0, width: 40, height: 40)) }
        XCTAssertEqual(paste(NSItemProvider(object: picture)).text, "")
        XCTAssertEqual(taken.count, 1)
    }

    func testAFileIsTakenOutOfTheText() throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("report.pdf")
        try Data("%PDF-1.4".utf8).write(to: file)
        XCTAssertEqual(paste(try XCTUnwrap(NSItemProvider(contentsOf: file))).text, "")
        XCTAssertEqual(taken.count, 1)
    }

    func testWordsAndLinksStayText() throws {
        XCTAssertEqual(paste(NSItemProvider(object: "look at this" as NSString)).text, "look at this")
        let link = try XCTUnwrap(NSURL(string: "https://example.com/a"))
        XCTAssertEqual(paste(NSItemProvider(object: link)).text, "https://example.com/a")
        XCTAssertEqual(taken.count, 0)
    }
}
