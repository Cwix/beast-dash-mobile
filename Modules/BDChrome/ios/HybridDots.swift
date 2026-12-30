internal import NitroLayout
internal import NitroModules
internal import NitroUIRenderer
import UIKit

final class HybridDots: HybridDotsSpec {
  typealias AllowedChildrenType = Never

  let view: DotsView
  let layoutNode: LayoutNode
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  override init() throws {
    view = DotsView()
    layoutNode = LayoutNode(measure: { width, widthMode, height, heightMode in
      NLSize(width: widthMode == NLMeasureExactly ? width : 0, height: heightMode == NLMeasureExactly ? height : 0)
    })
    try super.init()
  }

  var color: Double = 0x000000ff
  var square = false
  var active = false

  func afterUpdate() throws {
    view.color = try UIColor(rgba: color)
    view.isActive = active
    view.isSquare = square
  }
}
