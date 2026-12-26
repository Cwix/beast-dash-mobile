internal import Foundation
internal import NitroModules
internal import Security
internal import UIKit

final class HybridBDPlatform: HybridBDPlatformSpec {
  private let secrets = DispatchQueue(label: "com.milanblaz.beastdash.secrets", qos: .userInitiated)

  func readSecret(key: String) throws -> any Promise<String?> {
    return .parallel(secrets) { try Keychain.read(key) }
  }

  func writeSecret(key: String, value: String?) throws -> any Promise<Void> {
    return .parallel(secrets) {
      if let value {
        try Keychain.write(key, value)
      } else {
        try Keychain.remove(key)
      }
    }
  }

  func copyText(text: String) throws {
    DispatchQueue.main.async { UIPasteboard.general.string = text }
  }

  func randomId() throws -> String {
    return UUID().uuidString.lowercased()
  }
}

private enum Keychain {
  static func read(_ key: String) throws -> String? {
    var query = item(key)
    query[kSecReturnData as String] = true
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    var found: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &found)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let data = found as? Data else {
      throw RuntimeError("Keychain read failed (\(status))")
    }
    return String(decoding: data, as: UTF8.self)
  }

  static func write(_ key: String, _ value: String) throws {
    let content: [String: Any] = [
      kSecValueData as String: Data(value.utf8),
      kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
    ]
    var status = SecItemUpdate(item(key) as CFDictionary, content as CFDictionary)
    if status == errSecItemNotFound {
      let added = item(key).merging(content) { _, new in new }
      status = SecItemAdd(added as CFDictionary, nil)
    }
    guard status == errSecSuccess else { throw RuntimeError("Keychain write failed (\(status))") }
  }

  static func remove(_ key: String) throws {
    let status = SecItemDelete(item(key) as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else {
      throw RuntimeError("Keychain delete failed (\(status))")
    }
  }

  private static func item(_ key: String) -> [String: Any] {
    return [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "server",
      kSecAttrAccount as String: key,
    ]
  }
}
