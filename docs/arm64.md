# ARM64 host preview

Run the full browser and gateway on Apple silicon with Docker Desktop, or on
64-bit ARM Linux with Docker Engine. The host archive contains two Linux
images, a loopback-only Compose file and a launcher. You need Docker Compose v2
or later, Bash, OpenSSL, curl and a few GiB of disk space. No source checkout,
Node installation, Rosetta or registry login is required.

## Start on a Mac

1. Start Docker Desktop using the local Linux engine. Check that
   `docker version --format '{{.Server.Os}}/{{.Server.Arch}}'` prints `linux/arm64`.
2. Download **remote-browser-0.2.0-alpha.2-linux-arm64.tar.gz** and **SHA256SUMS**
   from [the same prerelease](https://github.com/stdll00/remote-browser/releases/tag/v0.2.0-alpha.2).
   Save both files in a new folder. Keep the archive compressed until verified.
3. In Terminal, switch to that folder and run the following commands. On Linux
   you can use `sha256sum -c SHA256SUMS` instead of `shasum`.

```bash
shasum -a 256 -c SHA256SUMS &&
  tar -xzf remote-browser-0.2.0-alpha.2-linux-arm64.tar.gz &&
  cd remote-browser-0.2.0-alpha.2-linux-arm64 &&
  ./start.sh
```

4. Open <http://localhost:8080> and enter the generated password. The launcher
   loads both images locally, creates a private `.env` on first use and checks
   that the gateway is connected to Chromium. Keep the password and `.env`
   private. Use `docker compose ps` to check both containers.

## Stop, restart and update

From the extracted folder, run `docker compose down` to stop both services.
Run `docker compose up -d --pull never` to start them again. The Chromium profile
resets on shutdown. The named volume can retain cached assets and transfers.
Use a new folder for each release and stop the previous stack first. To roll
back, stop the new stack and start the previous one from its folder.
`IMAGES.txt` records the source commit and the two Docker image IDs.

## Before connecting another device

- Only the Mac can open the gateway by default. The bundle fixes the published
  address to `127.0.0.1` and keeps browser control ports inside Docker.
  For an Echo Show, put a WebSocket-capable HTTPS reverse proxy on the Mac
  in front of the loopback gateway. Use a certificate Silk trusts and restrict
  access to trusted devices. Keep the host awake. See [deployment](deployment.md).
- The shared password grants browser control. A remembered login can last
  60 days. Use a separate session for a shared display and avoid sensitive
  accounts. The bundle does not mount your Mac home directory or Chrome profile.
- The browser uses a non-root sandbox with the broad Linux `SYS_ADMIN`
  capability inside Docker. Sites may still reach services on your Mac or LAN.
  The Linux firewall script does not configure Docker Desktop. Apply outbound
  restrictions separately or use an isolated VM for untrusted browsing.
  See [security](security.md).
- CI checks the bundle on native ARM64 Linux. Docker Desktop on macOS and
  physical Echo Show devices have not been verified.

## Build from source

On a native Linux ARM64 Docker host with Node, pnpm, jq, Git and GNU coreutils,
run `pnpm package:arm64` in a clean checkout. It builds both images, saves the
archive and its checksum in `scripts/out/preview-<version>/`, extracts the
archive and exercises its launcher. The **Package preview** workflow uses
the same command with the **arm64** target. It attaches the archive and
checksum to a matching empty prerelease draft on main. It never publishes.
