internal import Foundation
internal import NitroModules

final class FileDownload: NSObject, URLSessionDownloadDelegate, @unchecked Sendable {
  private let request: URLRequest
  private let target: URL
  private let onProgress: (any Callback<(Double), Void>)?
  private var continuation: CheckedContinuation<URL, Error>?
  private var failure: Error?
  private var reported = Date.distantPast

  init(request: URLRequest, name: String, onProgress: (any Callback<(Double), Void>)?) {
    self.request = request
    self.onProgress = onProgress
    target = FileManager.default.temporaryDirectory
      .appendingPathComponent("bd-share-\(UUID().uuidString)")
      .appendingPathComponent((name as NSString).lastPathComponent)
  }

  func file() async throws -> URL {
    let session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: nil)
    return try await withCheckedThrowingContinuation { continuation in
      self.continuation = continuation
      session.downloadTask(with: request).resume()
    }
  }

  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }

  func urlSession(
    _ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytesWritten: Int64,
    totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64
  ) {
    guard totalBytesExpectedToWrite > 0, Date().timeIntervalSince(reported) >= 0.1 else { return }
    reported = Date()
    onProgress?.callAndForget(Double(totalBytesWritten) / Double(totalBytesExpectedToWrite))
  }

  func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
    do {
      let status = (downloadTask.response as? HTTPURLResponse)?.statusCode ?? 0
      guard status == 200 else { throw RuntimeError("The server answered \(status)") }
      try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
      try FileManager.default.moveItem(at: location, to: target)
    } catch {
      failure = error
    }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    session.finishTasksAndInvalidate()
    if let error = error ?? failure {
      continuation?.resume(throwing: error)
    } else {
      continuation?.resume(returning: target)
    }
    continuation = nil
  }
}
