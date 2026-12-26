internal import Foundation
internal import ImageIO
internal import NitroModules
internal import UniformTypeIdentifiers

enum MediaFiles {
  private static let maxEdge = 1568
  private static let quality = 0.88
  private static let pickedName = "bd-media"
  private static let recordingsName = "bd-recordings"

  static func url(_ uri: String) throws -> URL {
    guard let url = URL(string: uri), url.isFileURL else { throw RuntimeError("Not a file: \(uri)") }
    if FileManager.default.fileExists(atPath: url.path) || url.deletingLastPathComponent().lastPathComponent != recordingsName {
      return url
    }
    return try recordings().appendingPathComponent(url.lastPathComponent)
  }

  static func size(_ url: URL) -> Double {
    let attributes = try? FileManager.default.attributesOfItem(atPath: url.path)
    return (attributes?[.size] as? NSNumber)?.doubleValue ?? 0
  }

  static func discard(_ url: URL) {
    let parent = url.deletingLastPathComponent()
    let owned = parent.deletingLastPathComponent().lastPathComponent == pickedName
    try? FileManager.default.removeItem(at: owned ? parent : url)
  }

  static func recordings() throws -> URL {
    var directory = try FileManager.default
      .url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      .appendingPathComponent(recordingsName, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try directory.setResourceValues(values)
    return directory
  }

  static func keep(_ source: URL, name: String) throws -> PickedFile {
    let directory = FileManager.default.temporaryDirectory
      .appendingPathComponent(pickedName, isDirectory: true)
      .appendingPathComponent(UUID().uuidString, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let type = UTType(filenameExtension: (name as NSString).pathExtension)
    if let type, [UTType.jpeg, .png, .webP, .heic, .heif].contains(where: { type.conforms(to: $0) }) {
      let jpegName = (name as NSString).deletingPathExtension + ".jpg"
      let destination = directory.appendingPathComponent(jpegName)
      try shrink(source, to: destination)
      return PickedFile(uri: destination.absoluteString, name: jpegName, size: size(destination), mime: "image/jpeg")
    }
    let destination = directory.appendingPathComponent(name)
    try FileManager.default.copyItem(at: source, to: destination)
    let mime = type?.preferredMIMEType ?? "application/octet-stream"
    return PickedFile(uri: destination.absoluteString, name: name, size: size(destination), mime: mime)
  }

  private static func shrink(_ source: URL, to destination: URL) throws {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: maxEdge,
    ]
    guard
      let input = CGImageSourceCreateWithURL(source as CFURL, nil),
      let image = CGImageSourceCreateThumbnailAtIndex(input, 0, options as CFDictionary),
      let output = CGImageDestinationCreateWithURL(destination as CFURL, UTType.jpeg.identifier as CFString, 1, nil)
    else { throw RuntimeError("\(source.lastPathComponent) could not be read as an image") }
    CGImageDestinationAddImage(output, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
    guard CGImageDestinationFinalize(output) else { throw RuntimeError("The image could not be written") }
  }
}
