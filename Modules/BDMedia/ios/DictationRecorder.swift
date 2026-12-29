internal import AVFoundation
internal import Foundation
internal import NitroModules
internal import UIKit

final class DictationRecorder: @unchecked Sendable {
  private let lock = NSLock()
  private var recorder: AVAudioRecorder?
  private var ready: AVAudioPlayer?
  private var observer: NSObjectProtocol?

  static func requestPermission() async -> Bool {
    await withCheckedContinuation { continuation in
      AVAudioSession.sharedInstance().requestRecordPermission { continuation.resume(returning: $0) }
    }
  }

  func start(onInterrupted: @escaping @Sendable () -> Void) throws {
    if let previous = stop() { try? FileManager.default.removeItem(at: MediaFiles.url(previous.uri)) }
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.playAndRecord, mode: .default, options: [.allowBluetoothHFP, .defaultToSpeaker])
    try? session.setAllowHapticsAndSystemSoundsDuringRecording(true)
    try session.setActive(true)
    let url = try MediaFiles.recordings().appendingPathComponent("\(UUID().uuidString).m4a")
    let next = try AVAudioRecorder(url: url, settings: [
      AVFormatIDKey: kAudioFormatMPEG4AAC,
      AVSampleRateKey: 16_000,
      AVNumberOfChannelsKey: 1,
      AVEncoderBitRateKey: 32_000,
    ])
    next.isMeteringEnabled = true
    guard next.record() else {
      try? session.setActive(false, options: .notifyOthersOnDeactivation)
      throw RuntimeError("The microphone did not start")
    }
    let sound = try? ReadySound.player()
    lock.withLock {
      recorder = next
      ready = sound
      observer = NotificationCenter.default.addObserver(
        forName: AVAudioSession.interruptionNotification, object: session, queue: nil
      ) { notification in
        let type = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
        if type == AVAudioSession.InterruptionType.began.rawValue { onInterrupted() }
      }
    }
    keepAwake(true)
    sound?.play()
  }

  func stop() -> PickedFile? {
    let stopped: AVAudioRecorder? = lock.withLock {
      if let observer { NotificationCenter.default.removeObserver(observer) }
      observer = nil
      ready?.stop()
      ready = nil
      defer { recorder = nil }
      return recorder
    }
    guard let stopped else { return nil }
    stopped.stop()
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    keepAwake(false)
    let url = stopped.url
    return PickedFile(uri: url.absoluteString, name: url.lastPathComponent, size: MediaFiles.size(url), mime: "audio/mp4")
  }

  func level() -> Double {
    lock.withLock {
      guard let recorder, recorder.isRecording else { return 0 }
      recorder.updateMeters()
      return pow(10, Double(recorder.averagePower(forChannel: 0)) / 20)
    }
  }

  private func keepAwake(_ enabled: Bool) {
    DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = enabled }
  }
}
