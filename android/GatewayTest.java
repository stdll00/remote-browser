package io.github.stdll00.remotebrowser.preview;

public final class GatewayTest {
    public static void main(String[] args) {
        if (!Gateway.origin("https://Example.org:443/").equals("https://example.org")
                || !Gateway.origin("https://10.1.1.2:8443").equals("https://10.1.1.2:8443")) {
            throw new AssertionError("Origin normalization failed");
        }
        for (String invalid : new String[]{"http://example.org", "https://a:b@example.org",
                "https://example.org/path", "https://example.org/?key=example",
                "https://example.org/#invite", "file:///sdcard", "https://example.org:99999",
                "javascript:alert(1)", "https://", "data:,example"}) {
            try {
                Gateway.origin(invalid);
                throw new AssertionError("Accepted " + invalid);
            } catch (IllegalArgumentException expected) { }
        }
    }
}
