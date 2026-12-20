import Foundation

/// Only the chosen origin may own the WebView. Credentials are entered on the gateway page.
struct Gateway: Equatable {
    let url: URL

    init?(_ address: String) {
        let text = address.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.contains("\\"), !text.contains("%"),
              var parts = URLComponents(string: text),
              parts.scheme?.lowercased() == "https",
              let host = parts.host, !host.isEmpty,
              parts.user == nil, parts.password == nil,
              parts.query == nil, parts.fragment == nil,
              parts.path.isEmpty || parts.path == "/",
              (1...65535).contains(parts.port ?? 443) else { return nil }
        parts.scheme = "https"
        parts.host = host.lowercased()
        parts.path = ""
        if parts.port == 443 { parts.port = nil }
        guard let origin = parts.url else { return nil }
        url = origin
    }

    func permits(_ target: URL?) -> Bool {
        guard let target, target.scheme?.lowercased() == "https",
              target.user == nil, target.password == nil else { return false }
        return target.host?.lowercased() == url.host?.lowercased() &&
            (target.port ?? 443) == (url.port ?? 443)
    }
}
