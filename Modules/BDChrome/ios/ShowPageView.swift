import UIKit
internal import WebKit

final class ShowPageView: UIView, WKNavigationDelegate, WKUIDelegate {
  static let handler = "bdShow"
  private static let keep = 2.0
  private static let noCalls = "for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection']) Object.defineProperty(window, name, { value: undefined })"

  var html = "" { didSet { isLoaded = false; setNeedsLayout() } }
  var onHeight: ((Double) -> Void)?
  var onGone: (() -> Void)?

  private var isLoaded = false
  private var page: WKWebView?
  private var drop: DispatchWorkItem?

  override func layoutSubviews() {
    super.layoutSubviews()
    guard window != nil, bounds.width > 0, !html.isEmpty else { return }
    let page = page ?? makePage()
    page.frame = bounds
    guard !isLoaded else { return }
    isLoaded = true
    page.loadHTMLString(html, baseURL: nil)
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    drop?.cancel()
    guard window == nil else { return setNeedsLayout() }
    let drop = DispatchWorkItem { [weak self] in self?.dropPage() }
    self.drop = drop
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.keep, execute: drop)
  }

  private func dropPage() {
    page?.removeFromSuperview()
    page = nil
    isLoaded = false
  }

  fileprivate func received(_ message: WKScriptMessage) {
    guard message.frameInfo.isMainFrame, let height = message.body as? Double, height.isFinite else { return }
    onHeight?(height)
  }

  private func makePage() -> WKWebView {
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = .nonPersistent()
    configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
    configuration.userContentController.add(HeightHandler(self), name: Self.handler)
    configuration.userContentController.addUserScript(WKUserScript(source: Self.noCalls, injectionTime: .atDocumentStart, forMainFrameOnly: false))
    let page = WKWebView(frame: bounds, configuration: configuration)
    page.isOpaque = false
    page.backgroundColor = .clear
    page.scrollView.backgroundColor = .clear
    page.scrollView.isScrollEnabled = false
    page.scrollView.contentInsetAdjustmentBehavior = .never
    page.allowsLinkPreview = false
    page.navigationDelegate = self
    page.uiDelegate = self
    addSubview(page)
    self.page = page
    return page
  }

  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    let isOwnPage = action.navigationType == .other && action.request.url?.absoluteString == "about:blank"
    decisionHandler(action.targetFrame == nil || isOwnPage ? .allow : .cancel)
  }

  func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let url = action.request.url, ["http", "https"].contains(url.scheme?.lowercased()) { UIApplication.shared.open(url) }
    return nil
  }

  func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
    decisionHandler(.deny)
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    onGone?()
  }
}

private final class HeightHandler: NSObject, WKScriptMessageHandler {
  weak var target: ShowPageView?

  init(_ target: ShowPageView) {
    self.target = target
  }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    target?.received(message)
  }
}
