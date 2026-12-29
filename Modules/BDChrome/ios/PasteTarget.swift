import ObjectiveC
import UIKit
import UniformTypeIdentifiers

final class PasteTarget: NSObject, UITextPasteDelegate {
  private static var key: UInt8 = 0
  private let onPaste: (NSItemProvider) -> Void

  private init(onPaste: @escaping (NSItemProvider) -> Void) { self.onPaste = onPaste }

  static func attach(to view: UITextView, onPaste: @escaping (NSItemProvider) -> Void) {
    let target = PasteTarget(onPaste: onPaste)
    objc_setAssociatedObject(view, &key, target, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
    let types = [UTType.text, .url, .image, .data].map(\.identifier)
    view.pasteConfiguration = UIPasteConfiguration(acceptableTypeIdentifiers: types)
    view.pasteDelegate = target
  }

  func textPasteConfigurationSupporting(
    _ textPasteConfigurationSupporting: any UITextPasteConfigurationSupporting, transform item: any UITextPasteItem
  ) {
    guard PastedType.isFile(item.itemProvider) else { return item.setDefaultResult() }
    item.setNoResult()
    onPaste(item.itemProvider)
  }
}

enum PastedType {
  static func isFile(_ provider: NSItemProvider) -> Bool {
    let types = types(of: provider)
    let isPicture = types.first?.conforms(to: .image) == true
    if isPicture || types.contains(.fileURL) { return true }
    if types.contains(where: { $0.conforms(to: .text) }) { return false }
    if types.contains(where: { $0.conforms(to: .image) }) { return true }
    return !types.contains { $0.conforms(to: .url) } && fileType(of: provider) != nil
  }

  private static func types(of provider: NSItemProvider) -> [UTType] {
    return provider.registeredTypeIdentifiers.compactMap { UTType($0) }
  }

  static func fileType(of provider: NSItemProvider) -> UTType? {
    let types = types(of: provider)
    return types.first { $0.conforms(to: .image) } ?? types.first { $0.conforms(to: .data) && !$0.conforms(to: .url) }
  }
}
