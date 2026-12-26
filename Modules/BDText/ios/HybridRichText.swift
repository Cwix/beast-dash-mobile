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

  var selectable = false {
    didSet { view.selectsText = selectable }
  }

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
    let paragraph = NSMutableParagraphStyle()
    if let lineHeight {
      guard lineHeight.isFinite && lineHeight > 0 else {
        throw RuntimeError("lineHeight must be a positive, finite number.")
      }
      paragraph.minimumLineHeight = lineHeight
      paragraph.maximumLineHeight = lineHeight
    }
    let textColor = try UIColor(rgba: color)
    let isCodeBlock = runs.allSatisfy { $0.code == true }
    let content = NSMutableAttributedString()
    for run in runs {
      var attributes: [NSAttributedString.Key: Any] = [
        .font: font(for: run, inline: !isCodeBlock),
        .foregroundColor: textColor,
        .paragraphStyle: paragraph,
      ]
      if run.strike == true {
        attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue
      }
      if run.code == true && !isCodeBlock {
        attributes[.backgroundColor] = UIColor(rgba: UInt32(0x78787829))
      }
      if let link = run.link {
        attributes[.link] = link
      }
      content.append(NSAttributedString(string: run.text, attributes: attributes))
    }
    view.attributedText = content
    layoutNode.markDirty()
    needsTextUpdate = false
  }

  private func font(for run: RichTextRun, inline: Bool) -> UIFont {
    let weight: UIFont.Weight = run.bold == true ? .semibold : .regular
    let base = run.code == true
      ? UIFont.monospacedSystemFont(ofSize: inline ? size * 0.9 : size, weight: weight)
      : UIFont.systemFont(ofSize: size, weight: weight)
    guard run.italic == true else { return base }
    let traits = base.fontDescriptor.symbolicTraits.union(.traitItalic)
    guard let descriptor = base.fontDescriptor.withSymbolicTraits(traits) else { return base }
    return UIFont(descriptor: descriptor, size: 0)
  }
}
