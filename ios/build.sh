#!/usr/bin/env bash
# Build a Simulator archive or an unsigned device IPA on macOS with Xcode and XcodeGen.
set -euo pipefail
cd "$(dirname "$0")"
case "${1:-}" in
  ""|--smoke|--ipa) ;;
  *) echo "Usage: bash ios/build.sh [--smoke|--ipa]" >&2; exit 2 ;;
esac
out="$PWD/../scripts/out/ios"
mkdir -p "$out"
swiftc Sources/Gateway.swift Tests/main.swift -o "$out/origin-tests"
"$out/origin-tests"
xcodegen generate
build=(xcodebuild -project RemoteBrowser.xcodeproj -scheme RemoteBrowser
  -configuration Release -derivedDataPath "$PWD/.build" -quiet)
if [[ ${1:-} == --ipa ]]; then
  "${build[@]}" -sdk iphoneos -destination "generic/platform=iOS" \
    CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO build
  app="$PWD/.build/Build/Products/Release-iphoneos/RemoteBrowser.app"
  test -x "$app/RemoteBrowser"
  xcrun lipo -verify_arch arm64 "$app/RemoteBrowser"
  xcrun vtool -show-build "$app/RemoteBrowser" | grep -E 'platform[[:space:]]+IOS[[:space:]]*$'
  stage=$(mktemp -d "$PWD/.build/ipa.XXXXXX")
  trap 'rm -rf "$stage"' EXIT
  mkdir "$stage/Payload"
  ditto "$app" "$stage/Payload/RemoteBrowser.app"
  name=RemoteBrowser-unsigned.ipa
  ditto -c -k --norsrc --keepParent "$stage/Payload" "$stage/$name"
  python3 verify.py device "$stage/$name"
  mv "$stage/$name" "$out/$name"
  (cd "$out" && shasum -a 256 "$name" > "$name.sha256" && shasum -a 256 -c "$name.sha256")
  echo "Unsigned iPhone and iPad build at $out/$name. Sign and provision before installing."
  exit 0
fi

"${build[@]}" -destination "generic/platform=iOS Simulator" build
app="$PWD/.build/Build/Products/Release-iphonesimulator/RemoteBrowser.app"
test -x "$app/RemoteBrowser"
ditto -c -k --keepParent "$app" "$out/RemoteBrowser-Simulator.zip"
python3 verify.py simulator "$out/RemoteBrowser-Simulator.zip"
if [[ ${1:-} != --smoke ]]; then exit 0; fi

# Use installed runtimes. Do not shut down a simulator the developer already had open.
smoke() {
  local family="$1" screenshot="$2" device state
  read -r device state < <(xcrun simctl list devices available -j | python3 -c '
import json,sys
devices = [d for group in json.load(sys.stdin)["devices"].values()
           for d in group if d["name"].startswith(sys.argv[1])]
if not devices:
    sys.exit("No available simulator for " + sys.argv[1])
device = next((d for d in devices if d["state"] == "Booted"), devices[-1])
print(device["udid"], device["state"])' "$family")
  xcrun simctl bootstatus "$device" -b
  xcrun simctl install "$device" "$app"
  xcrun simctl launch "$device" io.github.stdll00.remote-browser.preview
  sleep 4
  xcrun simctl io "$device" screenshot "$out/$screenshot"
  xcrun simctl terminate "$device" io.github.stdll00.remote-browser.preview
  if [[ "$state" == Shutdown ]]; then xcrun simctl shutdown "$device"; fi
}
smoke iPhone connection.png
smoke iPad connection-ipad.png
