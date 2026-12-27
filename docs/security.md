# Security model

Remote Browser is intended for a small set of trusted viewers. It is not a hardened multi-tenant
RBI service and does not claim that DOM reconstruction provides the same viewer isolation as a
pixel-only stream.

## Trust boundaries

### Visited sites are untrusted

Site JavaScript executes in authoritative Chromium. Chromium's sandbox and the container boundary
reduce risk but do not make renderer compromise impossible. A browser exploit could attempt to
reach host or network resources.

Production deployments should:

- keep Chromium non-root with its sandbox enabled;
- keep CDP private and unexposed;
- block browser egress to private, carrier-NAT, link-local, and cloud metadata destinations;
- isolate the Docker host from unrelated sensitive services;
- patch host, Docker, Chromium base image, and Node dependencies regularly.

The portable Compose file does not make host firewall changes. See
[Deployment](deployment.md#browser-egress).

### Viewers are trusted with page content

Authenticated viewers receive reconstructed markup, CSS, text, proxied assets, presence
information, and media. Drivers can navigate, type, upload, download, and transfer control.
Read-only roles reduce input authority but still expose page contents. Do not invite someone who
must not see the browsing session.

Hybrid allows the driver to request a host image of a visible canvas, video or
iframe on the selected tab. The host determines the rectangle. Like Pixel view,
a crop may include overlapping page content, including text masked in DOM replay.
Treat these images as sensitive. The gateway sends them only to the requesting
driver. Hybrid leaves the replay sandbox and the normal DOM stream in place.

### The reconstructed DOM is inert, not sanitized

The replay iframe omits `allow-scripts`, forms, popups, top navigation, and direct downloads.
Local defaults that would navigate or fetch are cancelled. Visited-site JavaScript is not replayed.

However, markup, SVG, CSS, fonts, and browser parsing behavior still cross into the viewer origin.
They are not passed through a general sanitizer or transcoder. This is a different boundary from
pixel-only RBI, where the viewer receives pixels and input coordinates. A browser vulnerability in
markup/style/font processing, a containment bug, or an application bug could affect the viewer.
Use pixel-only technology when adversarial content-to-viewer isolation is the primary goal.

### Microphone sharing

The viewer HTML can request microphone access for its own origin. The login page,
assets and downloads retain the deny policy. Capture starts after a driver gesture,
destination confirmation and browser permission. A stream is bound to one connection,
tab, origin and document. The authenticated gateway relays audio to the active
document in Chromium. Other viewers do not receive the microphone packets. The host,
TLS proxy and destination can access the audio. A hostile page can store or transmit it.
See [the microphone guide](microphone.md) for stop conditions and limitations.

### Docker control is host control

Anyone who can control the Docker daemon can inspect environment secrets, profile volumes,
downloads, and process state. The gateway does not mount the Docker socket in the supported
Compose deployment.

## Implemented controls

- no built-in access password;
- constant-time password comparison and bounded per-IP backoff;
- signed remembered-device and session cookies;
- short-lived signed driver/viewer invite tokens carried in URL fragments;
- authorization on WebSocket upgrade and asset/upload/download routes;
- one shared driver, plus one full-access driver per pinned tab. The gateway
  rejects input to a pinned tab from other connections. A pin selects a page
  in the existing shared profile and provides no isolation between accounts.
  Read-only invites cannot acquire a pin, including during reconnects.
- A viewer can ask the current shared driver for control. Granting a request transfers
  shared input rights for that connection, including to a viewer invite. It does not
  change the invite, grant pin access or authorize device sign-in. Requests expire after
  30 seconds and are cancelled when either party leaves or pins a tab or the driver changes.
- rrweb masking of password values;
- sealed asset tokens and resolution-time private-address rejection;
- one-time download redemption;
- viewer-scoped WebRTC signaling with size/type checks;
- unprivileged Chromium container and private, unpublished CDP;
- Chromium sandbox retained with the Docker capability needed to create nested namespaces;
- scriptless replay iframe and local navigation-default containment;
- browser-facing CSP, anti-framing, MIME-sniffing, referrer, and permissions headers;
- bounded viewer backpressure and snapshot-based resync.

## Important limitations

- The shared password is not individual identity, MFA, SSO, or a durable audit trail.
- The default portable deployment is one browsing session.
- Browser-network egress denial is operator-installed, not automatic.
- Signing secrets supplied as Compose environment variables are visible to Docker administrators.
- The Chromium container receives the broad `SYS_ADMIN` capability for namespace sandboxing.
- Downloads are not malware-scanned.
- Persistent profiles store high-value cookies and credentials.
- There is no claim of resistance to malicious authenticated viewers.
- Availability controls, quotas, and distributed rate limiting are out of scope.

## Deployment checklist

- Use HTTPS and keep the upstream gateway on loopback or a private proxy network.
- Set a unique access password and two independent stable signing secrets.
- Confirm port 9222 has no host mapping.
- Install and test a browser egress policy.
- Keep the profile ephemeral unless persistence is necessary.
- Restrict and encrypt any persistent-profile backups.
- Place the host on a dedicated VM or machine when browsing hostile sites.
- Review logs and resource usage; update dependencies and images.
- Never enable `MIRROR_E2E` outside a test process.

## Reporting vulnerabilities

Follow [SECURITY.md](../SECURITY.md). Do not include cookies, tokens, private URLs, captured page
content, or browser profiles in a report.

## Gateway boundaries

- The invite exchange limits POST bodies to 8 KiB and accepts 30 attempts per minute per
  source IP. Clients sharing a reverse proxy may share this budget.
- The single-session gateway accepts invites for `dev`. A remembered device can receive
  a session when its cookie is missing. A rejected session cookie is never upgraded to driver.
  Clear stale site cookies and sign in again if the deployment changed its signing key.
- The viewer WebSocket requires an HTTP(S) Origin matching the Host header, including any
  non-default port. Preserve the public Host at the TLS proxy. Each decoded incoming message
  is limited to 8 MiB. Uploads use their separate HTTP limits.
- `MIRROR_E2E=1` bypasses authentication and only permits a literal loopback bind
  (`127.0.0.1` or `::1`). Never proxy or publish test endpoints.
