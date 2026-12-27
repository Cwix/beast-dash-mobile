// Adapted from T3 Code, see LICENSE-T3CODE.
internal import Foundation
internal import ImageIO
internal import UIKit

enum PictureDecoder {
  private static let animationByteBudget = 64 * 1024 * 1024

  static func decode(_ data: Data) -> UIImage? {
    guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
    let count = CGImageSourceGetCount(source)
    guard count > 0 else { return nil }
    if count > 1, let animation = animate(source, count) { return animation }
    return frame(source, 0, edge: 4096).map { UIImage(cgImage: $0) }
  }

  private static func frame(_ source: CGImageSource, _ index: Int, edge: Int) -> CGImage? {
    CGImageSourceCreateThumbnailAtIndex(source, index, [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: edge,
    ] as CFDictionary)
  }

  private static func animate(_ source: CGImageSource, _ count: Int) -> UIImage? {
    guard let first = frame(source, 0, edge: 1024), first.bytesPerRow * first.height * count <= animationByteBudget else { return nil }
    var frames: [UIImage] = []
    var duration = 0.0
    for index in 0..<count {
      guard let image = index == 0 ? first : frame(source, index, edge: 1024) else { continue }
      let delay = delay(source, index)
      frames.append(contentsOf: Array(repeating: UIImage(cgImage: image), count: max(1, Int((delay * 50).rounded()))))
      duration += delay
    }
    return UIImage.animatedImage(with: frames, duration: duration)
  }

  private static func delay(_ source: CGImageSource, _ index: Int) -> Double {
    let properties = CGImageSourceCopyPropertiesAtIndex(source, index, nil) as? [CFString: Any]
    let gif = properties?[kCGImagePropertyGIFDictionary] as? [CFString: Any]
    let webp = properties?[kCGImagePropertyWebPDictionary] as? [CFString: Any]
    let png = properties?[kCGImagePropertyPNGDictionary] as? [CFString: Any]
    let delay = gif?[kCGImagePropertyGIFUnclampedDelayTime] as? Double
      ?? webp?[kCGImagePropertyWebPUnclampedDelayTime] as? Double
      ?? png?[kCGImagePropertyAPNGUnclampedDelayTime] as? Double
      ?? 0.1
    return delay < 0.011 ? 0.1 : delay
  }
}
