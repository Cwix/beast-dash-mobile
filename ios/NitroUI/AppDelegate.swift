import NitroUIApp
import NitroUIDev
import NitroUIRuntime
import UIKit

@main
final class AppDelegate: NitroUIAppDelegate {
  override var runtimeModules: [RuntimeModule] {
    return .app + .installed
  }

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    URLCache.shared = URLCache(memoryCapacity: 4 << 20, diskCapacity: 100 << 20)
    registerDevLoader()
    keepChatsOutOfBackups()
    PushCenter.shared.install()
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  private func keepChatsOutOfBackups() {
    var directory = URL.documentsDirectory.appending(path: "mmkv", directoryHint: .isDirectory)
    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try? directory.setResourceValues(values)
  }

  func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
    PushCenter.shared.registered(deviceToken)
  }

  func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: any Error) {
    PushCenter.shared.registrationFailed()
  }
}
