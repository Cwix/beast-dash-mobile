internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridShimmer: HybridShimmerSpec {
  typealias AllowedChildrenType = any View

  let view = ShimmerView()
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  var active = false {
    didSet { view.isActive = active }
  }

  var pulse = false {
    didSet { view.isPulse = pulse }
  }
}
