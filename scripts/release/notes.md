## Downloads

- **Docker hosts** — choose `linux-arm64` for Apple silicon and ARM64 Linux or `linux-amd64` for Intel and AMD machines. Extract the archive and start with `./start.sh` or `.\start.ps1`.
- **Windows x64 with Chrome** — use `windows-gpu.zip` for the native host. It runs without container isolation.
- **Android** — install the APK from a trusted source. Each preview has a disposable signing key. Uninstalling a previous build erases its local app data.
- **iPhone and iPad** — the unsigned IPA requires Apple signing and provisioning. Use the Simulator ZIP with Xcode.
- **WebRTC demo** — extract the postcard ZIP and serve it on HTTPS or localhost.

Verify downloads with `SHA256SUMS`. Stop your old host and keep its directory for rollback. Start the new host in a separate private directory. Use trusted HTTPS for connections from other devices.
