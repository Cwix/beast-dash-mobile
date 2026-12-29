internal import AVFoundation
internal import Foundation

enum ReadySound {
  private static let rate = 44_100.0
  private static let seconds = 0.34
  private static let attack = 0.008
  private static let decay = 0.06
  private static let overtone = 0.2
  private static let volume = 0.45
  private static let notes = [(pitch: 587.33, start: 0.0), (pitch: 880.0, start: 0.09)]

  static func player() throws -> AVAudioPlayer {
    let player = try AVAudioPlayer(data: wav, fileTypeHint: AVFileType.wav.rawValue)
    player.prepareToPlay()
    return player
  }

  private static let wav: Data = {
    let samples = (0..<Int(rate * seconds)).map { index -> Int16 in
      let time = Double(index) / rate
      let wave = notes.reduce(0) { $0 + tone($1.pitch, at: time - $1.start) }
      return Int16(wave * volume * Double(Int16.max))
    }
    let size = UInt32(samples.count * 2)
    var data = Data("RIFF".utf8)
    append(size + 36, to: &data)
    data.append(contentsOf: "WAVEfmt ".utf8)
    append(UInt32(16), to: &data)
    append(UInt16(1), to: &data)
    append(UInt16(1), to: &data)
    append(UInt32(rate), to: &data)
    append(UInt32(rate) * 2, to: &data)
    append(UInt16(2), to: &data)
    append(UInt16(16), to: &data)
    data.append(contentsOf: "data".utf8)
    append(size, to: &data)
    for sample in samples { append(sample, to: &data) }
    return data
  }()

  private static func tone(_ pitch: Double, at time: Double) -> Double {
    guard time > 0 else { return 0 }
    let phase = 2 * .pi * pitch * time
    return (sin(phase) + overtone * sin(2 * phase)) * min(1, time / attack) * exp(-time / decay)
  }

  private static func append<Value: FixedWidthInteger>(_ value: Value, to data: inout Data) {
    withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) }
  }
}
