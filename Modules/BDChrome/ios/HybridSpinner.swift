internal import NitroLayout
internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridSpinner: HybridSpinnerSpec {
  typealias AllowedChildrenType = Never

  let view: SpinnerView
  let layoutNode: LayoutNode
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  override init() throws {
    let spinner = SpinnerView()
    view = spinner
    layoutNode = LayoutNode(measure: { width, widthMode, height, heightMode in
      let size = Float(spinner.intrinsicContentSize.width)
      let measuredWidth = widthMode == NLMeasureExactly ? width : widthMode == NLMeasureAtMost ? min(size, width) : size
      let measuredHeight = heightMode == NLMeasureExactly ? height : heightMode == NLMeasureAtMost ? min(size, height) : size
      return NLSize(width: measuredWidth, height: measuredHeight)
    })
    try super.init()
  }

  private var needsColorUpdate = true

  var color: Double = 0x000000ff { didSet { needsColorUpdate = true } }

  var size: Double = 14 {
    didSet {
      view.size = size
      layoutNode.markDirty()
    }
  }

  var lineWidth: Double = 2 {
    didSet { view.lineWidth = lineWidth }
  }

  var animating = false {
    didSet { view.isAnimating = animating }
  }

  func afterUpdate() throws {
    guard needsColorUpdate else { return }
    view.color = try UIColor(rgba: color)
    needsColorUpdate = false
  }
}
