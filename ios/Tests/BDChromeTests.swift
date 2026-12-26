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
}
