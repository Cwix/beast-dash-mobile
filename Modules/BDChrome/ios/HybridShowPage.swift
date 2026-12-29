internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridShowPage: HybridShowPageSpec {
  typealias AllowedChildrenType = Never

  let view = ShowPageView()
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  var html = "" {
    didSet { if html != oldValue { view.html = html } }
  }

  var onHeight: (any Callback<(Double), Void>)? {
    didSet { view.onHeight = { [onHeight] height in onHeight?.callAndForget(height) } }
  }

  var onGone: (any Callback<(), Void>)? {
    didSet { view.onGone = { [onGone] in onGone?.callAndForget() } }
  }
}
