internal import AVFoundation
internal import AVKit
internal import UIKit

final class VideoViewer: AVPlayerViewController {
  static weak var current: VideoViewer?

  private var status: NSKeyValueObservation?

  init(asset: AVURLAsset, name: String) {
    super.init(nibName: nil, bundle: nil)
    let item = AVPlayerItem(asset: asset)
    let title = AVMutableMetadataItem()
    title.identifier = .commonIdentifierTitle
    title.value = name as NSString
    title.extendedLanguageTag = "und"
    item.externalMetadata = [title]
    player = AVPlayer(playerItem: item)
    allowsPictureInPicturePlayback = false
    modalPresentationStyle = .fullScreen
    status = item.observe(\.status) { [weak self] item, _ in
      guard item.status == .failed else { return }
      DispatchQueue.main.async { self?.fail() }
    }
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  func start() {
    try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
    try? AVAudioSession.sharedInstance().setActive(true)
    player?.play()
  }

  func end() {
    presentingViewController?.dismiss(animated: false)
  }

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    guard isBeingDismissed else { return }
    player?.pause()
    player = nil
    DispatchQueue.global(qos: .utility).async {
      try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
  }

  private func fail() {
    guard presentedViewController == nil else { return }
    let alert = UIAlertController(
      title: "This video can't be played", message: "The connection may be lost, or iPhone does not know the format.",
      preferredStyle: .alert)
    alert.addAction(UIAlertAction(title: "Close", style: .default) { [weak self] _ in
      self?.presentingViewController?.dismiss(animated: true)
    })
    present(alert, animated: true)
  }
}
