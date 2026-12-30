import UIKit

final class PasteButtonView: UIView {
  var onPaste: (String) -> Void = { _ in }
  var fill = UIColor.white { didSet { if fill != oldValue { setNeedsControl() } } }
  var ink = UIColor.black { didSet { if ink != oldValue { setNeedsControl() } } }

  var isOff = false {
    didSet {
      isUserInteractionEnabled = !isOff
      alpha = isOff ? 0.4 : 1
    }
  }

  private(set) var control: UIPasteControl?

  override init(frame: CGRect) {
    super.init(frame: frame)
    pasteConfiguration = UIPasteConfiguration(forAccepting: String.self)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError() }

  private func setNeedsControl() {
    control?.removeFromSuperview()
    control = nil
    setNeedsLayout()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let control = control ?? makeControl()
    control.frame = bounds
  }

  private func makeControl() -> UIPasteControl {
    let configuration = UIPasteControl.Configuration()
    configuration.displayMode = .iconAndLabel
    configuration.cornerStyle = .capsule
    configuration.baseBackgroundColor = fill
    configuration.baseForegroundColor = ink
    let made = UIPasteControl(configuration: configuration)
    made.target = self
    addSubview(made)
    control = made
    return made
  }

  override func paste(itemProviders: [NSItemProvider]) {
    guard let provider = itemProviders.first(where: { $0.canLoadObject(ofClass: String.self) }) else { return }
    _ = provider.loadObject(ofClass: String.self) { [weak self] text, _ in
      guard let text else { return }
      DispatchQueue.main.async { self?.onPaste(text) }
    }
  }
}
