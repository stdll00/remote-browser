# Prebuilt container hosts

The filenames below use `0.2.0-alpha.7` as an example. Use the number from your chosen preview.

Pick the architecture of the **host** that runs Chromium. The viewing device can use a different CPU.

| Docker engine | Typical host | Download both files from [Releases](https://github.com/stdll00/remote-browser/releases) |
| --- | --- | --- |
| `linux/amd64` | Intel or AMD Windows PC, Intel Mac, x86-64 Linux | `remote-browser-0.2.0-alpha.7-linux-amd64.tar.gz` and its `.sha256` |
| `linux/arm64` | Apple silicon Mac, ARM64 Linux | `remote-browser-0.2.0-alpha.7-linux-arm64.tar.gz` and its `.sha256` |

Start Docker Desktop in Linux container mode or Docker Engine with Compose v2. Use a local
Docker context. Check the engine with `docker version --format '{{.Server.Os}}/{{.Server.Arch}}'`.
Allow a few GiB of free space. Each archive includes Chromium, the gateway, a private Compose
network, launchers, notices and `IMAGES.txt` with source revision and Docker image IDs.
No local build or registry login is required.

The released images request no GPU. For a native Windows x64 host or an experimental
Linux NVIDIA profile in newer builds, see [Host WebGPU](gpu.md).

## Windows with Docker Desktop

Use the WSL 2 backend. Save your two files together in a new private folder on NTFS, outside
cloud sync folders. In PowerShell, in that folder, run the following for an Intel or AMD PC.

```powershell
$name = "remote-browser-0.2.0-alpha.7-linux-amd64"
$expected = ((Get-Content "$name.tar.gz.sha256" -Raw) -split '\s+')[0]
if ((Get-FileHash "$name.tar.gz" -Algorithm SHA256).Hash -ne $expected) { throw "Checksum mismatch" }
tar.exe -xzf "$name.tar.gz"
if ($LASTEXITCODE -ne 0) { throw "Extraction failed" }
Set-Location $name
.\start.ps1
```

The PowerShell launcher needs a current Compose v2 with `--wait` support. If your organization
restricts scripts, use the Linux commands from a Docker-integrated WSL 2 distribution, extracting
into its Linux home directory. Keep your existing execution policy.

## macOS, Linux or WSL 2

Save both files in a new private folder. Open it in a terminal with Bash, OpenSSL and curl.
Set `arch=amd64` for Intel, AMD or x64 WSL. On Linux you can substitute `sha256sum -c` for
`shasum -a 256 -c`.

```bash
arch=arm64
name="remote-browser-0.2.0-alpha.7-linux-$arch"
shasum -a 256 -c "$name.tar.gz.sha256" &&
  tar -xzf "$name.tar.gz" &&
  cd "$name" &&
  ./start.sh
```

## First connection and updates

Open <http://localhost:8080> on the host with the password printed on first use. Protect the
generated `.env`. Only loopback is published. See [microphone sharing](microphone.md) for a
private connection from another device. The host must stay awake.

From the extracted folder use `docker compose ps` to inspect health, `docker compose down`
to stop both services, and `docker compose up -d --pull never` to restart. Shutting down
resets the Chromium profile. A named volume can retain cached assets and transfers.
Stop any previous stack before installing a new version in a separate folder.
To roll back, stop the new stack and start the previous one from its own folder.

## Security and limitations

The browser control port stays inside Docker. The bundle mounts no home directory, Chrome
profile or host audio device. The non-root Chromium sandbox uses the broad Linux `SYS_ADMIN`
capability inside Docker. Visited sites may reach services on your host or LAN. Apply separate
outbound restrictions for untrusted browsing. The Linux firewall helper does not configure
Docker Desktop. See [security](security.md) and [deployment](deployment.md).

CI starts the archive on native AMD64 and ARM64 Linux. The Windows launcher test uses
simulated Docker commands to check architecture handling, ACLs and credential reuse. Docker
Desktop on physical Windows and Mac hosts and Echo Show hardware have not been verified.

## Build from source

On a native Linux Docker host with Node, pnpm, jq, Git and GNU coreutils, run
`pnpm package:amd64` or `pnpm package:arm64` in a clean checkout. Each command checks the
engine architecture, builds both images and stages a tested archive with its checksum in
`scripts/out/preview-<version>/`. The **Package preview** workflow with the **hosts** target
runs both builds, verifies both checksums and attaches the files plus a combined SHA256SUMS to
a matching empty prerelease draft on main. It never publishes automatically.
