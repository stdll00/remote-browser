# Host WebGPU preview

Use the **host** browser to run WebGPU code. Browser-side inference may benefit when an app
uses that API. An AI service can still send work to its own servers. The startup check measures
adapter availability and verifies a calculation. It cannot tell you which backend a particular
app chose, its speed or its memory requirements. Muse has not been tested directly.

## Windows x64 with a discrete GPU

On Windows, the native host gives Chrome access to the normal Direct3D drivers. Use a current
Google Chrome, an up-to-date graphics driver and a separate non-administrator Windows account.
In **Settings → System → Display → Graphics**, select the Chrome executable and choose
**High performance** if Windows has both integrated and discrete graphics. Restart the host
after changing the preference. Chrome and Windows decide which device to use.

1. Download `windows-gpu.zip` and its `.sha256` file from the [preview](https://github.com/stdll00/remote-browser/releases/tag/v0.2.0-alpha.6).
   Verify the ZIP in PowerShell. The included Node.js runtime removes the need for a local Node installation.

```powershell
$expected = ((Get-Content windows-gpu.zip.sha256 -Raw) -split '\s+')[0]
if ((Get-FileHash windows-gpu.zip -Algorithm SHA256).Hash -ne $expected) { throw "Checksum mismatch" }
Expand-Archive windows-gpu.zip -DestinationPath .\gpu
Set-Location .\gpu\remote-browser-windows-x64
.\check.cmd
```

2. **check.cmd** launches a fresh Chrome, runs the WebGPU check and closes without opening a
   server. Exit 0 means a hardware adapter passed. Exit 2 means hardware was not confirmed.
3. **start.cmd** starts a new session even if the check is inconclusive. Stop any existing
   stack on port 8080 first. Enter a unique password with at least 16 characters
   at the hidden prompt, then use it at <http://localhost:8080>. Expand the RTT indicator to read **Host WebGPU**. Close with Ctrl+C.
   See [microphone sharing](microphone.md) to connect from another device via an SSH tunnel.

The native launcher always binds to loopback, uses a debugging pipe and a temporary Chrome
profile, generates fresh signing keys and ignores test-mode and remote-CDP settings. It has
**no Docker isolation**. Websites run with Chrome's normal access to your host network and
the gateway runs as your Windows user. Use trusted sites and trusted viewers only. Do not
run as administrator, publish this host to the internet or grant access to your personal
Chrome profile. A browser crash may leave temporary data. Keep your session password private.

From a source checkout with Node and pnpm installed, run `pnpm install --frozen-lockfile`,
then `pnpm gpu:check` or `pnpm host:gpu`. Set `CHROME_PATH` for a custom Chrome location
or `REMOTE_BROWSER_PORT` for an alternate loopback port. To stage the Windows kit on Linux,
run `pnpm package:windows-gpu` with curl, zip, unzip and GNU coreutils installed.

## Reading the check

The gateway opens a temporary, isolated page in the host Chrome, serves its contents
locally and requests a high-performance adapter. It multiplies two small matrices in a
WebGPU compute shader and checks all four results. It closes the page before connecting
viewers. Only a coarse status, recognized hardware vendor and optional FP16 flag go to
authenticated viewers. No driver version or adapter description is sent.

| Host log | Meaning |
| --- | --- |
| `hardware` | The calculation passed on a recognized adapter that reported it was not a fallback. Check the vendor if you expected NVIDIA. |
| `software` | A fallback or software adapter such as SwiftShader passed. |
| `unverified` | The calculation passed and Chrome did not provide enough information to identify hardware. |
| `unavailable` | Chrome offered no WebGPU API or no suitable adapter. |
| `failed` | The probe timed out, raised an error or returned an incorrect result. |

**FP16** indicates that the adapter advertises `shader-f16`. The check itself uses FP32.
To verify your app, enable its WebGPU backend if it offers one. Compare repeated runs of
the same input with that backend enabled and disabled, after model loading finishes.
On Windows, check the Chrome GPU process and GPU engine in Task Manager during both runs.
Rendering and video can also use the GPU. Look for the backend name in the app itself
before attributing a speedup to inference. Remote microphone and network delay are separate.

## Experimental NVIDIA container profile

The standard Compose project requests no GPU. Run `MIRROR_GPU_CHECK=1 ./scripts/bootstrap.sh`
to check the standard browser without granting additional device access.

On Linux, install the NVIDIA driver with Vulkan support and configure the NVIDIA Container
Toolkit for Docker. Check that `nvidia-smi` works on the host. Use a dedicated machine for
trusted workloads. Giving a container graphics access exposes additional GPU driver interfaces.

```sh
./scripts/bootstrap.sh --nvidia
docker compose -f compose.yml -f compose.nvidia.yml logs gateway
```

The overlay requests one NVIDIA device for Chromium and enables the native Vulkan path.
The gateway gets the report over the internal browser connection and receives no GPU.
Chromium retains its sandbox and GPU blocklist. Driver support, virtual displays and
Chromium's platform policies can still prevent WebGPU. CUDA availability in WSL 2 or
Docker Desktop alone does not establish Vulkan or WebGPU support. Prefer native Chrome on
Windows. To switch back, stop the stack and start without the flag.

```sh
docker compose -f compose.yml -f compose.nvidia.yml down
./scripts/bootstrap.sh
```

New container archives that include `compose.nvidia.yml` accept `./start.sh --nvidia` or
`.\start.ps1 -Nvidia`. The published v0.2.0-alpha.3 bundles predate this feature. The
container scripts require a working GPU runtime to start this profile. Physical NVIDIA
passthrough and performance have not been verified.
