internal import Foundation
internal import NitroModules

final class HybridBDPush: HybridBDPushSpec {
  private let bridge = PushBridge()

  func registerPhone(ask: Bool) throws -> any Promise<PushStatus> {
    return status(of: "register", value: ask ? "ask" : nil)
  }

  func unregisterPhone() throws -> any Promise<PushStatus> {
    return status(of: "unregister")
  }

  func takeOpened() throws -> String? {
    return bridge.ask("takeOpened")?["value"]
  }

  func addOnOpenedListener(listener: any Callback<(), Void>) throws -> ListenerSubscription {
    let remove = bridge.listen { listener.callAndForget(()) }
    return ListenerSubscription(remove: .native { remove() })
  }

  func setActiveChat(session: String?) throws {
    bridge.ask("setActiveChat", value: session)
  }

  func clear(session: String) throws {
    bridge.ask("clear", value: session)
  }

  private func status(of name: String, value: String? = nil) -> any Promise<PushStatus> {
    let promise: any Promise<PushStatus> = .pending()
    bridge.status(of: name, value: value) { promise.resolve(result: $0) }
    return promise
  }
}
