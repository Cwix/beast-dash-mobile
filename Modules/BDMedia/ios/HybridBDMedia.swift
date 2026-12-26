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

  func discard(uri: String) throws {
    MediaFiles.discard(try MediaFiles.url(uri))
  }
}
