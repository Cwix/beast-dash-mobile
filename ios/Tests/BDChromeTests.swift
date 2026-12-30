import UIKit
import XCTest

final class BDChromeTests: XCTestCase {
    private let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 200, height: 200))

    override func setUp() {
        window.isHidden = false
    }

    private func accessible(with child: UIView) -> AccessibleView {
        let view = AccessibleView(frame: CGRect(x: 0, y: 0, width: 100, height: 100))
        view.addSubview(child)
        window.addSubview(view)
        return view
    }

    private func spinner() -> SpinnerView {
        let view = SpinnerView(frame: CGRect(x: 0, y: 0, width: 14, height: 14))
        view.isAnimating = true
        return view
    }

    private func turns(_ view: SpinnerView) -> Bool {
        view.arc.animation(forKey: SpinnerView.turn) != nil
    }

    func testAccessibleIsOneElement() {
        let view = accessible(with: UILabel())
        XCTAssertTrue(view.isAccessibilityElement)
        XCTAssertFalse(view.accessibilityElementsHidden)
        view.isSilent = true
        XCTAssertFalse(view.isAccessibilityElement)
        XCTAssertTrue(view.accessibilityElementsHidden)
        view.isSilent = false
        XCTAssertTrue(view.isAccessibilityElement)
        XCTAssertFalse(view.accessibilityElementsHidden)
    }

    func testAccessiblePassesTouchesThrough() {
        let below = UIView(frame: window.bounds)
        window.addSubview(below)
        let child = UIView(frame: CGRect(x: 25, y: 25, width: 50, height: 50))
        let view = accessible(with: child)
        XCTAssertIdentical(window.hitTest(CGPoint(x: 50, y: 50), with: nil), child)
        XCTAssertIdentical(window.hitTest(CGPoint(x: 5, y: 5), with: nil), below)
        view.addGestureRecognizer(UITapGestureRecognizer())
        XCTAssertIdentical(window.hitTest(CGPoint(x: 5, y: 5), with: nil), view)
    }

    func testAccessibleReachesInsideAnEffectView() {
        let effect = UIVisualEffectView(effect: UIBlurEffect(style: .dark))
        effect.frame = CGRect(x: 0, y: 0, width: 100, height: 100)
        let icon = UIView(frame: effect.bounds)
        effect.contentView.addSubview(icon)
        _ = accessible(with: effect)
        XCTAssertIdentical(window.hitTest(CGPoint(x: 50, y: 50), with: nil), icon)
    }

    func testAccessibleLeavesActivationToATouch() {
        let view = accessible(with: UIView())
        XCTAssertFalse(view.accessibilityActivate())
    }

    func testSpinnerTurnsOnlyInAWindow() throws {
        let view = spinner()
        XCTAssertFalse(turns(view))
        window.addSubview(view)
        let turn = try XCTUnwrap(view.arc.animation(forKey: SpinnerView.turn))
        XCTAssertEqual(turn.duration, 0.9)
        XCTAssertEqual(turn.repeatCount, .infinity)
        view.removeFromSuperview()
        XCTAssertFalse(turns(view))
        window.addSubview(view)
        XCTAssertTrue(turns(view))
    }

    func testSpinnerStopsWhenItIsNotAnimating() {
        let view = spinner()
        window.addSubview(view)
        view.isAnimating = false
        XCTAssertFalse(turns(view))
        view.isAnimating = true
        XCTAssertTrue(turns(view))
    }

    func testSpinnerDrawsAQuarterOfTheRing() throws {
        let view = spinner()
        view.lineWidth = 2
        window.addSubview(view)
        view.layoutIfNeeded()
        let ring = try XCTUnwrap(view.track.path).boundingBoxOfPath
        XCTAssertEqual(ring.width, 12, accuracy: 0.01)
        XCTAssertEqual(ring.height, 12, accuracy: 0.01)
        let arc = try XCTUnwrap(view.arc.path).boundingBoxOfPath
        XCTAssertEqual(arc.width, 12 * sin(.pi / 4), accuracy: 0.01)
        XCTAssertEqual(arc.minY, 1, accuracy: 0.01)
    }

    func testRingFillsFromTheTopAndDropsItsMark() throws {
        let view = RingView(frame: CGRect(x: 0, y: 0, width: 14, height: 14))
        view.layoutIfNeeded()
        XCTAssertNil(view.arc.path)
        XCTAssertNil(view.dot.path)
        view.pct = 25
        view.mark = 50
        view.layoutIfNeeded()
        let arc = try XCTUnwrap(view.arc.path).boundingBoxOfPath
        XCTAssertEqual(arc.minX, 7, accuracy: 0.01)
        XCTAssertEqual(arc.minY, 1.5, accuracy: 0.01)
        XCTAssertEqual(arc.maxX, 12.5, accuracy: 0.01)
        XCTAssertEqual(arc.maxY, 7, accuracy: 0.01)
        let dot = try XCTUnwrap(view.dot.path).boundingBoxOfPath
        XCTAssertEqual(dot.midX, 7, accuracy: 0.01)
        XCTAssertEqual(dot.maxY, 14, accuracy: 0.01)
        view.mark = nil
        view.layoutIfNeeded()
        XCTAssertNil(view.dot.path)
    }

    func testDotsMoveOnlyWhenActiveInAWindow() throws {
        let view = DotsView(frame: CGRect(x: 0, y: 0, width: 26, height: 20))
        let dots = try XCTUnwrap(view.ring.sublayers) + XCTUnwrap(view.square.sublayers)
        XCTAssertEqual(dots.count, 7)
        let moving = { dots.filter { $0.animation(forKey: DotsView.loop) != nil }.count }
        view.isActive = true
        XCTAssertEqual(moving(), 0)
        window.addSubview(view)
        XCTAssertEqual(moving(), 7)
        view.isSquare = true
        XCTAssertNotNil(view.square.animation(forKey: DotsView.swap))
        XCTAssertEqual(view.square.value(forKeyPath: "transform.scale") as? CGFloat, 1)
        view.isActive = false
        XCTAssertEqual(moving(), 0)
        XCTAssertNil(view.square.animation(forKey: DotsView.swap))
        view.isSquare = false
        XCTAssertNil(view.ring.animation(forKey: DotsView.swap))
        XCTAssertEqual(view.ring.value(forKeyPath: "transform.scale") as? CGFloat, 1)
        view.isActive = true
        view.removeFromSuperview()
        XCTAssertEqual(moving(), 0)
    }

    func testPasteButtonHandsOverTheTextOnce() throws {
        let view = PasteButtonView(frame: CGRect(x: 0, y: 0, width: 200, height: 52))
        window.addSubview(view)
        view.layoutIfNeeded()
        let control = try XCTUnwrap(view.control)
        XCTAssertEqual(control.frame, view.bounds)
        XCTAssertIdentical(control.target, view)
        let pasted = expectation(description: "pasted")
        var texts: [String] = []
        view.onPaste = { text in
            texts.append(text)
            pasted.fulfill()
        }
        view.paste(itemProviders: [NSItemProvider(object: UIImage()), NSItemProvider(object: "code#state" as NSString)])
        wait(for: [pasted], timeout: 5)
        XCTAssertEqual(texts, ["code#state"])
    }

    func testPasteButtonTakesNewColorsAndTurnsOff() throws {
        let view = PasteButtonView(frame: CGRect(x: 0, y: 0, width: 200, height: 52))
        window.addSubview(view)
        view.layoutIfNeeded()
        view.fill = .red
        view.layoutIfNeeded()
        XCTAssertEqual(view.subviews.count, 1)
        XCTAssertEqual(try XCTUnwrap(view.control).configuration.baseBackgroundColor, .red)
        view.isOff = true
        XCTAssertNil(window.hitTest(CGPoint(x: 100, y: 26), with: nil).flatMap { $0.isDescendant(of: view) ? $0 : nil })
    }

    func testWaveMovesOnlyInAWindow() {
        let view = WaveView(frame: CGRect(x: 0, y: 0, width: 200, height: 60))
        XCTAssertNil(view.link)
        window.addSubview(view)
        XCTAssertNotNil(view.link)
        view.removeFromSuperview()
        XCTAssertNil(view.link)
    }

    func testWaveGrowsWithTheLevelAndStaysInside() throws {
        let view = WaveView(frame: CGRect(x: 0, y: 0, width: 200, height: 60))
        view.layoutIfNeeded()
        let front = try XCTUnwrap(view.layers.last)
        let quiet = try XCTUnwrap(front.path).boundingBoxOfPath
        XCTAssertEqual(quiet.width, 200, accuracy: 0.01)
        XCTAssertLessThan(quiet.height, 6)
        view.level = 1
        for _ in 0..<30 { view.advance(by: 1 / 60) }
        let loud = try XCTUnwrap(front.path).boundingBoxOfPath
        XCTAssertGreaterThan(loud.height, 35)
        XCTAssertGreaterThanOrEqual(loud.minY, 0)
        XCTAssertLessThanOrEqual(loud.maxY, 60)
    }
}
