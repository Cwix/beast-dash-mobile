internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridPasteButton: HybridPasteButtonSpec {
  typealias AllowedChildrenType = Never

  let view = PasteButtonView()
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  var title = ""
  var fill: Double = 0xffffffff
  var ink: Double = 0x000000ff

  var disabled = false {
    didSet { view.isOff = disabled }
  }

  var onPaste: (any Callback<(String), Void>)? {
    didSet { view.onPaste = { [onPaste] text in onPaste?.callAndForget(text) } }
  }

  func afterUpdate() throws {
    view.fill = try UIColor(rgba: fill)
    view.ink = try UIColor(rgba: ink)
  }
}
