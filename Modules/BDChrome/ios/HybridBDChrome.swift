internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridBDChrome: HybridBDChromeSpec {
  static func haptic(kind: HapticKind) throws {
    switch kind {
    case .light: UIImpactFeedbackGenerator(style: .light).impactOccurred()
    case .medium: UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    case .success: UINotificationFeedbackGenerator().notificationOccurred(.success)
    case .warning: UINotificationFeedbackGenerator().notificationOccurred(.warning)
    }
  }

  static func osVersion() throws -> Double {
    return Double(ProcessInfo.processInfo.operatingSystemVersion.majorVersion)
  }

  static func reduceMotion() throws -> Bool {
    return UIAccessibility.isReduceMotionEnabled
  }

  static func reduceTransparency() throws -> Bool {
    return UIAccessibility.isReduceTransparencyEnabled || UIAccessibility.isDarkerSystemColorsEnabled
  }

  static func fontScale() throws -> Double {
    return UIFont.preferredFont(forTextStyle: .body).pointSize / 17
  }

  static func setSwipeBack(enabled: Bool) throws {
    let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
    for stack in windows.compactMap(\.rootViewController).flatMap(stacks) {
      stack.interactivePopGestureRecognizer?.isEnabled = enabled
      if #available(iOS 26.0, *) {
        stack.interactiveContentPopGestureRecognizer?.isEnabled = enabled
      }
    }
  }

  static func caretToEnd() throws {
    let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
    guard let input = focusedInput(in: windows) else { return }
    input.selectedTextRange = input.textRange(from: input.endOfDocument, to: input.endOfDocument)
  }

  static func finishComposing(input: any HybridViewSpec) throws {}

  static func setMasked(input: any HybridViewSpec, masked: Bool) throws {
    guard let field = input.view as? UITextField else { return }
    field.autocapitalizationType = .none
    field.autocorrectionType = .no
    field.spellCheckingType = .no
    field.smartQuotesType = .no
    field.smartDashesType = .no
    field.isSecureTextEntry = masked
  }

  private static func focusedInput(in views: [UIView]) -> UITextInput? {
    for view in views {
      if view.isFirstResponder { return view as? UITextInput }
      if let input = focusedInput(in: view.subviews) { return input }
    }
    return nil
  }

  private static func stacks(in controller: UIViewController) -> [UINavigationController] {
    let own = (controller as? UINavigationController).map { [$0] } ?? []
    return own + controller.children.flatMap(stacks)
  }
}
