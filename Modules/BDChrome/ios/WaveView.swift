import UIKit

final class WaveView: UIView {
  private struct Line {
    let turns: Double
    let speed: Double
    let gain: Double
    let opacity: Float
    let width: CGFloat
  }

  private static let lines = [
    Line(turns: 2.1, speed: -3.1, gain: 0.45, opacity: 0.28, width: 1.5),
    Line(turns: 3.4, speed: 4.3, gain: 0.7, opacity: 0.5, width: 1.5),
    Line(turns: 2.6, speed: 5.6, gain: 1, opacity: 1, width: 2.5),
  ]
  private static let rest = 0.07
  private static let step: CGFloat = 3

  let layers = lines.map { line in
    let layer = CAShapeLayer()
    layer.fillColor = nil
    layer.lineWidth = line.width
    layer.lineCap = .round
    layer.lineJoin = .round
    layer.opacity = line.opacity
    return layer
  }
  private(set) var link: CADisplayLink?
  private var time = 0.0
  private var shown = 0.0

  var level = 0.0
  var color = UIColor.black {
    didSet { for layer in layers { layer.strokeColor = color.cgColor } }
  }

  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    layers.forEach(layer.addSublayer)
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    draw()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    link?.invalidate()
    link = nil
    guard window != nil else { return }
    let next = CADisplayLink(target: self, selector: #selector(tick))
    next.add(to: .main, forMode: .common)
    link = next
  }

  @objc private func tick(_ link: CADisplayLink) {
    advance(by: min(0.1, link.targetTimestamp - link.timestamp))
  }

  func advance(by seconds: Double) {
    if !UIAccessibility.isReduceMotionEnabled { time += seconds }
    shown += (level - shown) * (1 - exp(-seconds * (level > shown ? 22 : 5)))
    draw()
  }

  private func draw() {
    guard bounds.width > 0 else { return }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    for (line, layer) in zip(Self.lines, layers) {
      let reach = (bounds.height - line.width) / 2 * line.gain * max(Self.rest, shown)
      let path = CGMutablePath()
      var x: CGFloat = 0
      while true {
        let part = x / bounds.width
        let edge = 1 - pow(2 * part - 1, 2)
        let y = bounds.midY + reach * edge * sin(2 * .pi * line.turns * part - time * line.speed)
        if x == 0 { path.move(to: CGPoint(x: x, y: y)) } else { path.addLine(to: CGPoint(x: x, y: y)) }
        if x >= bounds.width { break }
        x = min(bounds.width, x + Self.step)
      }
      layer.frame = bounds
      layer.path = path
    }
    CATransaction.commit()
  }
}
