import Foundation

let host = Gateway(" HTTPS://Browser.Example:443/ ")!
precondition(host.url.absoluteString == "https://browser.example")
precondition(host.permits(URL(string: "https://browser.example/gate")))
precondition(!host.permits(URL(string: "http://browser.example")))
precondition(!host.permits(URL(string: "https://browser.example:8000")))
precondition(!host.permits(URL(string: "https://browser.example.other/")))
precondition(!host.permits(URL(string: "https://u:p@browser.example/")))
precondition(Gateway("https://browser.example:8443")!.permits(URL(string: "https://browser.example:8443/gate")))
for text in ["", "file:///a", "http://host", "https://host:0", "https://host:65536",
             "https://host/path", "https://host?token=one", "https://host/#invite",
             "https://user:pass@host", "https://user@host", "https://host%2Ffoo"] {
    precondition(Gateway(text) == nil, "Invalid origin accepted")
}
print("Gateway origin validation passed")
