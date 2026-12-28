internal import AVFoundation
internal import NitroModules
internal import UIKit

@MainActor
enum CodeScanner {
  static func scan() async throws -> String? {
    guard let camera = AVCaptureDevice.default(for: .video) else { throw RuntimeError("This device has no camera") }
    guard await AVCaptureDevice.requestAccess(for: .video) else { throw RuntimeError("Camera not allowed") }
    let input = try AVCaptureDeviceInput(device: camera)
    let presenter = try MediaPickers.presenter()
    return await withCheckedContinuation { continuation in
      let scanner = ScannerController(input: input) { continuation.resume(returning: $0) }
      scanner.modalPresentationStyle = .fullScreen
      presenter.present(scanner, animated: true)
    }
  }
}

private final class ScannerController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
  private nonisolated(unsafe) let session = AVCaptureSession()
  private let queue = DispatchQueue(label: "com.milanblaz.beastdash.scanner")
  private let input: AVCaptureDeviceInput
  private let preview: AVCaptureVideoPreviewLayer
  private var onFinish: ((String?) -> Void)?

  init(input: AVCaptureDeviceInput, onFinish: @escaping (String?) -> Void) {
    self.input = input
    self.onFinish = onFinish
    preview = AVCaptureVideoPreviewLayer(session: session)
    super.init(nibName: nil, bundle: nil)
  }

  required init?(coder: NSCoder) { nil }

  override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .portrait }
  override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .black
    preview.videoGravity = .resizeAspectFill
    view.layer.addSublayer(preview)

    let output = AVCaptureMetadataOutput()
    if session.canAddInput(input) { session.addInput(input) }
    if session.canAddOutput(output) { session.addOutput(output) }
    output.setMetadataObjectsDelegate(self, queue: .main)
    if output.availableMetadataObjectTypes.contains(.qr) { output.metadataObjectTypes = [.qr] }

    let hint = UILabel()
    hint.text = "Point the camera at the QR code on your dashboard."
    hint.font = .preferredFont(forTextStyle: .headline)
    hint.textColor = .white
    hint.textAlignment = .center
    hint.numberOfLines = 0

    var style = UIButton.Configuration.filled()
    style.title = "Cancel"
    style.baseBackgroundColor = UIColor(white: 0.15, alpha: 0.9)
    style.baseForegroundColor = .white
    style.cornerStyle = .capsule
    style.contentInsets = NSDirectionalEdgeInsets(top: 14, leading: 28, bottom: 14, trailing: 28)
    let cancel = UIButton(configuration: style, primaryAction: UIAction { [weak self] _ in self?.finish(nil) })

    for item in [hint, cancel] {
      item.translatesAutoresizingMaskIntoConstraints = false
      view.addSubview(item)
    }
    let safe = view.safeAreaLayoutGuide
    NSLayoutConstraint.activate([
      hint.topAnchor.constraint(equalTo: safe.topAnchor, constant: 24),
      hint.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 24),
      hint.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -24),
      cancel.centerXAnchor.constraint(equalTo: safe.centerXAnchor),
      cancel.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -24),
    ])
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    preview.frame = view.bounds
  }

  override func viewWillAppear(_ animated: Bool) {
    super.viewWillAppear(animated)
    queue.async { self.session.startRunning() }
  }

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    queue.async { self.session.stopRunning() }
  }

  override func accessibilityPerformEscape() -> Bool {
    finish(nil)
    return true
  }

  nonisolated func metadataOutput(
    _ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection
  ) {
    guard let text = objects.lazy.compactMap({ ($0 as? AVMetadataMachineReadableCodeObject)?.stringValue }).first else { return }
    MainActor.assumeIsolated { finish(text) }
  }

  private func finish(_ text: String?) {
    guard let onFinish else { return }
    self.onFinish = nil
    dismiss(animated: true) { onFinish(text) }
  }
}
