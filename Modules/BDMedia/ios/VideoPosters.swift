internal import AVFoundation
internal import NitroModules
internal import UIKit

enum VideoPosters {
  static func make(_ url: URL, headers: [String: String], maxEdge: Double) async throws -> (jpeg: Data, seconds: Double) {
    // AVFoundation has no public option for an Authorization header; this key is the one every player uses.
    let asset = AVURLAsset(url: url, options: ["AVURLAssetHTTPHeaderFieldsKey": headers])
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
