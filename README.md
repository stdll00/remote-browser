# Remote Browser

**Run a page in Chromium on your server. Select, copy and search its text in
your own browser.** Click or type in the local mirror and the real page responds.
The site's JavaScript, cookies and network session stay in remote Chromium.

[Try WebRTC in two tabs](https://stdll00.github.io/remote-browser/) · [Run the comparison](#live-comparison) · [Run the full browser](#quick-start) ·
[iPhone & iPad](docs/ios.md) · [Android, Echo Show & WebRTC](docs/preview.md) ·
[How it works](#how-it-works) · [Configuration](docs/configuration.md) ·
[Deployment](docs/deployment.md) · [Security](docs/security.md)

![Recording of the interactive DOM mirror on the left and the same Chromium tab on the right. Select Mount Fuji, type a postcard, add a stamp, switch to night and run five checks.](assets/live-comparison.gif)

**Watch the night switch.** This recording adds 800 ms to the mirror updates
for that click, so you can see Chromium change first. The delay is then set
back to zero for the five-step test. The right pane is a live capture for
comparison. The left pane contains real, selectable text.

> [!IMPORTANT]
> This is an early build for a small set of trusted viewers. Its scriptless DOM
> mirror is a different security boundary from pixel-only remote browsing.
> Read the [security model](docs/security.md) before exposing it beyond
> localhost.

Maintainers can [run Release in GitHub Actions](https://github.com/stdll00/remote-browser/actions/workflows/release.yml) to build, verify and publish the next preview. [Release options](docs/preview.md#release-from-github-actions)

## Quick start

[Download the AMD64 and ARM64 host preview](https://github.com/stdll00/remote-browser/releases) · [Install and verify](docs/containers.md) · [Forward your microphone](docs/microphone.md)

Run the host on a Windows PC, Mac or Linux machine. Pick **AMD64** for Intel
or AMD and **ARM64** for Apple silicon. Each archive includes both Docker
images. Start with `./start.sh` or `.\start.ps1` in PowerShell. Open
<http://localhost:8080> with the generated password.

**Connect a touch display.** Select **Sign in with another device**, then **Show my code**.
On your phone open the displayed address, sign in and approve the eight digits.
See [device approval and Google sign-in](docs/sign-in.md).

**Keep the page selectable when a player goes blank.** With a host built from
source, choose **Hybrid** between **DOM** and **Pixel**. The driver keeps the
DOM mirror and receives small host images for missing video, Canvas/WebGL or
an empty embedded frame. Open the latency indicator to see the **Hybrid regions**
count. Choose **DOM** to stop the extra images, or **Pixel** for fast motion
and pages with broader layout differences. [See the comparison](docs/troubleshooting.md#media-is-unavailable) · [How Hybrid works](docs/architecture.md#hybrid-view)

**Pin a tab on Android.** With a host built from source, open a tab on your
phone and tap **Pin tab**. The page keeps focus on the host while you work in
a different tab from your PC. Tap **Unpin** to follow the shared tab again.
See [how pinning works](docs/preview.md#pin-a-tab-on-the-host).

**Type with an IME.** Select a remote field and finish converting your text.
In pixel view, tap **Text**, compose locally and choose **Send text**.
**Text confirmed on host** means the browser observed the field update.
It does not confirm that the site saved the form. If confirmation fails,
check the field before retrying. The viewer keeps the draft on the current
page and never automatically resends it. Reloading, changing tabs or
transferring control clears it.

**Use a voice app from another device.** Connect through a private HTTPS
proxy or SSH tunnel. Open the app in the remote tab, choose **Share mic**,
check the destination and grant permission. The site can now request your
audio. Choose **Sound** to hear incoming calls and **Mute** to silence them.
Choose **Stop mic** to end sharing. See [audio support and limits](docs/microphone.md).

**Check GPU support for local AI.** The [Windows x64 preview](docs/gpu.md)
runs a dedicated Chrome on the host PC. Use `check.cmd` to test a WebGPU
calculation, then `start.cmd` to connect. Expand the RTT indicator to check
the adapter. Native mode has no Docker isolation. An experimental NVIDIA
profile is available for Linux containers.

### Build from source

You need Docker Engine and Docker Compose v2 on a modern Linux host.

```sh
git clone https://github.com/stdll00/remote-browser.git
cd remote-browser
./scripts/bootstrap.sh
```

The bootstrap creates local credentials, builds the two containers, waits for
Chromium, and prints the URL and generated password. It leaves an existing
`.env` untouched.

Open <http://localhost:8080> and browse. The default deployment listens only on
loopback and keeps the Chromium profile ephemeral.

```sh
docker compose ps
curl --fail http://localhost:8080/healthz
```

Stop it with:

```sh
docker compose down
```

## Browser to browser

[Open the playground](https://stdll00.github.io/remote-browser/) or
[download the Android APK and demo ZIP](https://github.com/stdll00/remote-browser/releases).
One browser can host the postcard while a second browser controls it over a
WebRTC data channel. The static sample only shares that app. For full browsing
on an Echo Show 8, open the HTTPS gateway in Silk. See the
[setup and tested devices](docs/preview.md) before installing the preview.

## Live comparison

From this checkout, use Node 22.23.1, pnpm 9.15.9 and Chrome or Chromium.
Set `CHROME_PATH` if your executable is outside `/usr/bin/google-chrome`.

```sh
pnpm install --frozen-lockfile
pnpm demo
```

Open <http://127.0.0.1:4173> in one tab. The demo runs a fixed postcard app
in a temporary Chromium profile. It uses the gateway's input relay and the
viewer's DOM replay. Use the [full browser](#quick-start) for other sites.

- **Try it.** Select the headline, type a message, then switch destinations.
  Add a delay to incoming DOM changes to see the two views diverge and catch up.
- **Measure it.** _Click → mirror_ times an isolated button release through the
  matching mirrored DOM change, including any added delay. _Socket RTT_ times
  a WebSocket ping and reply. Neither measures the video feed. Timing depends
  on your machine and connection.
- **Check it.** _Run test_ compares five actions against the expected postcard
  and the source tab's state. Download the button timings and results as JSON
  without the message text.

`pnpm test:demo` drives the split view with Playwright and compares screenshots
of the two panes in CI. `pnpm demo:record` repeats the checks and records the
GIF above using FFmpeg. Both commands launch their own demo server.

Run `pnpm bench:startup` to measure the first click on nine fresh viewer
connections to the same demo server. It reports each click-to-mirror time and
the median in milliseconds, with no warm-up clicks or window resizing.
Set `RUNS` to change the sample count.

## Compared with

Most remote browsing hands you pixels. Remote Browser hands you a rebuilt page,
so text is still text.

| Compared with                                                                        | Why use Remote Browser                                                                                                                | Use the other tool when                                                             |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| [Kasm Workspaces](https://github.com/kasmtech) and other streamed-container browsers | Text stays selectable, copyable, and findable with your browser's own search, and a page costs a DOM diff rather than a video stream. | You need full desktop applications, or a hardened throwaway container per session.  |
| [Apache Guacamole](https://guacamole.apache.org)                                     | Built for the one case of a web page instead of being a general RDP, VNC, and SSH gateway.                                            | You want remote desktops and shells through the same door.                          |
| Commercial remote browser isolation (Cloudflare, Zscaler)                            | Self-hosted and inspectable, with the reconstruction rules in this repository.                                                        | You need enterprise policy, identity integration, and a support contract.           |
| A plain VNC or X session                                                             | Much less bandwidth, and the page reflows to your window instead of arriving as a fixed-size screenshot.                              | You want raw pixels for everything, rather than only where reconstruction gives up. |

## How it works

The page remains authoritative in remote Chromium. An in-page recorder sends a
snapshot and ordered changes to the gateway, which rebuilds them inside a
sandboxed viewer without running the visited page's scripts. Input travels back
to the real page through Chrome DevTools Protocol events.

Ordinary pages keep local text selection and browser search. The viewer can
receive live media via WebRTC, repair individual surfaces with Hybrid, or
display the whole tab as pixels.

The current build includes:

- **Full interaction.** Tabs, navigation, pointer, keyboard, touch, IME,
  uploads, and downloads.
- **Recovery in order.** A viewer that falls behind resyncs without losing its
  place.
- **Real page structure.** Shadow DOM, cross-origin frames, proxied assets,
  fonts, and CSS.
- **Driver and viewer roles** for a small trusted group.
- **An optional persistent browser profile.**

The default Compose path runs one browsing session. Compatibility still varies
by site, especially around DRM, unusual browser APIs, hostile CSP combinations,
and cross-origin media.

Read [Architecture](docs/architecture.md) for the full data flow and
[Troubleshooting](docs/troubleshooting.md) when a page diverges.

## Deployment

Keep the application port on loopback and put HTTPS in front of it. CDP must
remain private.

Three things to get right:

- **Use stable signing secrets.** Rotating them invalidates every live session.
- **Install an outbound policy.** Chromium must not reach your private
  infrastructure.
- **Leave profile persistence off** unless you intend to retain browser
  credentials.

The exact settings and production boundary live in:

- [Configuration](docs/configuration.md)
- [Deployment](docs/deployment.md)
- [Security model](docs/security.md)

## Development

Use Node 22.23.1 and pnpm 9.15.9.

```sh
corepack enable
pnpm install --frozen-lockfile
CHROME_PATH=/usr/bin/google-chrome pnpm run ci
```

`pnpm run ci` builds the workspace, checks types and formatting, runs the unit
suite, and exercises the browser mirror against real Chromium.

See [Contributing](CONTRIBUTING.md) for the working rules.

## Related

Same idea, different job — one thing done properly, nothing in the middle,
and a result you can check:

- [FrankenFile](https://github.com/mystxcal/frankenfile) — self-hosted file drop; six characters, links expire
- [Chatinabox](https://github.com/mystxcal/chatinabox) — drive the Codex CLI on your server from Telegram

The rest are listed on [my profile](https://github.com/mystxcal).

## License

Apache License 2.0. See [LICENSE](LICENSE), [NOTICE](NOTICE), and
[third-party notices](THIRD_PARTY_NOTICES.md).
