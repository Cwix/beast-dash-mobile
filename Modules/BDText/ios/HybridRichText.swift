internal import NitroLayout
internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridRichText: HybridRichTextSpec {
  typealias AllowedChildrenType = Never

  let view: RichTextView
  let layoutNode: LayoutNode
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  override init() throws {
    let textView = RichTextView()
    view = textView
    layoutNode = LayoutNode(measure: { width, widthMode, height, heightMode in
      let available = widthMode == NLMeasureUndefined ? CGFloat.greatestFiniteMagnitude : CGFloat(width)
      let fitted = textView.textSize(fitting: available)
      var measuredWidth = Float(fitted.width)
      var measuredHeight = Float(fitted.height)
      if widthMode == NLMeasureExactly {
        measuredWidth = width
      } else if widthMode == NLMeasureAtMost {
        measuredWidth = min(measuredWidth, width)
      }
      if heightMode == NLMeasureExactly {
        measuredHeight = height
      } else if heightMode == NLMeasureAtMost {
        measuredHeight = min(measuredHeight, height)
      }
      return NLSize(width: measuredWidth, height: measuredHeight)
    })
    try super.init()
  }

  private var needsTextUpdate = true

  var runs: [RichTextRun] = [] { didSet { needsTextUpdate = true } }
  var size: Double = 17 { didSet { needsTextUpdate = true } }
  var lineHeight: Double? { didSet { needsTextUpdate = true } }
  var color: Double = 0x000000ff { didSet { needsTextUpdate = true } }
  var codeColor: Double? { didSet { needsTextUpdate = true } }
  var codeSize: Double? { didSet { needsTextUpdate = true } }
  var linkColor: Double? { didSet { needsTextUpdate = true } }

  var onLink: (any Callback<(String), Void>)? {
    didSet { view.onLink = onLink }
  }

  func setFrame(frame: Frame) throws {
    view.textContainerInset = layoutNode.contentInsets
    view.bounds.size = CGSize(width: frame.width, height: frame.height)
    view.center = CGPoint(x: frame.x + frame.width / 2, y: frame.y + frame.height / 2)
  }

  func afterUpdate() throws {
    guard needsTextUpdate else { return }
    guard size.isFinite && size > 0 else {
      throw RuntimeError("size must be a positive, finite number.")
    }
    if let codeSize {
      guard codeSize.isFinite && codeSize > 0 else {
        throw RuntimeError("codeSize must be a positive, finite number.")
      }
    }
    let paragraph = NSMutableParagraphStyle()
    if let lineHeight {
      guard lineHeight.isFinite && lineHeight > 0 else {
        throw RuntimeError("lineHeight must be a positive, finite number.")
      }
      paragraph.minimumLineHeight = lineHeight
      paragraph.maximumLineHeight = lineHeight
    }
    let textColor = try UIColor(rgba: color)
    let codeTextColor = try codeColor.map(UIColor.init(rgba:)) ?? textColor
    view.linkTextAttributes = try linkColor.map { [.foregroundColor: try UIColor(rgba: $0)] }
    let isCodeBlock = runs.allSatisfy { $0.code == true }
    let codeFontSize = codeSize ?? (isCodeBlock ? size : size * 0.9)
    let content = NSMutableAttributedString()
    for (index, run) in runs.enumerated() {
      let runFont = font(for: run, codeSize: codeFontSize)
      var attributes: [NSAttributedString.Key: Any] = [
        .font: runFont,
        .foregroundColor: run.code == true ? codeTextColor : textColor,
        .paragraphStyle: paragraph,
      ]
      if let link = run.link {
        attributes[.link] = URL(string: "bd-link:\(index)")
        attributes[RichTextView.written] = link
      }
      if let icon = run.icon {
        let mark = NSMutableAttributedString(attachment: try attachment(for: icon, beside: runFont))
        mark.append(NSAttributedString(string: "\u{2060}"))
        mark.addAttributes(attributes, range: NSRange(location: 0, length: mark.length))
        content.append(mark)
      }
      if let fill = run.fill {
        attributes[.backgroundColor] = try UIColor(rgba: fill)
      }
      if run.strike == true {
        attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue
      }
      content.append(NSAttributedString(string: run.text, attributes: attributes))
    }
    view.attributedText = content
    layoutNode.markDirty()
    needsTextUpdate = false
  }

  func linkAt(x: Double, y: Double) throws -> String? {
    return view.writtenLink(at: CGPoint(x: x, y: y))
  }

  private func attachment(for icon: RichTextIcon, beside font: UIFont) throws -> NSTextAttachment {
    let side = (size * 0.95).rounded()
    let box = CGRect(x: 0, y: 0, width: side, height: side)
    let canvas = CGSize(width: side + (size * 0.25).rounded(), height: side)
    let image = (icon.image as? any NativeImage)?.uiImage
    let tint = try icon.color.map(UIColor.init(rgba:))
    let mark = NSTextAttachment()
    mark.image = UIGraphicsImageRenderer(size: canvas).image { _ in
      if let tint {
        image?.withTintColor(tint, renderingMode: .alwaysOriginal).draw(in: box)
      } else {
        UIBezierPath(roundedRect: box, cornerRadius: side * 0.2).addClip()
        image?.draw(in: box)
      }
    }
    mark.bounds = CGRect(origin: CGPoint(x: 0, y: (font.capHeight - side) / 2), size: canvas)
    return mark
  }

  private func font(for run: RichTextRun, codeSize: Double) -> UIFont {
    let weight: UIFont.Weight = run.bold == true ? .semibold : .regular
    let base = run.code == true
      ? UIFont.monospacedSystemFont(ofSize: codeSize, weight: weight)
      : UIFont.systemFont(ofSize: size, weight: weight)
    guard run.italic == true else { return base }
    let traits = base.fontDescriptor.symbolicTraits.union(.traitItalic)
    guard let descriptor = base.fontDescriptor.withSymbolicTraits(traits) else { return base }
    return UIFont(descriptor: descriptor, size: 0)
  }
}
