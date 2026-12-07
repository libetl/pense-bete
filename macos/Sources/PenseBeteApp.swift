// PenseBete for macOS: a thin SwiftUI shell around the PenseBete web app.
// The web app (Expo web export) is hosted on Netlify; this wrapper displays it
// in a native window with a persistent WebKit data store (cookies, localStorage).

import SwiftUI
import WebKit

/// Default remote URL. Override at launch with the PENSEBETE_URL environment variable,
/// e.g. `PENSEBETE_URL=http://localhost:8888 open PenseBete.app` for `netlify dev`.
private let defaultURL = URL(string: "https://pense-bete-foyer.netlify.app")!

private func startURL() -> URL {
    if let raw = ProcessInfo.processInfo.environment["PENSEBETE_URL"],
       let url = URL(string: raw),
       let scheme = url.scheme, ["http", "https"].contains(scheme) {
        return url
    }
    return defaultURL
}

/// WKWebView has no Badging API: this script provides `navigator.setAppBadge` / `clearAppBadge`,
/// forwarded to the native side, so the web app's badge shows on the Dock icon.
private let badgeBridgeScript = """
(function () {
  function post(n) {
    try { window.webkit.messageHandlers.badge.postMessage(Math.max(0, Math.floor(Number(n) || 0))); } catch (e) {}
    return Promise.resolve();
  }
  navigator.setAppBadge = function (n) { return post(n === undefined ? 1 : n); };
  navigator.clearAppBadge = function () { return post(0); };
})();
"""

/// Receives badge counts from the page and shows them on the Dock icon (hidden at 0).
final class BadgeHandler: NSObject, WKScriptMessageHandler {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let count = (message.body as? NSNumber)?.intValue ?? 0
        DispatchQueue.main.async {
            NSApp.dockTile.badgeLabel = count > 0 ? String(count) : nil
        }
    }
}

/// Shared controller so menu commands can drive the web view.
final class WebController: ObservableObject {
    let webView: WKWebView
    let homeURL: URL
    private let badgeHandler = BadgeHandler()

    init(homeURL: URL) {
        self.homeURL = homeURL
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default() // persist data between launches
        config.userContentController.addUserScript(
            WKUserScript(source: badgeBridgeScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.add(badgeHandler, name: "badge")
        webView = WKWebView(frame: .zero, configuration: config)
        webView.allowsBackForwardNavigationGestures = true
        webView.load(URLRequest(url: homeURL))
    }

    func reload() { webView.reload() }
    func goHome() { webView.load(URLRequest(url: homeURL)) }
    func goBack() { if webView.canGoBack { webView.goBack() } }
}

/// Keeps navigation inside the app's origin; any other link opens in the default browser.
final class NavigationDelegate: NSObject, WKNavigationDelegate, WKUIDelegate {
    let allowedHost: String?

    init(allowedHost: String?) { self.allowedHost = allowedHost }

    func webView(_ webView: WKWebView,
                 decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.allow) }
        let isWeb = ["http", "https"].contains(url.scheme ?? "")
        let isInternal = isWeb && url.host == allowedHost
        let isUserClick = action.navigationType == .linkActivated
        if isInternal || (!isUserClick && isWeb) || url.scheme == "about" || url.scheme == "blob" || url.scheme == "data" {
            decisionHandler(.allow)
        } else {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
        }
    }

    // Links with target="_blank": open externally instead of silently dropping them.
    func webView(_ webView: WKWebView,
                 createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { NSWorkspace.shared.open(url) }
        return nil
    }

    // Support <input type="file"> (custom provision images).
    func webView(_ webView: WKWebView,
                 runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.begin { completionHandler($0 == .OK ? panel.urls : nil) }
    }

    // Support window.alert / window.confirm used by the web app.
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.runModal()
        completionHandler()
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Annuler")
        completionHandler(alert.runModal() == .alertFirstButtonReturn)
    }
}

struct WebView: NSViewRepresentable {
    let controller: WebController

    func makeCoordinator() -> NavigationDelegate {
        NavigationDelegate(allowedHost: controller.homeURL.host)
    }

    func makeNSView(context: Context) -> WKWebView {
        controller.webView.navigationDelegate = context.coordinator
        controller.webView.uiDelegate = context.coordinator
        return controller.webView
    }

    func updateNSView(_ nsView: WKWebView, context: Context) {}
}

@main
struct PenseBeteApp: App {
    @StateObject private var controller = WebController(homeURL: startURL())

    var body: some Scene {
        WindowGroup("PenseBete") {
            WebView(controller: controller)
                .frame(minWidth: 380, minHeight: 600)
        }
        .defaultSize(width: 480, height: 820)
        .commands {
            CommandGroup(after: .toolbar) {
                Button("Recharger") { controller.reload() }
                    .keyboardShortcut("r")
                Button("Accueil") { controller.goHome() }
                    .keyboardShortcut("h", modifiers: [.command, .shift])
                Button("Précédent") { controller.goBack() }
                    .keyboardShortcut("[")
            }
        }
    }
}
