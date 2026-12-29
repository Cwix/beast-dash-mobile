internal import Foundation
internal import NitroModules
internal import UIKit
internal import UniformTypeIdentifiers

enum PastedFiles {
  static func fromClipboard() async throws -> [CopiedFile] {
    let providers = UIPasteboard.general.itemProviders.filter(PastedType.isFile)
    guard !providers.isEmpty else { throw RuntimeError("Copy a picture or a file first") }
    var files: [CopiedFile] = []
    for provider in providers { files.append(await load(provider)) }
    return files
  }

  static func load(_ provider: NSItemProvider) async -> CopiedFile {
    return (try? await read(provider)) ?? CopiedFile(uri: "", name: "")
  }

  private static func read(_ provider: NSItemProvider) async throws -> CopiedFile {
    guard let type = PastedType.fileType(of: provider) else { throw RuntimeError("This cannot be pasted") }
    let suggested = provider.suggestedName
    nonisolated(unsafe) let source = provider
    return try await withCheckedThrowingContinuation { continuation in
      _ = source.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, error in
        guard let url else {
          continuation.resume(throwing: error ?? RuntimeError("The file could not be read"))
          return
        }
        continuation.resume(with: Result { try copy(url, name: name(suggested, type: type, file: url)) })
      }
    }
  }

  private static func copy(_ source: URL, name: String) throws -> CopiedFile {
    let directory = FileManager.default.temporaryDirectory
      .appendingPathComponent("bd-paste", isDirectory: true)
      .appendingPathComponent(UUID().uuidString, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let destination = directory.appendingPathComponent(name)
    try FileManager.default.copyItem(at: source, to: destination)
    return CopiedFile(uri: destination.absoluteString, name: name)
  }

  private static func name(_ suggested: String?, type: UTType, file: URL) -> String {
    let base = (suggested ?? "pasted").replacingOccurrences(of: "/", with: "-")
    let ext = type.preferredFilenameExtension ?? file.pathExtension
    let known = UTType(filenameExtension: (base as NSString).pathExtension)
    return ext.isEmpty || known?.conforms(to: type) == true ? base : "\(base).\(ext)"
  }
}
