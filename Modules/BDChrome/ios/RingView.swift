import UIKit

final class RingView: UIView {
  private static let lineWidth: CGFloat = 2
  private static let markSize: CGFloat = 3

  let track = CAShapeLayer()
  let arc = CAShapeLayer()
  let dot = CAShapeLayer()

  var color = UIColor.black { didSet { setNeedsLayout() } }
  var trackColor = UIColor.black { didSet { setNeedsLayout() } }
  var markColor = UIColor.black { didSet { setNeedsLayout() } }
  var pct = 0.0 { didSet { setNeedsLayout() } }
  var mark: Double? { didSet { setNeedsLayout() } }

  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    for ring in [track, arc] {
      ring.fillColor = nil
      ring.lineWidth = Self.lineWidth
      ring.lineCap = .round
    }
    [track, arc, dot].forEach(layer.addSublayer)
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let center = CGPoint(x: bounds.midX, y: bounds.midY)
    let radius = max(0, (min(bounds.width, bounds.height) - Self.markSize) / 2)
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    for shape in [track, arc, dot] {
      shape.frame = bounds
      shape.contentsScale = traitCollection.displayScale
    }
    track.strokeColor = trackColor.cgColor
    track.path = UIBezierPath(arcCenter: center, radius: radius, startAngle: 0, endAngle: 2 * .pi, clockwise: true).cgPath
    arc.strokeColor = color.cgColor
    arc.path = pct > 0 ? UIBezierPath(arcCenter: center, radius: radius, startAngle: angle(0), endAngle: angle(pct), clockwise: true).cgPath : nil
    dot.fillColor = markColor.cgColor
    dot.path = mark.map { mark in
      let point = CGPoint(x: center.x + radius * cos(angle(mark)), y: center.y + radius * sin(angle(mark)))
      return UIBezierPath(arcCenter: point, radius: Self.markSize / 2, startAngle: 0, endAngle: 2 * .pi, clockwise: true).cgPath
    }
    CATransaction.commit()
  }

  private func angle(_ pct: Double) -> CGFloat {
    (pct / 100 * 2 - 0.5) * .pi
  }
}
