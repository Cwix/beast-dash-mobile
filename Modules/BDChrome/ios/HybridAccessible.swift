internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridAccessible: HybridAccessibleSpec {
  typealias AllowedChildrenType = any View

  let view = AccessibleView()
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  var label = "" {
    didSet { view.accessibilityLabel = label }
  }

  var role: AccessibleRole = .text { didSet { updateTraits() } }
  var disabled = false { didSet { updateTraits() } }
  var selected = false { didSet { updateTraits() } }

  var silent = false {
    didSet { view.isSilent = silent }
  }

  var ripple: Double?

  private func updateTraits() {
    var traits: UIAccessibilityTraits = switch role {
    case .button: .button
    case .header: .header
    case .image: .image
    case .text: .staticText
    }
    if disabled { traits.insert(.notEnabled) }
    if selected { traits.insert(.selected) }
    view.accessibilityTraits = traits
  }
}
