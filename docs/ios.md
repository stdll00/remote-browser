# Remote Browser for iPhone and iPad

This preview needs iOS or iPadOS 16 or later and a Remote Browser host.
The host runs Chromium. The app displays the viewer in a temporary WebKit
session. On iPad the connection screen uses two columns when the window has
at least 780 points of width and the text size permits it. Multitasking,
portrait and landscape windows are supported.

## Connect

1. Put the [host](../README.md#quick-start) behind a trusted private HTTPS
   proxy with WebSocket upgrades. Use a certificate your device trusts. Keep
   the gateway password enabled.
2. Enter the gateway origin, such as `https://browser.example.com`, including
   any non-default port. Leave out credentials, paths, queries and fragments.
   Sign in on the gateway page. The outer WebView stays on the chosen origin.
3. Select a remote input before typing. For Japanese input in pixel mode, tap
   **Text**, finish conversion and tap **Send text**. If the host cannot
   confirm the edit, check the field before you retry. The draft stays visible
   until you clear it or the tab, page, driver or session changes. Reloading
   a page also clears its draft and confirmation.
4. To use voice, choose **Share mic** and review the destination. Only the
   gateway's main frame can request microphone permission. See the
   [microphone guide](microphone.md) for the additional host requirements.

## Install in Simulator

On a Mac with Xcode, boot an iPhone or iPad Simulator. Download
`RemoteBrowser-Simulator.zip` from the preview or the **ios-simulator** CI
artifact. Run these commands in the download directory.

```sh
ditto -x -k RemoteBrowser-Simulator.zip .
xcrun simctl install booted RemoteBrowser.app
xcrun simctl launch booted io.github.stdll00.remote-browser.preview
```

## Build and sign

Install Xcode with iOS platform support, the iPhone and iPad simulator
runtimes, and XcodeGen. Run these commands from the repository root.

```sh
brew install xcodegen
bash ios/build.sh --smoke
bash ios/build.sh --ipa
```

The smoke test runs origin validation, installs and launches the client on
each simulator, and writes `connection.png` and `connection-ipad.png` under
`scripts/out/ios/`. The device build verifies the arm64 executable and
both device families, then writes `RemoteBrowser-unsigned.ipa` and its
SHA-256 checksum to the same directory.

**The IPA is unsigned.** Installation on an iPhone or iPad requires Apple
code signing and a provisioning profile. To install a development build,
open the generated `ios/RemoteBrowser.xcodeproj`, choose your team in
**Signing & Capabilities**, set a unique bundle identifier and run on your
device. For distribution use **Product → Archive → Distribute App** and
choose a method supported by your Apple Developer account. Keep signing
keys and profiles outside the repository.
