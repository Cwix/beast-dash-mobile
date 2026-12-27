internal import NitroLayout
internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridWave: HybridWaveSpec {
  typealias AllowedChildrenType = Never

  let view: WaveView
  let layoutNode: LayoutNode
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  override init() throws {
    view = WaveView()
    layoutNode = LayoutNode(measure: { width, widthMode, height, heightMode in
      NLSize(width: widthMode == NLMeasureUndefined ? 0 : width, height: heightMode == NLMeasureExactly ? height : 0)
    })
    try super.init()
  }

  private var needsColorUpdate = true

  var color: Double = 0x000000ff { didSet { needsColorUpdate = true } }

  var level: Double = 0 {
    didSet { view.level = level }
  }

  func afterUpdate() throws {
    guard needsColorUpdate else { return }
    view.color = try UIColor(rgba: color)
    needsColorUpdate = false
  }
}
