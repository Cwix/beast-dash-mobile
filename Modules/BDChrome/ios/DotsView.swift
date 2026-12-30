import UIKit

final class DotsView: UIView {
  static let loop = "loop"
  static let swap = "swap"
  private static let size: CGFloat = 5
  private static let turn = 1.65
  private static let ringPeriod = turn * 5 / 3
  private static let squarePeriod = 1.234
  private static let samples = 56
  private static let half: [CGPoint] = [CGPoint(x: -10, y: -10), CGPoint(x: -9, y: -8), CGPoint(x: -8, y: -5.6), CGPoint(x: -6.2, y: -1.3), CGPoint(x: -3, y: 5), CGPoint(x: 1, y: 10.4), CGPoint(x: 4.4, y: 12), CGPoint(x: 6.4, y: 12), CGPoint(x: 8.2, y: 11.3), CGPoint(x: 9.3, y: 10.5), CGPoint(x: 10, y: 10)]
  private static let at = [0, 0.11, 0.22, 0.32, 0.43, 0.54, 0.65, 0.7, 0.81, 0.92, 1]
  private static let pairs: [(side: CGFloat, first: Bool)] = [(1, true), (-1, true), (1, false), (-1, false)]

  let ring = CALayer()
  let square = CALayer()

  var color = UIColor.black { didSet { paint() } }
  var isActive = false { didSet { updateAnimation() } }
  var isSquare = false {
    didSet {
      guard isSquare != oldValue else { return }
      show(ring, !isSquare)
      show(square, isSquare)
    }
  }

  private var isRunning: Bool { isActive && window != nil && !UIAccessibility.isReduceMotionEnabled }

  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    for (shape, count) in [(ring, 3), (square, Self.pairs.count)] {
      for index in 0..<count {
        let dot = CALayer()
        dot.bounds = CGRect(x: 0, y: 0, width: Self.size, height: Self.size)
        dot.cornerRadius = Self.size / 2
        if shape === ring {
          let start = Self.ringFrame(index, 0)
          dot.position = start.point
          dot.setValue(start.scale, forKeyPath: "transform.scale")
        } else {
          dot.position = Self.squarePath(Self.pairs[index])[0].point
        }
        shape.addSublayer(dot)
      }
      layer.addSublayer(shape)
    }
    square.setValue(0, forKeyPath: "transform.scale")
    NotificationCenter.default.addObserver(self, selector: #selector(updateAnimation), name: UIAccessibility.reduceMotionStatusDidChangeNotification, object: nil)
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    ring.position = CGPoint(x: bounds.midX, y: bounds.midY)
    square.position = ring.position
    CATransaction.commit()
    updateAnimation()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    updateAnimation()
  }

  private static func ringFrame(_ index: Int, _ time: Double) -> (point: CGPoint, scale: CGFloat) {
    let angle = 2 * Double.pi * (time / turn + Double(index) / 3 + 1.0 / 12)
    let tilt = sin(2 * Double.pi * time / ringPeriod)
    return (CGPoint(x: -9 * cos(angle), y: 5.2 * tilt * sin(angle)), CGFloat(1 + 0.28 * sin(angle)))
  }

  private static func squarePath(_ pair: (side: CGFloat, first: Bool)) -> [(offset: Double, point: CGPoint)] {
    let path = zip(half, at).map { point, at in
      (offset: (at + (pair.first ? 0 : 1)) / 2, point: CGPoint(x: point.x * pair.side * 0.62, y: point.y * pair.side * (pair.first ? 0.62 : -0.62)))
    }
    return pair.first ? path + [(offset: 1, point: path[path.count - 1].point)] : [(offset: 0, point: path[0].point)] + path
  }

  private func paint() {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    for dot in (ring.sublayers ?? []) + (square.sublayers ?? []) {
      dot.backgroundColor = color.cgColor
    }
    CATransaction.commit()
  }

  private func show(_ shape: CALayer, _ shown: Bool) {
    let from = (shape.presentation() ?? shape).value(forKeyPath: "transform.scale")
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    shape.setValue(shown ? 1 : 0, forKeyPath: "transform.scale")
    CATransaction.commit()
    shape.removeAnimation(forKey: Self.swap)
    guard isRunning else { return }
    let animation = CABasicAnimation(keyPath: "transform.scale")
    animation.fromValue = from
    animation.toValue = shown ? 1 : 0
    animation.duration = shown ? 0.4 : 0.3
    animation.beginTime = shown ? shape.convertTime(CACurrentMediaTime(), from: nil) + 0.3 : 0
    animation.fillMode = .backwards
    animation.timingFunction = shown ? CAMediaTimingFunction(controlPoints: 0.2, 0.9, 0.3, 1.1) : CAMediaTimingFunction(controlPoints: 0.5, 0, 0.8, 0.4)
    shape.add(animation, forKey: Self.swap)
  }

  @objc private func updateAnimation() {
    let dots = (ring.sublayers ?? []) + (square.sublayers ?? [])
    guard isRunning else {
      for dot in dots { dot.removeAnimation(forKey: Self.loop) }
      ring.removeAnimation(forKey: Self.swap)
      square.removeAnimation(forKey: Self.swap)
      return
    }
    for (index, dot) in (ring.sublayers ?? []).enumerated() where dot.animation(forKey: Self.loop) == nil {
      let frames = (0...Self.samples).map { Self.ringFrame(index, Self.ringPeriod * Double($0) / Double(Self.samples)) }
      let move = CAKeyframeAnimation(keyPath: "position")
      move.values = frames.map { NSValue(cgPoint: $0.point) }
      let grow = CAKeyframeAnimation(keyPath: "transform.scale")
      grow.values = frames.map { $0.scale }
      let group = CAAnimationGroup()
      move.duration = Self.ringPeriod
      grow.duration = Self.ringPeriod
      group.animations = [move, grow]
      start(group, Self.ringPeriod, on: dot)
    }
    for (pair, dot) in zip(Self.pairs, square.sublayers ?? []) where dot.animation(forKey: Self.loop) == nil {
      let path = Self.squarePath(pair)
      let move = CAKeyframeAnimation(keyPath: "position")
      move.values = path.map { NSValue(cgPoint: $0.point) }
      move.keyTimes = path.map { NSNumber(value: $0.offset) }
      start(move, Self.squarePeriod, on: dot)
    }
  }

  private func start(_ animation: CAAnimation, _ period: Double, on dot: CALayer) {
    animation.duration = period
    animation.beginTime = 1
    animation.repeatCount = .infinity
    animation.isRemovedOnCompletion = false
    dot.add(animation, forKey: Self.loop)
  }
}
