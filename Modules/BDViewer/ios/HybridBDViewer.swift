internal import AVFoundation
internal import Foundation
internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridBDViewer: HybridBDViewerSpec {
  static func showPictures(pictures: [ViewerPicture], headers: Dictionary<String, String>, index: Double) throws {
    let requests = try pictures.map { picture in
      guard let url = URL(string: picture.url) else { throw RuntimeError("The address is not valid") }
      var request = URLRequest(url: url)
      for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
      return request
    }
    let sources = pictures.map { WeakView($0.source?.view) }
    DispatchQueue.main.async {
      PictureViewer.current?.end()
      VideoViewer.current?.end()
      onTopController { top in
        guard pictures.indices.contains(Int(index)), let presenter = top else { return }
        let viewer = PictureViewer(
          names: pictures.map(\.name), links: pictures.map(\.link), captions: pictures.map(\.caption),
          requests: requests, sources: sources, index: Int(index))
        PictureViewer.current = viewer
        presenter.present(PictureNavigation(viewer: viewer), animated: false) { viewer.animateIn() }
      }
    }
  }

  static func playVideo(url: String, headers: Dictionary<String, String>, name: String) throws {
    guard let target = URL(string: url) else { throw RuntimeError("The address is not valid") }
    DispatchQueue.main.async {
      PictureViewer.current?.end()
      VideoViewer.current?.end()
      onTopController { top in
        guard let presenter = top else { return }
        let viewer = VideoViewer(asset: videoAsset(target, headers), name: name)
        VideoViewer.current = viewer
        presenter.present(viewer, animated: true) { viewer.start() }
      }
    }
  }

  static func saveFile(
    url: String, headers: Dictionary<String, String>, name: String, onProgress: any Callback<(Double), Void>
  ) throws -> any Promise<Bool> {
    let download = try download(url, headers, name, onProgress)
    return .async {
      let file = try await download.file()
      DispatchQueue.main.async { share(file, temporary: file) }
      return false
    }
  }

  static func copyPicture(url: String, headers: Dictionary<String, String>, name: String) throws -> any Promise<Void> {
    let download = try download(url, headers, name)
    return .async {
      let file = try await download.file()
      defer { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
      guard let image = PictureDecoder.decode(try Data(contentsOf: file)) else { throw RuntimeError("The file is not a picture") }
      await MainActor.run { UIPasteboard.general.image = image }
    }
  }

  static func sharePicture(url: String, headers: Dictionary<String, String>, name: String) throws -> any Promise<Void> {
    let download = try download(url, headers, name)
    return .async {
      let file = try await download.file()
      try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
        DispatchQueue.main.async {
          share(file, temporary: file) { shown in
            if shown {
              continuation.resume()
            } else {
              continuation.resume(throwing: RuntimeError("The share sheet cannot be shown"))
            }
          }
        }
      }
    }
  }

  static func shareText(text: String) throws {
    DispatchQueue.main.async { share(text) }
  }

  private static func download(
    _ url: String, _ headers: [String: String], _ name: String, _ onProgress: (any Callback<(Double), Void>)? = nil
  ) throws -> FileDownload {
    guard let target = URL(string: url) else { throw RuntimeError("The address is not valid") }
    var request = URLRequest(url: target)
    request.httpShouldHandleCookies = false
    for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
    return FileDownload(request: request, name: name, onProgress: onProgress)
  }

  static func close() throws {
    DispatchQueue.main.async {
      shareSheet?.dismiss(animated: false)
      PictureViewer.current?.end()
      VideoViewer.current?.end()
    }
  }
}

private weak var shareSheet: UIActivityViewController?

private func share(_ item: Any, temporary file: URL? = nil, finished: ((Bool) -> Void)? = nil) {
  let folder = file?.deletingLastPathComponent()
  onTopController { top in
    guard let presenter = top else {
      if let folder { try? FileManager.default.removeItem(at: folder) }
      finished?(false)
      return
    }
    let sheet = UIActivityViewController(activityItems: [item], applicationActivities: nil)
    sheet.popoverPresentationController?.sourceView = presenter.view
    sheet.popoverPresentationController?.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 0, height: 0)
    sheet.popoverPresentationController?.permittedArrowDirections = []
    sheet.completionWithItemsHandler = { [weak sheet] activity, done, _, _ in
      guard done || activity == nil else { return }
      sheet?.completionWithItemsHandler = nil
      if let folder { try? FileManager.default.removeItem(at: folder) }
      finished?(true)
    }
    shareSheet = sheet
    presenter.present(sheet, animated: true)
  }
}

final class WeakView {
  weak var view: UIView?
  init(_ view: UIView?) { self.view = view }
}

private func videoAsset(_ url: URL, _ headers: [String: String]) -> AVURLAsset {
  AVURLAsset(url: url, options: [AVURLAssetHTTPCookiesKey: cookies(url, headers)])
}

// AVFoundation repeats custom headers at every address a movie file names; a cookie stays with its host.
private func cookies(_ url: URL, _ headers: [String: String]) -> [HTTPCookie] {
  guard let host = url.host, let token = headers["authorization"]?.replacingOccurrences(of: "Bearer ", with: "") else { return [] }
  var properties: [HTTPCookiePropertyKey: Any] = [.name: "bd_device", .value: token, .domain: host, .path: "/"]
  if url.scheme == "https" { properties[.secure] = "TRUE" }
  return [HTTPCookie(properties: properties)].compactMap { $0 }
}

private func onTopController(_ present: @escaping (UIViewController?) -> Void) {
  let top = topController()
  guard let closing = top?.presentedViewController else { return present(top) }
  let again: () -> Void = { DispatchQueue.main.async { onTopController(present) } }
  if let coordinator = closing.transitionCoordinator {
    coordinator.animate(alongsideTransition: nil) { _ in again() }
  } else {
    again()
  }
}

private func topController() -> UIViewController? {
  let window = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows).first(where: \.isKeyWindow)
  var top = window?.rootViewController
  while let presented = top?.presentedViewController, !presented.isBeingDismissed { top = presented }
  top?.view.window?.endEditing(true)
  return top
}
