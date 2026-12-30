// Adapted from T3 Code, see LICENSE-T3CODE.
internal import AVFoundation
internal import Photos
internal import UIKit

final class PictureNavigation: UINavigationController {
  init(viewer: PictureViewer) {
    super.init(rootViewController: viewer)
    modalPresentationStyle = .overFullScreen
    modalPresentationCapturesStatusBarAppearance = true
    overrideUserInterfaceStyle = .dark
    view.backgroundColor = .clear
    if #unavailable(iOS 26.0) {
      let bar = UINavigationBarAppearance()
      bar.configureWithDefaultBackground()
      navigationBar.scrollEdgeAppearance = bar
      navigationBar.compactScrollEdgeAppearance = bar
      let tools = UIToolbarAppearance()
      tools.configureWithDefaultBackground()
      toolbar.scrollEdgeAppearance = tools
      toolbar.compactScrollEdgeAppearance = tools
    }
    setNavigationBarHidden(true, animated: false)
    setToolbarHidden(true, animated: false)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override var childForStatusBarHidden: UIViewController? { topViewController }
  override var childForStatusBarStyle: UIViewController? { topViewController }
  override var childForHomeIndicatorAutoHidden: UIViewController? { topViewController }
}

private final class NoRedirects: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }
}

final class PictureViewer: UIViewController, UIScrollViewDelegate, UIGestureRecognizerDelegate {
  static weak var current: PictureViewer?
  private static let pageGap: CGFloat = 20

  private let names: [String]
  private let links: [String?]
  private let captions: [String?]
  private let sources: [WeakView]
  private let requests: [URLRequest]
  private let session = URLSession(configuration: .ephemeral, delegate: NoRedirects(), delegateQueue: nil)
  private var placeholders: [UIImage?] = []
  private var originals: [Int: Data] = [:]
  private var asked: Set<Int> = []
  private var index: Int

  private let backdrop = UIView()
  private let pager = UIScrollView()
  private var pages: [PicturePage] = []
  private let titleLabel = UILabel()
  private let counterLabel = UILabel()
  private let captionLabel = UILabel()
  private let topShade = ShadeView([0.75, 0.6, 0], at: [0, 0.7, 1])
  private let bottomShade = ShadeView([0, 0.65, 0.8], at: [0, 0.25, 1])
  private lazy var dismissPan = UIPanGestureRecognizer(target: self, action: #selector(handleDismissPan(_:)))
  private var chromeHidden = false
  private var chromeHiddenBeforeDrag = false
  private var dragAnchor = CGPoint.zero
  private var transitioning = true
  private var closeRequested = false
  private var closing = false
  private var ended = false
  private var laidOutSize = CGSize.zero
  private var isLayingOut = false

  private lazy var saveItem = UIBarButtonItem(
    title: "Save to Photos", image: UIImage(systemName: "square.and.arrow.down"),
    primaryAction: UIAction { [weak self] _ in self?.save() })
  private lazy var copyItem = UIBarButtonItem(
    title: "Copy picture", image: UIImage(systemName: "doc.on.doc"),
    primaryAction: UIAction { [weak self] _ in self?.copyPicture() })
  private lazy var linkItem = UIBarButtonItem(
    title: "Copy link", image: UIImage(systemName: "link"),
    primaryAction: UIAction { [weak self] _ in self?.copyLink() })
  private lazy var shareItem = UIBarButtonItem(
    systemItem: .action, primaryAction: UIAction { [weak self] _ in self?.share() })

  init(names: [String], links: [String?], captions: [String?], requests: [URLRequest], sources: [WeakView], index: Int) {
    self.names = names
    self.links = links
    self.captions = captions
    self.sources = sources
    self.index = index
    self.requests = requests
    super.init(nibName: nil, bundle: nil)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override var prefersStatusBarHidden: Bool { chromeHidden }
  override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
  override var prefersHomeIndicatorAutoHidden: Bool { chromeHidden }
  override var preferredStatusBarUpdateAnimation: UIStatusBarAnimation { .fade }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .clear
    backdrop.backgroundColor = .black
    backdrop.alpha = 0
    view.addSubview(backdrop)
    pager.isPagingEnabled = true
    pager.showsHorizontalScrollIndicator = false
    pager.showsVerticalScrollIndicator = false
    pager.contentInsetAdjustmentBehavior = .never
    pager.alwaysBounceVertical = false
    pager.delegate = self
    pager.isHidden = true
    if #available(iOS 26.0, *) {
      pager.topEdgeEffect.style = .soft
      pager.bottomEdgeEffect.style = .soft
    }
    view.addSubview(pager)
    placeholders = sources.map { $0.view.flatMap(Self.shownImage(in:)) }
    for (at, name) in names.enumerated() {
      let page = PicturePage()
      page.imageView.accessibilityLabel = name
      page.onRetry = { [weak self] in self?.ask(at, again: true) }
      page.scroll.panGestureRecognizer.require(toFail: dismissPan)
      if let placeholder = placeholders[at] { page.setImage(placeholder, full: false) }
      pages.append(page)
      pager.addSubview(page)
    }
    pager.panGestureRecognizer.require(toFail: dismissPan)
    dismissPan.delegate = self
    dismissPan.maximumNumberOfTouches = 1
    view.addGestureRecognizer(dismissPan)
    let doubleTap = UITapGestureRecognizer(target: self, action: #selector(handleDoubleTap(_:)))
    doubleTap.numberOfTapsRequired = 2
    pager.addGestureRecognizer(doubleTap)
    let singleTap = UITapGestureRecognizer(target: self, action: #selector(handleSingleTap))
    singleTap.require(toFail: doubleTap)
    pager.addGestureRecognizer(singleTap)
    configureShades()
    configureChrome()
    updateTitle()
    loadNear()
  }

  private func deliver(_ data: Data?, at index: Int) {
    guard pages.indices.contains(index), !ended else { return }
    guard isNear(index) else {
      asked.remove(index)
      return
    }
    guard let data else {
      asked.remove(index)
      pages[index].setFailed()
      return
    }
    Task { @MainActor [weak self] in
      let image = await Task.detached(priority: .userInitiated) { PictureDecoder.decode(data) }.value
      guard let self, !self.ended else { return }
      guard self.isNear(index) else {
        self.asked.remove(index)
        return
      }
      guard let image else {
        self.asked.remove(index)
        self.pages[index].setFailed()
        return
      }
      self.originals[index] = data
      self.pages[index].setImage(image, full: true)
      self.updateActions()
    }
  }

  private func isNear(_ other: Int) -> Bool { abs(other - index) <= 1 }

  private func ask(_ index: Int, again: Bool = false) {
    guard !ended, again || !asked.contains(index) else { return }
    asked.insert(index)
    pages[index].setLoading()
    session.dataTask(with: requests[index]) { [weak self] data, response, _ in
      let loaded = (response as? HTTPURLResponse)?.statusCode == 200 ? data : nil
      DispatchQueue.main.async { self?.deliver(loaded, at: index) }
    }.resume()
  }

  private func loadNear() {
    ask(index)
    for near in pages.indices where isNear(near) { ask(near) }
    for far in pages.indices where !isNear(far) && originals[far] != nil {
      originals[far] = nil
      asked.remove(far)
      pages[far].release(to: placeholders[far])
    }
  }

  private func configureShades() {
    captionLabel.font = .preferredFont(forTextStyle: .subheadline)
    captionLabel.adjustsFontForContentSizeCategory = true
    captionLabel.textColor = .white
    captionLabel.textAlignment = .center
    captionLabel.numberOfLines = 3
    for shown in [topShade, bottomShade, captionLabel] {
      shown.isUserInteractionEnabled = false
      shown.translatesAutoresizingMaskIntoConstraints = false
      shown.alpha = 0
      view.addSubview(shown)
    }
    NSLayoutConstraint.activate([
      topShade.topAnchor.constraint(equalTo: view.topAnchor),
      topShade.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      topShade.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      topShade.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 32),
      bottomShade.topAnchor.constraint(equalTo: captionLabel.topAnchor, constant: -64),
      bottomShade.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      bottomShade.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      bottomShade.bottomAnchor.constraint(equalTo: view.bottomAnchor),
      captionLabel.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 20),
      captionLabel.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -20),
      captionLabel.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -12),
    ])
  }

  private func configureChrome() {
    navigationItem.leftBarButtonItem = UIBarButtonItem(
      systemItem: .close, primaryAction: UIAction { [weak self] _ in self?.close() })
    if #unavailable(iOS 26.0) {
      titleLabel.font = .preferredFont(forTextStyle: .headline)
      counterLabel.font = .preferredFont(forTextStyle: .caption1)
      counterLabel.textColor = .secondaryLabel
      for label in [titleLabel, counterLabel] {
        label.textAlignment = .center
        label.adjustsFontForContentSizeCategory = true
        label.lineBreakMode = .byTruncatingMiddle
      }
      let titles = UIStackView(arrangedSubviews: [titleLabel, counterLabel])
      titles.axis = .vertical
      titles.alignment = .center
      navigationItem.titleView = titles
    }
    toolbarItems = [copyItem, linkItem, saveItem, .flexibleSpace(), shareItem]
    setContentScrollView(pager, for: .top)
    setContentScrollView(pager, for: .bottom)
  }

  private func setBarsVisible(_ visible: Bool) {
    navigationController?.setNavigationBarHidden(!visible, animated: true)
    navigationController?.setToolbarHidden(!visible, animated: true)
    UIView.animate(withDuration: 0.2) {
      for shown in [self.topShade, self.bottomShade, self.captionLabel] { shown.alpha = visible ? 1 : 0 }
    }
  }

  private func updateTitle() {
    updateActions()
    let counter = names.count > 1 ? "\(index + 1) of \(names.count)" : nil
    navigationItem.title = names[index]
    captionLabel.text = captions[index]
    linkItem.isHidden = links[index]?.isEmpty ?? true
    if #available(iOS 26.0, *) { navigationItem.subtitle = counter }
    titleLabel.text = names[index]
    counterLabel.text = counter
    counterLabel.isHidden = counter == nil
  }

  private func updateActions() {
    let ready = originals[index] != nil
    for item in [saveItem, copyItem, shareItem] { item.isEnabled = ready }
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    backdrop.frame = view.bounds
    guard view.bounds.size != laidOutSize else { return }
    laidOutSize = view.bounds.size
    isLayingOut = true
    defer { isLayingOut = false }
    let pageWidth = view.bounds.width + Self.pageGap
    pager.frame = CGRect(x: -Self.pageGap / 2, y: 0, width: pageWidth, height: view.bounds.height)
    for (at, page) in pages.enumerated() {
      page.transform = .identity
      page.frame = CGRect(
        x: CGFloat(at) * pageWidth + Self.pageGap / 2, y: 0, width: view.bounds.width, height: view.bounds.height)
    }
    pager.contentSize = CGSize(width: pageWidth * CGFloat(pages.count), height: view.bounds.height)
    pager.contentOffset = CGPoint(x: CGFloat(index) * pageWidth, y: 0)
  }

  private var reduceMotion: Bool { UIAccessibility.isReduceMotionEnabled }

  private func visibleSource() -> UIView? {
    guard !reduceMotion, let source = sources[index].view, source.window === view.window, !source.isHidden else { return nil }
    let frame = source.convert(source.bounds, to: view)
    guard frame.width > 1, frame.height > 1, view.bounds.intersects(frame) else { return nil }
    return source
  }

  private static func shownImage(in view: UIView) -> UIImage? {
    var queue = [view]
    var best: (image: UIImage, area: CGFloat)?
    while let candidate = queue.popLast() {
      queue.append(contentsOf: candidate.subviews)
      guard let image = (candidate as? UIImageView)?.image, image.size.width > 0, image.size.height > 0 else { continue }
      let area = candidate.bounds.width * candidate.bounds.height
      if area > best?.area ?? 0 { best = (image, area) }
    }
    return best?.image
  }

  private static func fitted(_ image: UIImage, in frame: CGRect) -> CGRect {
    AVMakeRect(aspectRatio: image.size, insideRect: frame)
  }

  private static func cornerRadius(of view: UIView) -> CGFloat {
    var queue = [view]
    while !queue.isEmpty {
      if let rounded = queue.first(where: { $0.layer.cornerRadius > 0 }) { return rounded.layer.cornerRadius }
      queue = queue.flatMap(\.subviews)
    }
    return 0
  }

  private func makeTransitionView(_ image: UIImage, frame: CGRect) -> UIImageView {
    let transition = UIImageView(image: image)
    transition.contentMode = .scaleAspectFill
    transition.clipsToBounds = true
    transition.frame = frame
    view.addSubview(transition)
    return transition
  }

  func animateIn() {
    view.layoutIfNeeded()
    let page = pages[index]
    let reveal = { [weak self] in
      guard let self else { return }
      self.pager.isHidden = false
      self.transitioning = false
      UIAccessibility.post(notification: .screenChanged, argument: page.imageView)
      if self.closeRequested { self.close() }
    }
    setBarsVisible(true)
    guard let image = page.image, let source = visibleSource() else {
      pager.isHidden = false
      pager.alpha = 0
      UIView.animate(withDuration: 0.25, animations: {
        self.backdrop.alpha = 1
        self.pager.alpha = 1
      }, completion: { _ in reveal() })
      return
    }
    let transition = makeTransitionView(image, frame: Self.fitted(image, in: source.convert(source.bounds, to: view)))
    transition.layer.cornerRadius = Self.cornerRadius(of: source)
    transition.layer.cornerCurve = .continuous
    source.alpha = 0
    let target = page.fittedFrame(in: view)
    let animator = UIViewPropertyAnimator(duration: 0.42, dampingRatio: 0.86) {
      transition.frame = target
      transition.layer.cornerRadius = 0
      self.backdrop.alpha = 1
    }
    animator.addCompletion { _ in
      source.alpha = 1
      reveal()
      transition.removeFromSuperview()
    }
    animator.startAnimation()
  }

  private func close(velocity: CGPoint = .zero) {
    closeRequested = true
    guard !transitioning, !closing else { return }
    closing = true
    transitioning = true
    setBarsVisible(false)
    let page = pages[index]
    guard let image = page.image else {
      UIView.animate(withDuration: 0.2, animations: { self.view.alpha = 0 }, completion: { _ in self.end() })
      return
    }
    let transition = makeTransitionView(image, frame: page.imageView.convert(page.imageView.bounds, to: view))
    pager.isHidden = true
    guard let source = visibleSource() else {
      let direction: CGFloat = velocity.y < 0 ? -1 : 1
      let animator = UIViewPropertyAnimator(duration: 0.3, curve: .easeIn) {
        if !self.reduceMotion { transition.center.y += direction * self.view.bounds.height }
        transition.alpha = 0
        self.backdrop.alpha = 0
      }
      animator.addCompletion { _ in self.end() }
      animator.startAnimation()
      return
    }
    source.alpha = 0
    let target = Self.fitted(image, in: source.convert(source.bounds, to: view))
    let radius = Self.cornerRadius(of: source)
    let distance = hypot(target.midX - transition.center.x, target.midY - transition.center.y)
    let initial = distance > 0 ? CGVector(dx: velocity.x / distance, dy: velocity.y / distance) : .zero
    let animator = UIViewPropertyAnimator(
      duration: 0.4, timingParameters: UISpringTimingParameters(dampingRatio: 0.88, initialVelocity: initial))
    animator.addAnimations {
      transition.frame = target
      transition.layer.cornerRadius = radius
      self.backdrop.alpha = 0
    }
    animator.addCompletion { _ in
      source.alpha = 1
      self.end()
    }
    animator.startAnimation()
  }

  func end() {
    guard !ended else { return }
    ended = true
    sources[index].view?.alpha = 1
    session.invalidateAndCancel()
    navigationController?.presentingViewController?.dismiss(animated: false)
  }

  func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
    guard gestureRecognizer === dismissPan else { return true }
    guard !transitioning, !pager.isDragging, !pager.isDecelerating, !pages[index].isZoomed else { return false }
    let velocity = dismissPan.velocity(in: view)
    return abs(velocity.y) > abs(velocity.x)
  }

  @objc private func handleDismissPan(_ gesture: UIPanGestureRecognizer) {
    let page = pages[index]
    let translation = gesture.translation(in: view)
    switch gesture.state {
    case .began:
      chromeHiddenBeforeDrag = chromeHidden
      dragAnchor = gesture.location(in: page)
      setChromeHidden(true)
    case .changed:
      let progress = min(1, abs(translation.y) / (view.bounds.height / 2))
      let scale = 1 - 0.3 * progress
      let offset = CGPoint(x: dragAnchor.x - page.bounds.midX, y: dragAnchor.y - page.bounds.midY)
      page.transform = CGAffineTransform(
        translationX: translation.x + (1 - scale) * offset.x, y: translation.y + (1 - scale) * offset.y
      ).scaledBy(x: scale, y: scale)
      backdrop.alpha = 1 - progress
    case .ended, .cancelled, .failed:
      let velocity = gesture.velocity(in: view)
      let flung = abs(velocity.y) > 800 && velocity.y * translation.y > 0
      if gesture.state == .ended, flung || abs(translation.y) > 120 {
        close(velocity: velocity)
      } else {
        UIViewPropertyAnimator(duration: 0.35, dampingRatio: 0.8) {
          page.transform = .identity
          self.backdrop.alpha = 1
        }.startAnimation()
        setChromeHidden(chromeHiddenBeforeDrag)
      }
    default:
      break
    }
  }

  @objc private func handleDoubleTap(_ gesture: UITapGestureRecognizer) {
    guard !transitioning else { return }
    pages[index].toggleZoom(at: gesture.location(in: pages[index]))
  }

  @objc private func handleSingleTap() {
    guard !transitioning else { return }
    setChromeHidden(!chromeHidden)
  }

  private func setChromeHidden(_ hidden: Bool) {
    guard chromeHidden != hidden else { return }
    chromeHidden = hidden
    setBarsVisible(!hidden)
    UIView.animate(withDuration: 0.2) { self.setNeedsStatusBarAppearanceUpdate() }
    setNeedsUpdateOfHomeIndicatorAutoHidden()
  }

  func scrollViewDidScroll(_ scrollView: UIScrollView) {
    guard !transitioning, !isLayingOut, pager.bounds.width > 0 else { return }
    let next = Int((pager.contentOffset.x / pager.bounds.width).rounded())
    guard pages.indices.contains(next), next != index else { return }
    pages[index].resetZoom(animated: false)
    index = next
    updateTitle()
    loadNear()
  }

  private func scroll(to next: Int) {
    guard pages.indices.contains(next), !transitioning else { return }
    pager.setContentOffset(CGPoint(x: CGFloat(next) * pager.bounds.width, y: 0), animated: !reduceMotion)
  }

  private func save() {
    guard let original = originals[index] else { return }
    PHPhotoLibrary.requestAuthorization(for: .addOnly) { [weak self] status in
      guard status == .authorized || status == .limited else {
        DispatchQueue.main.async { self?.showSaveError("Allow Beast to add photos in Settings.") }
        return
      }
      PHPhotoLibrary.shared().performChanges({
        PHAssetCreationRequest.forAsset().addResource(with: .photo, data: original, options: nil)
      }, completionHandler: { saved, error in
        DispatchQueue.main.async {
          if saved {
            self?.confirm(self?.saveItem, "square.and.arrow.down", said: "Saved to Photos")
          } else {
            self?.showSaveError(error?.localizedDescription)
          }
        }
      })
    }
  }

  private func copyPicture() {
    guard let image = pages[index].image else { return }
    UIPasteboard.general.image = image
    confirm(copyItem, "doc.on.doc", said: "Copied")
  }

  private func copyLink() {
    guard let link = links[index] else { return }
    UIPasteboard.general.string = link
    confirm(linkItem, "link", said: "Copied")
  }

  private func confirm(_ item: UIBarButtonItem?, _ symbol: String, said: String) {
    UINotificationFeedbackGenerator().notificationOccurred(.success)
    UIAccessibility.post(notification: .announcement, argument: said)
    item?.image = UIImage(systemName: "checkmark")
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { item?.image = UIImage(systemName: symbol) }
  }

  private func showSaveError(_ message: String?) {
    let alert = UIAlertController(title: "Couldn't save the image", message: message, preferredStyle: .alert)
    alert.addAction(UIAlertAction(title: "OK", style: .default))
    present(alert, animated: true)
  }

  private func share() {
    guard let original = originals[index] else { return }
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent("bd-share-\(UUID().uuidString)")
    let file = folder.appendingPathComponent(names[index])
    do {
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      try original.write(to: file)
    } catch {
      return
    }
    let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
    sheet.popoverPresentationController?.sourceItem = shareItem
    sheet.completionWithItemsHandler = { _, _, _, _ in try? FileManager.default.removeItem(at: folder) }
    present(sheet, animated: true)
  }

  override func accessibilityPerformEscape() -> Bool {
    close()
    return true
  }

  override func accessibilityScroll(_ direction: UIAccessibilityScrollDirection) -> Bool {
    switch direction {
    case .left: scroll(to: index + 1)
    case .right: scroll(to: index - 1)
    default: return false
    }
    UIAccessibility.post(notification: .pageScrolled, argument: "\(index + 1) of \(names.count)")
    return true
  }
}

private final class ShadeView: UIView {
  override class var layerClass: AnyClass { CAGradientLayer.self }

  init(_ alphas: [CGFloat], at locations: [NSNumber]) {
    super.init(frame: .zero)
    let gradient = layer as? CAGradientLayer
    gradient?.colors = alphas.map { UIColor(white: 0, alpha: $0).cgColor }
    gradient?.locations = locations
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }
}
