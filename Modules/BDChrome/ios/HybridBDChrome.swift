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

  static func copiedFiles() throws -> any Promise<[CopiedFile]> {
    return .async { try await PastedFiles.fromClipboard() }
  }

  static func acceptPaste(input: any HybridViewSpec, onFiles: any Callback<[CopiedFile], Void>) throws {
    guard let field = input.view as? UITextView else { return }
    PasteTarget.attach(to: field) { provider in
      Task { onFiles.callAndForget([await PastedFiles.load(provider)]) }
    }
  }

  private static func focusedInput(in views: [UIView]) -> UITextInput? {
    for view in views {
      if view.isFirstResponder { return view as? UITextInput }
      if let input = focusedInput(in: view.subviews) { return input }
    }
    return nil
  }
}
