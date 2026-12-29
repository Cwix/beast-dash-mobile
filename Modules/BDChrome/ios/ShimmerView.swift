import UIKit

final class ShimmerView: UIView {
  static let sweep = "sweep"
  static let fade = "fade"
  static let bandWidth: CGFloat = 72

  let band = CAGradientLayer()

  var isActive = false { didSet { updateAnimation() } }
  var isPulse = false { didSet { setNeedsLayout() } }

  override init(frame: CGRect) {
    super.init(frame: frame)
    band.startPoint = CGPoint(x: 0, y: 0.5)
    band.endPoint = CGPoint(x: 1, y: 0.5)
    band.colors = [UIColor.clear.cgColor, UIColor.white.cgColor, UIColor.clear.cgColor]
    NotificationCenter.default.addObserver(self, selector: #selector(updateAnimation), name: UIAccessibility.reduceMotionStatusDidChangeNotification, object: nil)
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let frame = CGRect(x: -Self.bandWidth, y: 0, width: Self.bandWidth, height: bounds.height)
    if !isPulse { subviews.last?.layer.mask = band }
    guard band.frame != frame else { return updateAnimation() }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    band.frame = frame
    CATransaction.commit()
    band.removeAnimation(forKey: Self.sweep)
    updateAnimation()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    updateAnimation()
  }

  @objc private func updateAnimation() {
    let isRunning = isActive && window != nil && !UIAccessibility.isReduceMotionEnabled
    if isRunning && !isPulse {
      if band.animation(forKey: Self.sweep) == nil {
        let end = bounds.width + Self.bandWidth / 2
        let animation = CAKeyframeAnimation(keyPath: "position.x")
        animation.values = [-Self.bandWidth / 2, end, end]
        animation.keyTimes = [0, 0.6, 1]
        animation.duration = 2.4
        animation.repeatCount = .infinity
        animation.isRemovedOnCompletion = false
        band.add(animation, forKey: Self.sweep)
      }
    } else {
      band.removeAnimation(forKey: Self.sweep)
    }
    if isRunning && isPulse {
      if layer.animation(forKey: Self.fade) == nil {
        let animation = CABasicAnimation(keyPath: "opacity")
        animation.fromValue = 1
        animation.toValue = 0.4
        animation.duration = 1.1
        animation.autoreverses = true
        animation.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
        animation.repeatCount = .infinity
        animation.isRemovedOnCompletion = false
        layer.add(animation, forKey: Self.fade)
      }
    } else {
      layer.removeAnimation(forKey: Self.fade)
    }
  }
}
