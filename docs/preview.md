# Remote Browser previews

[Download the preview](https://github.com/stdll00/remote-browser/releases)

## Android

Use Android 8.0 or later with an up-to-date Android System WebView. Download
`remote-browser-<version>.apk` and `SHA256SUMS` from the same release.
Check the APK with `sha256sum --check --ignore-missing SHA256SUMS` in the download
directory. Install the preview only from a source you trust.

1. Set up [Remote Browser](../README.md#quick-start) behind a trusted HTTPS
   reverse proxy that preserves Host and supports WebSocket upgrades.
2. Open **Remote Browser Preview** and enter the HTTPS origin, including any
   non-default port. Use a certificate trusted by the device. Enter the gateway
   password on the server's sign-in page.
3. Use the on-screen arrow to navigate the remote tab. Android Back returns
   to the server address. That does not sign you out. Clear the app's storage
   before lending the device to someone else.

The app is a WebView client. It remembers the address and retains WebView data
including cookies. It does not run a local Chromium gateway, import credentials
or expose a JavaScript bridge. File pickers, native downloads and external
sign-in flows are outside this preview. Each preview build has a disposable
signing key. Uninstall a previous preview before installing a different build.
This deletes its local app data.

### Pin a tab on the host

Update the gateway and its bundled viewer together. The Android app loads the
controls from the gateway, so an existing installation can use **Pin tab**
without reinstalling the APK. The alpha.7 gateway predates this control.

1. Sign in with full access on Android, open the tab you want and tap **Pin tab**.
   This device now stays on that tab. You can navigate and reload within it.
   The host uses Chromium focus emulation so the page stays visible and focused
   to scripts while a PC brings another tab to the front.
2. On the PC, connect to the same gateway with full access. Choose another
   tab or use **+**. You can operate both pages at once. The pinned tab shows
   **In use** on the PC and is read-only there. Only the device that pinned
   it can change its viewport or send input to it.
3. Tap **Unpin** on Android to follow the shared tab again. If the PC is
   driving the shared tab, it keeps control.

The app remembers a tab ID per gateway. Disconnecting releases control and
focus. On reconnect, the app requests the same tab if it still exists and
is available. Closing the target or restarting the gateway ends the pin.
The web viewer also supports pinning, with a preference per browser tab.

Read-only invites cannot pin. All devices still share a browser profile and
login state. Pinning doesn't restrict URLs or keep Android awake. A popup
opens separately, so unpin to interact with it from the same device.

## Echo Show 8, first and second generations

Use Silk on the display and open the trusted HTTPS address directly. The
Android APK is for Android devices. Use the touch-sized navigation buttons and
try **Hybrid** for missing media or **Pixel** for layout issues. Make sure the display
has a current browser and can reach your gateway. The gateway defaults to
loopback. Follow the [deployment guide](deployment.md) and
[security model](security.md) before giving a device access.

Playwright exercises login, navigation and taps against two real Chromium
processes at 1280×800, 960×600, 640×400 and a phone viewport. These are
emulated layouts. Neither Silk on Echo hardware nor the Android APK has been
tested on a physical device. A device may suspend Silk or close a background tab.

## WebRTC postcard playground

[Open the live playground](https://stdll00.github.io/remote-browser/).
To run locally, extract `postcard-webrtc-<version>.zip` and serve the directory on HTTPS
or run `python3 -m http.server 8081 --bind 127.0.0.1` inside it and open
<http://127.0.0.1:8081/>. No gateway is required.

- **Try in two tabs** opens the client alongside the host. A same-origin
  BroadcastChannel exchanges the connection descriptions. If the browser
  provides no ICE candidates, the tabs use a clearly labelled local channel.
- **Host a session** generates a code. In another browser, choose **Join a
  session**, paste the code, then send the reply back to the host. Exchange
  these codes privately. They may contain network addresses. No public STUN,
  TURN or signaling server is used. Try two browsers on the same network.
- When **WebRTC connected** appears, change the destination or type a message.
  The data channel carries button IDs, short text and postcard state. The host
  runs the app, the client updates a scriptless copy. RTT is measured by
  exchanging ping and pong messages. Disconnect to end the session.

The static playground only shares the bundled postcard. General websites
require the full Chromium gateway. GitHub Pages serves the static files from the root of the
`gh-pages` branch.

## Build and test

Use the Node and pnpm versions in the [development guide](../README.md#development).
For the APK, install JDK 17 or 21, Android SDK Platform 35, Build Tools 35.0.0,
OpenSSL and zip. Set `ANDROID_HOME` to the SDK directory.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test:touch
pnpm test:pages
pnpm package:preview
```

The last command runs the Java URL-policy tests, builds and verifies the APK,
and stages the APK, static demo and checksums in `scripts/out/preview-0.2.0-alpha.7`.


## Release from GitHub Actions

1. Merge the changes to `main` and review the [release checklist](release-checklist.md).
2. Open [Actions → Release](https://github.com/stdll00/remote-browser/actions/workflows/release.yml) and click **Run workflow**.
3. Keep **main** and **publish-prerelease** selected, then click **Run workflow**.

The default publishes a public GitHub **prerelease** when all checks pass.
Choose **draft** to leave the verified release private for manual review, or
**verify-only** to run the same checks without creating a release or a tag.
The run summary lists file hashes and links to the release when created.

The workflow selects the next numeric alpha from the current package series
and existing Git tags. It runs CI and builds the two Linux hosts, Windows GPU
host, APK, unsigned IPA, Simulator ZIP and demo from the selected commit.
The version and mobile build numbers are applied in disposable checkouts.
The Git tag points to the original commit. No changes are pushed to main.
To reproduce the version stamp in a clean checkout of the release tag, run
`node scripts/release/version.mjs stamp 0.2.0-alpha.8` with your version.
GitHub generates the change list and the workflow checks all 12 uploaded files
against their local SHA-256 digests before publishing.

If main advances during a build, start a new run on the latest main. If a draft
already exists, review its files and commit before publishing it manually.
An interrupted upload can leave an incomplete draft. Discard that draft before
starting a fresh run. Existing release assets and tags are never overwritten.
Use the repository's built-in Actions token. No personal token is required.


### Legacy workflows for manually versioned drafts

After CI passes on main, create an empty GitHub prerelease draft for the
package version with a `v` prefix. Set the target to the full main commit SHA.
Run **Package preview** from main with the **clients** target. It verifies the APK and ZIP, attaches both
with SHA256SUMS to the matching draft, and compares the hosted playground
with the source. Review the files before publishing. The workflow never
overwrites existing assets or publishes a draft.

For a combined release, run **Package preview** with **hosts** first. Once
both host archives are attached, run **Complete preview draft** from main.
Enter the numeric ID of the successful **CI** push run on main for the
draft's exact commit. The workflow builds Android and the WebRTC demo from
that revision and fetches its Windows, iPhone and iPad artifacts. It checks
the host archive digests before extending `SHA256SUMS`. Review the draft
before publishing. Both workflows leave publication to the maintainer.
