internal import Foundation
internal import NitroModules

final class UploadRegistry: @unchecked Sendable {
  private let lock = NSLock()
  private var uploads: [String: FileUpload] = [:]

  func add(_ id: String, _ upload: FileUpload) {
    lock.withLock { uploads[id] = upload }
  }

  func remove(_ id: String) {
    lock.withLock { uploads[id] = nil }
  }

  func cancel(_ id: String) {
    lock.withLock { uploads[id] }?.cancel()
  }
}

final class FileUpload: NSObject, URLSessionDataDelegate, @unchecked Sendable {
  private let request: URLRequest
  private let file: URL
  private let onProgress: any Callback<(Double, Double), Void>
  private var session: URLSession?
  private var task: URLSessionUploadTask?
  private var continuation: CheckedContinuation<UploadResult, Error>?
  private var body = Data()
  private var reported = Date.distantPast

  init(request: URLRequest, file: URL, onProgress: any Callback<(Double, Double), Void>) {
    self.request = request
    self.file = file
    self.onProgress = onProgress
    super.init()
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForRequest = 180
    let session = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
    self.session = session
    task = session.uploadTask(with: request, fromFile: file)
  }

  func result() async throws -> UploadResult {
    try await withCheckedThrowingContinuation { continuation in
      self.continuation = continuation
      task?.resume()
    }
  }

  func cancel() {
    task?.cancel()
  }

  func urlSession(
    _ session: URLSession, task: URLSessionTask, didSendBodyData bytesSent: Int64,
    totalBytesSent: Int64, totalBytesExpectedToSend: Int64
  ) {
    guard totalBytesSent == totalBytesExpectedToSend || Date().timeIntervalSince(reported) >= 0.1 else { return }
    reported = Date()
    onProgress.callAndForget((Double(totalBytesSent), Double(totalBytesExpectedToSend)))
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    body.append(data)
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    session.finishTasksAndInvalidate()
    if let response = task.response as? HTTPURLResponse, error == nil {
      continuation?.resume(
        returning: UploadResult(status: Double(response.statusCode), body: String(decoding: body, as: UTF8.self)))
    } else {
      continuation?.resume(throwing: error ?? RuntimeError("The upload failed"))
    }
    continuation = nil
  }
}
