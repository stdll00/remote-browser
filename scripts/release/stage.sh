#!/usr/bin/env bash
# Only the named files from this run may enter a release.
set -euo pipefail
[[ $VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+-alpha\.[0-9]+$ ]]
mkdir release
for arch in amd64 arm64; do
  name="remote-browser-$VERSION-linux-$arch.tar.gz"
  cp "incoming/release-host-$arch/$name"{,.sha256} release/
done
cp incoming/windows-gpu/windows-gpu.zip{,.sha256} release/
cp incoming/ios-device-unsigned/RemoteBrowser-unsigned.ipa{,.sha256} release/
cp incoming/ios-simulator/RemoteBrowser-Simulator.zip release/
apk="remote-browser-$VERSION.apk"
demo="postcard-webrtc-$VERSION.zip"
cp "incoming/release-android-demo/$apk" "incoming/release-android-demo/$demo" release/
python3 ios/verify.py device release/RemoteBrowser-unsigned.ipa
python3 ios/verify.py simulator release/RemoteBrowser-Simulator.zip
cd release
[[ $(unzip -p windows-gpu.zip remote-browser-windows-x64/REVISION) == "$GITHUB_SHA" ]]
for archive in windows-gpu.zip "$apk" "$demo"; do
  unzip -tq "$archive"
done
for file in remote-browser-*.tar.gz windows-gpu.zip RemoteBrowser-unsigned.ipa; do
  sha256sum "$file" | cmp - "$file.sha256"
done
sha256sum "$apk" "$demo" | cmp - ../incoming/release-android-demo/SHA256SUMS
sha256sum remote-browser-*.tar.gz "$apk" "$demo" windows-gpu.zip RemoteBrowser-unsigned.ipa RemoteBrowser-Simulator.zip > SHA256SUMS
sha256sum -c SHA256SUMS
{
  echo "### Remote Browser v$VERSION · $MODE"
  echo "Source commit $GITHUB_SHA"
  echo
  echo '~~~'
  cat SHA256SUMS
  echo '~~~'
} >> "$GITHUB_STEP_SUMMARY"
