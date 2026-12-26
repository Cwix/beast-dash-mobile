internal import Foundation

final class PushBridge {
  private static let command = Notification.Name("BDPush.command")
  private static let reply = Notification.Name("BDPush.reply")
  private static let finished = Notification.Name("BDPush.finished")
  private static let opened = Notification.Name("BDPush.opened")

  private let center = NotificationCenter.default
  private var observers: [any NSObjectProtocol] = []
  private var waiting: [String: (PushStatus) -> Void] = [:]
  private var listeners: [UUID: () -> Void] = [:]

  init() {
    observers = [
      center.addObserver(forName: Self.finished, object: nil, queue: nil) { [weak self] note in self?.finish(note) },
      center.addObserver(forName: Self.opened, object: nil, queue: nil) { [weak self] _ in
        self?.listeners.values.forEach { $0() }
      },
    ]
  }

  deinit {
    for observer in observers { center.removeObserver(observer) }
  }

  func status(of name: String, value: String?, done: @escaping (PushStatus) -> Void) {
    let id = UUID().uuidString
    waiting[id] = done
    if ask(name, value: value, id: id) == nil {
      waiting[id] = nil
      done(PushStatus(state: .failed, message: "This build of the app has no push support."))
    }
  }

  @discardableResult
  func ask(_ name: String, value: String? = nil, id: String = UUID().uuidString) -> [String: String]? {
    var answer: [String: String]?
    let observer = center.addObserver(forName: Self.reply, object: nil, queue: nil) { note in
      guard let info = note.userInfo as? [String: String], info["id"] == id else { return }
      answer = info
    }
    defer { center.removeObserver(observer) }
    var info = ["id": id, "name": name]
    info["value"] = value
    center.post(name: Self.command, object: nil, userInfo: info)
    return answer
  }

  func listen(_ listener: @escaping () -> Void) -> () -> Void {
    let id = UUID()
    listeners[id] = listener
    return { [weak self] in self?.listeners[id] = nil }
  }

  private func finish(_ note: Notification) {
    guard let info = note.userInfo as? [String: String], let id = info["id"], let done = waiting.removeValue(forKey: id) else { return }
    done(PushStatus(state: PushState(fromString: info["state"] ?? "") ?? .failed, message: info["message"] ?? ""))
  }
}
