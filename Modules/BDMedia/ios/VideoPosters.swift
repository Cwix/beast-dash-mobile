internal import AVFoundation
internal import NitroModules
internal import UIKit

enum VideoPosters {
  static func make(_ url: URL, headers: [String: String], maxEdge: Double) async throws -> (jpeg: Data, seconds: Double) {
    let asset = AVURLAsset(url: url, options: [AVURLAssetHTTPCookiesKey: cookies(url, headers)])
    let seconds = try await asset.load(.duration).seconds
    let length = seconds.isFinite ? seconds : 0
    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.maximumSize = CGSize(width: maxEdge, height: maxEdge)
    let (frame, _) = try await generator.image(at: CMTime(seconds: min(1, length / 10), preferredTimescale: 600))
    guard let jpeg = UIImage(cgImage: frame).jpegData(compressionQuality: 0.8) else {
      throw RuntimeError("The video has no picture")
    }
    return (jpeg, length)
  }
}

// AVFoundation repeats custom headers at every address a movie file names; a cookie stays with its host.
private func cookies(_ url: URL, _ headers: [String: String]) -> [HTTPCookie] {
  guard let host = url.host, let token = headers["authorization"]?.replacingOccurrences(of: "Bearer ", with: "") else { return [] }
  var properties: [HTTPCookiePropertyKey: Any] = [.name: "bd_device", .value: token, .domain: host, .path: "/"]
  if url.scheme == "https" { properties[.secure] = "TRUE" }
  return [HTTPCookie(properties: properties)].compactMap { $0 }
}
