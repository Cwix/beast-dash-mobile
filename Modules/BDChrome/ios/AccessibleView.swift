import UIKit

final class AccessibleView: UIView {
  var isSilent = false {
    didSet {
      isAccessibilityElement = !isSilent
      accessibilityElementsHidden = isSilent
    }
  }

  override init(frame: CGRect) {
    super.init(frame: frame)
    isAccessibilityElement = true
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    let hit = super.hitTest(point, with: event)
    return hit === self && gestureRecognizers?.isEmpty != false ? nil : hit
  }
}
