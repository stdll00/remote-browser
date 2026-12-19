package io.github.stdll00.remotebrowser.preview;

import java.net.URI;
import java.util.Locale;

/** Keep the viewer at the root of a single HTTPS origin. Never store an invite or URL credentials. */
final class Gateway {
    static String origin(String address) {
        URI uri = URI.create(address.trim());
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null
                || uri.getRawUserInfo() != null || uri.getRawQuery() != null
                || uri.getRawFragment() != null || !uri.getRawPath().matches("/?")
                || uri.getPort() == 0 || uri.getPort() > 65535) {
            throw new IllegalArgumentException("Expected an HTTPS origin");
        }
        int port = uri.getPort();
        return "https://" + uri.getHost().toLowerCase(Locale.ROOT)
                + (port == -1 || port == 443 ? "" : ":" + port);
    }
}
