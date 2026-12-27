internal import NitroModules
internal import NitroModulesCxx
internal import NitroUIErrorReporting
internal import UIKit

final class RichTextView: UITextView, UITextViewDelegate {
  static let written = NSAttributedString.Key("bdWrittenLink")

  var onLink: (any Callback<(String), Void>)?
  var selectsText = false

  init() {
    let storage = NSTextStorage()
    let manager = NSLayoutManager()
    let container = NSTextContainer(size: CGSize(width: 0, height: CGFloat.greatestFiniteMagnitude))
    container.widthTracksTextView = true
    container.lineFragmentPadding = 0
    manager.addTextContainer(container)
    storage.addLayoutManager(manager)
    super.init(frame: .zero, textContainer: container)
    backgroundColor = .clear
    isEditable = false
    isScrollEnabled = false
    textContainerInset = .zero
    contentInsetAdjustmentBehavior = .never
    textDragInteraction?.isEnabled = false
    delegate = self
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  func textSize(fitting width: CGFloat) -> CGSize {
    let insets = textContainerInset
    let available = CGSize(width: width + insets.left + insets.right, height: CGFloat.greatestFiniteMagnitude)
    let fitted = sizeThatFits(available)
    return CGSize(width: fitted.width - insets.left - insets.right,
                  height: fitted.height - insets.top - insets.bottom)
  }

  override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
    guard super.point(inside: point, with: event) else { return false }
    return selectsText || link(at: point) != nil
  }

  private func link(at point: CGPoint) -> Any? {
    guard textStorage.length > 0 else { return nil }
    let location = CGPoint(x: point.x - textContainerInset.left, y: point.y - textContainerInset.top)
    let glyph = layoutManager.glyphIndex(for: location, in: textContainer)
    let line = layoutManager.lineFragmentUsedRect(forGlyphAt: glyph, effectiveRange: nil)
    guard line.contains(location) else { return nil }
    let index = layoutManager.characterIndexForGlyph(at: glyph)
    return textStorage.attribute(.link, at: index, effectiveRange: nil)
  }

  @available(iOS 17.0, *)
  func textView(_ textView: UITextView, primaryActionFor textItem: UITextItem, defaultAction: UIAction) -> UIAction? {
    guard case .link = textItem.content,
          let link = textStorage.attribute(Self.written, at: textItem.range.location, effectiveRange: nil) as? String
    else { return defaultAction }
    return UIAction { [weak self] _ in
      do {
        try self?.onLink?.callSync(link)
      } catch {
        UncaughtErrorReporter.report(.uiCallback, error)
      }
    }
  }

  @available(iOS 17.0, *)
  func textView(_ textView: UITextView, menuConfigurationFor textItem: UITextItem, defaultMenu: UIMenu) -> UITextItem.MenuConfiguration? {
    nil
  }
}
