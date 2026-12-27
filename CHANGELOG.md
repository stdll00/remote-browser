# Changelog

Notable changes to Remote Browser are recorded here.

## [Unreleased]

- Fix the unresponsive **Request driver** button. **Request control** now asks the current driver to approve or decline a handoff.

## [0.2.0] - 2026-12-26

- Publish a stable GitHub release after a pull request merges into main and all release checks pass.
- Add Hybrid view for missing video, Canvas/WebGL and empty embedded frames while keeping surrounding DOM text selectable.

## [0.2.0-alpha.8] - 2026-12-25

- Pin a tab on Android while a PC uses another tab on the same host.
- Create a verified prerelease from GitHub Actions with automatic alpha numbering and checksums for all platforms.

## [0.2.0-alpha.7] - 2026-12-21

- Replay sandboxed applications nested inside same-origin frames. Keep the inner document interactive after a viewer reload.
- Add **Sound** and **Mute** for media and incoming calls in the active tab. Microphone sharing remains a separate choice.
- Approve a display from a second browser with a single-use eight-digit code. Optionally allow verified Google accounts to sign in to the gateway.
- Refresh Android, iPhone, iPad, Windows GPU and Linux host previews.

## [0.2.0-alpha.6] - 2026-12-21

- Wait for video frames before starting WebRTC capture. Empty players no longer trigger an immediate media warning in DOM view.
- Start a video that becomes ready after another player has already established a WebRTC connection.
- Clear warnings when a player is removed or resumes playback. Keep warning overlays off small videos so nearby controls remain usable.

## [0.2.0-alpha.5] - 2026-12-20

- Restore missing SVG icons and serve images with repeated response headers without HTTP 500 errors.
- Resolve IPv4 and IPv6 in parallel and share pending lookups to reduce delays loading stylesheets. The gateway now respects proxy settings for fallback and range requests.
- Prevent renderer exits on pages such as Mozilla Japan by skipping the optional canvas snapshot worker in cross-origin frames. DOM recording and WebRTC remain available.
- Add `pnpm test:sites` to compare DOM and pixel views on five public sites and check asset responses.
- Avoid file chooser setup on Chromium network error pages.
- Keep an iframe responsive to the next scroll when the host acknowledges its current position.
- Discard text drafts and confirmations when the page, tab or driver changes. Reject queued edits for a previous document even if the tab and URL are unchanged.

## [0.2.0-alpha.4] - 2026-12-20

- Add an iPhone and iPad viewer for private HTTPS gateways, a Simulator archive and an unsigned arm64 device IPA.
- Wait for IME conversion to finish, show host acknowledgement and retain unconfirmed drafts in the Text panel.
- Keep the last pixel frame visible during updates and restore form focus after a mirror rebuild.
- Improve first response time, external stylesheet replay, navigation recovery and scrolling.

- Check WebGPU compute in the host browser and show the startup result in viewer diagnostics.
- Package a loopback-only Windows x64 host for native Chrome and add an optional NVIDIA profile for Docker.

## [0.2.0-alpha.3] - 2026-12-19

- Ship AMD64 and ARM64 Docker hosts together, with per-archive checksums and a Windows PowerShell launcher.
- Forward the driver's microphone to an approved Web app in the active remote tab. Stop on navigation, disconnect or driver handoff.
- Test the native archives, Windows credential handling and synthetic microphone input through the real gateway and Chromium.

## [0.2.0-alpha.2] - 2026-12-19

- Added a prebuilt Linux ARM64 host archive for Apple silicon and ARM64 Linux with a loopback-only launcher and SHA-256 checksum.
- Added native ARM64 CI that builds, extracts and starts both containers and checks their architecture, health, users and published ports.

## [0.2.0-alpha.1] - 2026-12-19

- Added the recorded split-screen demo with measured click latency and visual tests.
- Added a preview Android WebView client, larger touch targets and a login-to-tap test.
- Added a static two-browser WebRTC postcard playground with manual signaling.
- Updated dependencies and CI, tightened gateway boundaries, and improved iframe input, WebRTC cleanup and gateway serialization.

## [0.1.0] - 2026-07-26

- First portable self-hosted release of the semantic DOM browser and scriptless viewer.
- Trusted CDP input across tabs, frames, shadow DOM, mobile text, IME, uploads, and downloads.
- Ordered snapshot/delta recovery with WebRTC media lanes and whole-tab pixel fallback.
- Loopback-first Docker Compose deployment with generated credentials and an ephemeral profile.
- Reproducible full-browser fidelity, OOPIF, media, security, and container acceptance gates.

[Unreleased]: https://github.com/stdll00/remote-browser/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/stdll00/remote-browser/releases/tag/v0.2.0
[0.2.0-alpha.8]: https://github.com/stdll00/remote-browser/releases/tag/v0.2.0-alpha.8
[0.2.0-alpha.7]: https://github.com/stdll00/remote-browser/releases/tag/v0.2.0-alpha.7
[0.2.0-alpha.6]: https://github.com/stdll00/remote-browser/releases/tag/v0.2.0-alpha.6
[0.2.0-alpha.5]: https://github.com/stdll00/remote-browser/releases/tag/v0.2.0-alpha.5
[0.2.0-alpha.4]: https://github.com/stdll00/remote-browser/releases/tag/v0.2.0-alpha.4
[0.2.0-alpha.3]: https://github.com/stdll00/remote-browser/releases/tag/v0.2.0-alpha.3
[0.2.0-alpha.2]: https://github.com/stdll00/remote-browser/releases/tag/v0.2.0-alpha.2
[0.2.0-alpha.1]: https://github.com/stdll00/remote-browser/releases/tag/v0.2.0-alpha.1
[0.1.0]: https://github.com/mystxcal/remote-browser/releases/tag/v0.1.0
