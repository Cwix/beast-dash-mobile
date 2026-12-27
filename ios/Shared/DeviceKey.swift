import Foundation
import Security

// No kSecAttrAccessGroup: iOS then uses the first keychain-access-groups entitlement, which the app and the extension share.
enum DeviceKey {
    private static let item: [CFString: Any] = [
        kSecClass: kSecClassGenericPassword,
        kSecAttrService: "push",
        kSecAttrAccount: "device-key",
    ]

    static func read() -> Data? {
        find().key
    }

    static func readOrCreate() -> Data? {
        let found = find()
        guard found.status == errSecItemNotFound else { return found.key }
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { return nil }
        let key = Data(bytes)
        let new = item.merging([
            kSecValueData: key,
            kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]) { $1 }
        return SecItemAdd(new as CFDictionary, nil) == errSecSuccess ? key : nil
    }

    static func remove() {
        SecItemDelete(item as CFDictionary)
    }

    private static func find() -> (key: Data?, status: OSStatus) {
        var result: CFTypeRef?
        let query = item.merging([kSecReturnData: true, kSecMatchLimit: kSecMatchLimitOne]) { $1 }
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        return (result as? Data, status)
    }
}
