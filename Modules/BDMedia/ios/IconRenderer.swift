internal import Foundation
internal import ImageIO
internal import NitroModules
internal import UIKit
internal import WebKit

enum IconRenderer {
  static let maxBytes = 2 * 1024 * 1024
  static let maxSide = 512

  static func png(_ data: Data, svg: Bool, side: Int) async throws -> Data {
    let image: UIImage
    if svg {
      image = try await SvgDrawings.shared.image(data, side: side)
    } else {
      image = try bitmap(data, side: side)
    }
    return try square(image, side: side)
  }

  private static func bitmap(_ data: Data, side: Int) throws -> UIImage {
    guard let source = CGImageSourceCreateWithData(data as CFData, nil), CGImageSourceGetCount(source) > 0 else {
      throw RuntimeError("The icon is not an image")
    }
    let width = { (index: Int) -> Int in
      let properties = CGImageSourceCopyPropertiesAtIndex(source, index, nil) as? [CFString: Any]
      return properties?[kCGImagePropertyPixelWidth] as? Int ?? 0
    }
    let largest = (0..<CGImageSourceGetCount(source)).max { width($0) < width($1) } ?? 0
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: side,
    ]
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, largest, options as CFDictionary) else {
      throw RuntimeError("The icon could not be decoded")
    }
    return UIImage(cgImage: image)
  }

  private static func square(_ image: UIImage, side: Int) throws -> Data {
    let longest = max(image.size.width, image.size.height)
    guard longest > 0 else { throw RuntimeError("The icon is empty") }
    let fit = CGFloat(side) / longest
    let size = CGSize(width: image.size.width * fit, height: image.size.height * fit)
    let origin = CGPoint(x: (CGFloat(side) - size.width) / 2, y: (CGFloat(side) - size.height) / 2)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = false
    format.preferredRange = .standard
    return UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).pngData { _ in
      image.draw(in: CGRect(origin: origin, size: size))
    }
  }
}

@MainActor
private final class SvgDrawings: NSObject, WKNavigationDelegate {
  static let shared = SvgDrawings()

  private var web: WKWebView?
  private var previous: Task<Void, Never>?
  private var release: Task<Void, Never>?
  private var pending: CheckedContinuation<UIImage, any Error>?

  func image(_ data: Data, side: Int) async throws -> UIImage {
    let before = previous
    let job = Task {
      await before?.value
      return try await self.draw(data, side: side)
    }
    previous = Task { _ = try? await job.value }
    return try await job.value
  }

  private func draw(_ data: Data, side: Int) async throws -> UIImage {
    release?.cancel()
    let view = try attachedView(side)
    let timeout = Task {
      try? await Task.sleep(for: .seconds(5))
      guard !Task.isCancelled else { return }
      self.discard()
      self.finish(.failure(RuntimeError("The icon took too long to draw")))
    }
    defer {
      timeout.cancel()
      release = Task {
        try? await Task.sleep(for: .seconds(5))
        guard !Task.isCancelled else { return }
        self.discard()
      }
    }
    let image: UIImage = try await withCheckedThrowingContinuation { continuation in
      pending = continuation
      view.loadHTMLString(Self.page(data), baseURL: nil)
    }
    guard Self.isPainted(image) else { throw RuntimeError("The icon drew nothing") }
    return image
  }

  private func attachedView(_ side: Int) throws -> WKWebView {
    let frame = CGRect(x: 0, y: 0, width: side, height: side)
    if let web {
      web.frame = frame
      return web
    }
    let window = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows).first
    guard let window else { throw RuntimeError("There is no window to draw the icon in") }
    let configuration = WKWebViewConfiguration()
    configuration.defaultWebpagePreferences.allowsContentJavaScript = false
    configuration.websiteDataStore = .nonPersistent()
    let view = WKWebView(frame: frame, configuration: configuration)
    view.isUserInteractionEnabled = false
    view.accessibilityElementsHidden = true
    view.navigationDelegate = self
    // WebKit suspends a view outside a window, so it sits behind the app.
    window.insertSubview(view, at: 0)
    web = view
    return view
  }

  // A snapshot of the view can still show the icon before this one, and has no transparent background.
  private static let draw = """
    const icon = document.querySelector('img')
    await icon.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = side
    const width = icon.naturalWidth || side, height = icon.naturalHeight || side
    const fit = side / Math.max(width, height)
    canvas.getContext('2d').drawImage(icon, (side - width * fit) / 2, (side - height * fit) / 2, width * fit, height * fit)
    return canvas.toDataURL('image/png').split(',')[1]
    """

  private static func page(_ data: Data) -> String {
    return """
      <!doctype html>
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:">
      <img src="data:image/svg+xml;base64,\(data.base64EncodedString())">
      """
  }

  private static func isPainted(_ image: UIImage) -> Bool {
    guard let source = image.cgImage else { return false }
    var pixels = [UInt8](repeating: 0, count: source.width * source.height * 4)
    pixels.withUnsafeMutableBytes { buffer in
      let context = CGContext(
        data: buffer.baseAddress, width: source.width, height: source.height, bitsPerComponent: 8,
        bytesPerRow: source.width * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
      )
      context?.draw(source, in: CGRect(x: 0, y: 0, width: source.width, height: source.height))
    }
    return stride(from: 3, to: pixels.count, by: 4).contains { pixels[$0] != 0 }
  }

  private func discard() {
    web?.navigationDelegate = nil
    web?.removeFromSuperview()
    web = nil
  }

  private func finish(_ result: Result<UIImage, any Error>) {
    let continuation = pending
    pending = nil
    continuation?.resume(with: result)
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    Task {
      do {
        let drawn = try await webView.callAsyncJavaScript(Self.draw, arguments: ["side": Int(webView.bounds.width)], contentWorld: .defaultClient)
        guard let text = drawn as? String, let data = Data(base64Encoded: text), let image = UIImage(data: data) else {
          throw RuntimeError("The icon could not be drawn")
        }
        guard webView === self.web else { return }
        self.finish(.success(image))
      } catch {
        guard webView === self.web else { return }
        self.finish(.failure(error))
      }
    }
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
    finish(.failure(error))
  }

  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
    finish(.failure(error))
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    discard()
    finish(.failure(RuntimeError("The icon could not be drawn")))
  }
}
