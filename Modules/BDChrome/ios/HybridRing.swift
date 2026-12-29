internal import NitroLayout
internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridRing: HybridRingSpec {
  typealias AllowedChildrenType = Never

  let view: RingView
  let layoutNode: LayoutNode
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  override init() throws {
    view = RingView()
    layoutNode = LayoutNode(measure: { width, widthMode, height, heightMode in
      NLSize(width: widthMode == NLMeasureExactly ? width : 0, height: heightMode == NLMeasureExactly ? height : 0)
    })
    try super.init()
  }

  private var needsColorUpdate = true

  var color: Double = 0x000000ff { didSet { needsColorUpdate = true } }
  var trackColor: Double = 0x000000ff { didSet { needsColorUpdate = true } }
  var markColor: Double = 0x000000ff { didSet { needsColorUpdate = true } }

  var pct: Double = 0 {
    didSet { view.pct = pct }
  }

  var mark: Double? {
    didSet { view.mark = mark }
  }

  func afterUpdate() throws {
    guard needsColorUpdate else { return }
    view.color = try UIColor(rgba: color)
    view.trackColor = try UIColor(rgba: trackColor)
    view.markColor = try UIColor(rgba: markColor)
    needsColorUpdate = false
  }
}
