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
      guard pictures.indices.contains(Int(index)), let presenter = topController() else { return }
      let viewer = PictureViewer(
        names: pictures.map(\.name), requests: requests, sources: sources, index: Int(index))
      PictureViewer.current = viewer
      presenter.present(PictureNavigation(viewer: viewer), animated: false) { viewer.animateIn() }
    }
  }

  static func playVideo(url: String, headers: Dictionary<String, String>, name: String) throws {
    guard let target = URL(string: url) else { throw RuntimeError("The address is not valid") }
    DispatchQueue.main.async {
      PictureViewer.current?.end()
      VideoViewer.current?.end()
      guard let presenter = topController() else { return }
      let viewer = VideoViewer(asset: videoAsset(target, headers), name: name)
      VideoViewer.current = viewer
      presenter.present(viewer, animated: true) { viewer.start() }
    }
  }

  static func close() throws {
    DispatchQueue.main.async {
      PictureViewer.current?.end()
      VideoViewer.current?.end()
    }
  }
}

final class WeakView {
  weak var view: UIView?
  init(_ view: UIView?) { self.view = view }
}

// AVFoundation has no public option for an Authorization header; this key is the one every player uses.
private func videoAsset(_ url: URL, _ headers: [String: String]) -> AVURLAsset {
  AVURLAsset(url: url, options: ["AVURLAssetHTTPHeaderFieldsKey": headers])
}

private func topController() -> UIViewController? {
  let window = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows).first(where: \.isKeyWindow)
  var top = window?.rootViewController
  while let presented = top?.presentedViewController, !presented.isBeingDismissed { top = presented }
  top?.view.window?.endEditing(true)
  return top
}
