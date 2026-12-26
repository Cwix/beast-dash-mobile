import UIKit

final class SpinnerView: UIView {
  static let turn = "turn"

  let track = CAShapeLayer()
  let arc = CAShapeLayer()

  var color = UIColor.black { didSet { setNeedsLayout() } }
  var size: CGFloat = 14
  var lineWidth: CGFloat = 2 { didSet { setNeedsLayout() } }
  var isAnimating = false { didSet { updateAnimation() } }

  override var intrinsicContentSize: CGSize { CGSize(width: size, height: size) }

  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    for ring in [track, arc] {
      ring.fillColor = nil
      layer.addSublayer(ring)
    }
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let center = CGPoint(x: bounds.midX, y: bounds.midY)
    let radius = max(0, (min(bounds.width, bounds.height) - lineWidth) / 2)
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    for ring in [track, arc] {
      ring.bounds = bounds
      ring.position = center
      ring.lineWidth = lineWidth
    }
    track.strokeColor = color.withAlphaComponent(color.cgColor.alpha * 0.25).cgColor
    track.path = UIBezierPath(arcCenter: center, radius: radius, startAngle: 0, endAngle: 2 * .pi, clockwise: true).cgPath
    arc.strokeColor = color.cgColor
    arc.path = UIBezierPath(arcCenter: center, radius: radius, startAngle: -.pi * 3 / 4, endAngle: -.pi / 4, clockwise: true).cgPath
    CATransaction.commit()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    updateAnimation()
  }

  private func updateAnimation() {
    guard isAnimating && window != nil else {
      arc.removeAnimation(forKey: Self.turn)
      return
    }
    guard arc.animation(forKey: Self.turn) == nil else { return }
    let animation = CABasicAnimation(keyPath: "transform.rotation.z")
    animation.fromValue = 0
    animation.toValue = 2 * Double.pi
    animation.duration = 0.9
    animation.repeatCount = .infinity
    animation.isRemovedOnCompletion = false
    arc.add(animation, forKey: Self.turn)
  }
}
