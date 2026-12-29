internal import Foundation
internal import NitroModules

final class HybridBDMedia: HybridBDMediaSpec {
  private let uploads = UploadRegistry()
  private let recorder = DictationRecorder()

  func pickPhotos() throws -> any Promise<[PickedFile]> {
    return .async { try await MediaPickers.photos() }
  }

  func takePhoto() throws -> any Promise<[PickedFile]> {
    return .async { try await MediaPickers.camera() }
  }

  func pickFiles() throws -> any Promise<[PickedFile]> {
    return .async { try await MediaPickers.documents() }
  }

  func keepCopied(uri: String, name: String) throws -> any Promise<PickedFile> {
    let copied = try MediaFiles.url(uri)
    return .async {
      defer { try? FileManager.default.removeItem(at: copied.deletingLastPathComponent()) }
      return try MediaFiles.keep(copied, name: name)
    }
  }

  func scanCode() throws -> any Promise<String?> {
    return .async { try await CodeScanner.scan() }
  }

  func upload(
    id: String, uri: String, url: String, headers: Dictionary<String, String>,
    onProgress: any Callback<(Double, Double), Void>
  ) throws -> any Promise<UploadResult> {
    guard let target = URL(string: url) else { throw RuntimeError("The address is not valid") }
    let file = try MediaFiles.url(uri)
    var request = URLRequest(url: target)
    request.httpMethod = "POST"
    request.httpShouldHandleCookies = false
    for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
    let upload = FileUpload(request: request, file: file, onProgress: onProgress)
    uploads.add(id, upload)
    return .async {
      defer { self.uploads.remove(id) }
      return try await upload.result()
    }
  }

  func cancelUpload(id: String) throws {
    uploads.cancel(id)
  }

  func requestMicrophone() throws -> any Promise<Bool> {
    return .async { await DictationRecorder.requestPermission() }
  }

  func startRecording(onInterrupted: any Callback<(), Void>) throws -> any Promise<Void> {
    return .async { try self.recorder.start { onInterrupted.callAndForget(()) } }
  }

  func stopRecording() throws -> any Promise<PickedFile?> {
    return .async { self.recorder.stop() }
  }

  func level() throws -> Double {
    return recorder.level()
  }

  func fileSize(uri: String) throws -> Double {
    return MediaFiles.size(try MediaFiles.url(uri))
  }

  func renderIcon(data: ArrayBuffer, svg: Bool, size: Double) throws -> any Promise<ArrayBuffer> {
    let bytes = data.size > 0 && data.size <= IconRenderer.maxBytes ? data.toData(copyIfNeeded: true) : nil
    return .async {
      guard let bytes else { throw RuntimeError("The icon is empty or too large") }
      guard size >= 1, size <= Double(IconRenderer.maxSide) else { throw RuntimeError("The icon size is not valid") }
      let png = try await IconRenderer.png(bytes, svg: svg, side: Int(size))
      return try ArrayBuffer.copy(data: png)
    }
  }

  func poster(url: String, headers: Dictionary<String, String>, maxEdge: Double) throws -> any Promise<VideoPoster> {
    guard let target = URL(string: url) else { throw RuntimeError("The address is not valid") }
    return .async {
      let (jpeg, seconds) = try await VideoPosters.make(target, headers: headers, maxEdge: maxEdge)
      return VideoPoster(image: try ArrayBuffer.copy(data: jpeg), seconds: seconds)
    }
  }

  func discard(uri: String) throws {
    MediaFiles.discard(try MediaFiles.url(uri))
  }
}
