// Adapted from T3 Code, see LICENSE-T3CODE.
internal import UIKit

final class PicturePage: UIView, UIScrollViewDelegate {
  let scroll = UIScrollView()
  let imageView = UIImageView()
  private let spinner = UIActivityIndicatorView(style: .large)
  private let failure = UIStackView()
  private var spinnerDelay: DispatchWorkItem?
  private var laidOutSize = CGSize.zero
  private(set) var isFull = false
  var onRetry: (() -> Void)?

  override init(frame: CGRect) {
    super.init(frame: frame)
    scroll.delegate = self
    scroll.showsVerticalScrollIndicator = false
    scroll.showsHorizontalScrollIndicator = false
    scroll.contentInsetAdjustmentBehavior = .never
    scroll.decelerationRate = .fast
    scroll.alwaysBounceVertical = false
    scroll.alwaysBounceHorizontal = false
    scroll.bouncesZoom = true
    addSubview(scroll)
    imageView.contentMode = .scaleAspectFill
    imageView.clipsToBounds = true
    imageView.isAccessibilityElement = true
    imageView.accessibilityTraits = .image
    scroll.addSubview(imageView)
    spinner.color = .white
    spinner.hidesWhenStopped = true
    addSubview(spinner)
    configureFailure()
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  private func configureFailure() {
    let icon = UIImageView(image: UIImage(systemName: "exclamationmark.triangle"))
    icon.tintColor = UIColor(white: 1, alpha: 0.8)
    icon.preferredSymbolConfiguration = UIImage.SymbolConfiguration(pointSize: 28, weight: .regular)
    let label = UILabel()
    label.text = "Couldn't load the image"
    label.textColor = UIColor(white: 1, alpha: 0.8)
    label.font = .preferredFont(forTextStyle: .subheadline)
    label.adjustsFontForContentSizeCategory = true
    label.textAlignment = .center
    label.numberOfLines = 0
    var configuration = UIButton.Configuration.gray()
    configuration.title = "Try again"
    configuration.cornerStyle = .capsule
    configuration.baseForegroundColor = .white
    configuration.baseBackgroundColor = UIColor(white: 1, alpha: 0.18)
    let retry = UIButton(configuration: configuration, primaryAction: UIAction { [weak self] _ in self?.onRetry?() })
    failure.axis = .vertical
    failure.alignment = .center
    failure.spacing = 12
    failure.isHidden = true
    for view in [icon, label, retry] { failure.addArrangedSubview(view) }
    addSubview(failure)
  }

  var image: UIImage? { imageView.image }

  func setImage(_ image: UIImage, full: Bool) {
    guard full || !isFull else { return }
    let previous = imageView.image?.size
    imageView.image = image
    isFull = full
    if full { stopLoading() }
    failure.isHidden = true
    let ratio = { (size: CGSize) in size.width / max(size.height, 1) }
    if previous == nil || abs(ratio(previous ?? .zero) - ratio(image.size)) > 0.01 { laidOutSize = .zero }
    setNeedsLayout()
  }

  func release(to placeholder: UIImage?) {
    guard isFull else { return }
    isFull = false
    imageView.image = placeholder
    laidOutSize = .zero
    setNeedsLayout()
  }

  func setLoading() {
    failure.isHidden = true
    imageView.alpha = 1
    guard imageView.image == nil, spinnerDelay == nil else { return }
    let work = DispatchWorkItem { [weak self] in self?.spinner.startAnimating() }
    spinnerDelay = work
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25, execute: work)
  }

  func setFailed() {
    stopLoading()
    guard !isFull else { return }
    failure.isHidden = false
    imageView.alpha = imageView.image == nil ? 1 : 0.35
  }

  private func stopLoading() {
    spinnerDelay?.cancel()
    spinnerDelay = nil
    spinner.stopAnimating()
    imageView.alpha = 1
  }

  var isZoomed: Bool { scroll.zoomScale > scroll.minimumZoomScale + 0.01 }

  func resetZoom(animated: Bool) { scroll.setZoomScale(scroll.minimumZoomScale, animated: animated) }

  override func layoutSubviews() {
    super.layoutSubviews()
    scroll.frame = bounds
    spinner.center = CGPoint(x: bounds.midX, y: bounds.midY)
    let width = min(bounds.width - 48, 320)
    let height = failure.systemLayoutSizeFitting(
      CGSize(width: width, height: 0), withHorizontalFittingPriority: .required, verticalFittingPriority: .fittingSizeLevel
    ).height
    failure.frame = CGRect(x: (bounds.width - width) / 2, y: (bounds.height - height) / 2, width: width, height: height)
    guard bounds.size != laidOutSize, let size = imageView.image?.size, size.width > 0, size.height > 0 else { return }
    laidOutSize = bounds.size
    let fit = min(bounds.width / size.width, bounds.height / size.height)
    scroll.minimumZoomScale = 1
    scroll.zoomScale = 1
    imageView.transform = .identity
    imageView.frame = CGRect(x: 0, y: 0, width: size.width * fit, height: size.height * fit)
    scroll.contentSize = imageView.frame.size
    let fill = max(bounds.width / imageView.frame.width, bounds.height / imageView.frame.height)
    let pixels = 1 / fit / (window?.screen.scale ?? 2)
    scroll.maximumZoomScale = max(4, fill * 1.5, pixels)
    centerImage()
  }

  func fittedFrame(in view: UIView) -> CGRect {
    layoutIfNeeded()
    return imageView.convert(imageView.bounds, to: view)
  }

  func viewForZooming(in scrollView: UIScrollView) -> UIView? { imageView }

  func scrollViewDidZoom(_ scrollView: UIScrollView) { centerImage() }

  private func centerImage() {
    let content = scroll.contentSize
    imageView.center = CGPoint(
      x: max(content.width, scroll.bounds.width) / 2, y: max(content.height, scroll.bounds.height) / 2)
  }

  func toggleZoom(at point: CGPoint) {
    if isZoomed {
      resetZoom(animated: true)
      return
    }
    guard imageView.image != nil else { return }
    let location = convert(point, to: imageView)
    let fill = max(scroll.bounds.width / imageView.bounds.width, scroll.bounds.height / imageView.bounds.height)
    let scale = min(scroll.maximumZoomScale, fill > 1.2 ? fill : 2.5)
    let width = scroll.bounds.width / scale
    let height = scroll.bounds.height / scale
    scroll.zoom(to: CGRect(x: location.x - width / 2, y: location.y - height / 2, width: width, height: height), animated: true)
  }
}
