import SwiftUI
import WebKit

struct Viewer: UIViewRepresentable {
    let host: Gateway
    @Binding var error: String?

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.allowsInlineMediaPlayback = true
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = context.coordinator
        view.uiDelegate = context.coordinator
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.scrollView.bounces = false
        view.load(URLRequest(url: host.url))
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        view.navigationDelegate = nil
        view.uiDelegate = nil
        view.stopLoading()
        view.setMicrophoneCaptureState(.none, completionHandler: nil)
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        private let viewer: Viewer
        init(_ viewer: Viewer) { self.viewer = viewer }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let target = action.targetFrame else { decisionHandler(.cancel); return }
            // The scriptless mirror uses a sandboxed subframe. Pin the outer page to the gateway.
            if target.isMainFrame && !viewer.host.permits(action.request.url) {
                decisionHandler(.cancel)
                viewer.error = "The host tried to open a different origin."
                return
            }
            decisionHandler(.allow)
        }

        func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                     decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            let allowed = !response.isForMainFrame || viewer.host.permits(response.response.url)
            decisionHandler(allowed ? .allow : .cancel)
            if !allowed { viewer.error = "The host redirected to a different origin." }
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                     withError error: Error) { failed(error) }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!,
                     withError error: Error) { failed(error) }

        private func failed(_ error: Error) {
            if (error as NSError).code != NSURLErrorCancelled {
                viewer.error = error.localizedDescription
            }
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            viewer.error = "The web session ended."
        }

        func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                     initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                     decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            let allowed = type == .microphone && frame.isMainFrame &&
                viewer.host.permits(frame.request.url) && origin.protocol == "https" &&
                origin.host.lowercased() == viewer.host.url.host?.lowercased() &&
                (origin.port == 0 ? 443 : origin.port) == (viewer.host.url.port ?? 443)
            decisionHandler(allowed ? .prompt : .deny)
        }

        // The viewer asks for approval of the exact remote microphone destination.
        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
            guard frame.isMainFrame, viewer.host.permits(frame.request.url),
                  let controller = webView.window?.rootViewController,
                  controller.presentedViewController == nil else {
                completionHandler(false)
                return
            }
            let alert = UIAlertController(title: viewer.host.url.host, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
            alert.addAction(UIAlertAction(title: "Continue", style: .default) { _ in completionHandler(true) })
            controller.present(alert, animated: true)
        }
    }
}
