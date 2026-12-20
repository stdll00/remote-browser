#!/usr/bin/env bash
# Xcode and XcodeGen on macOS. No developer signing identity required for the Simulator.
set -euo pipefail
cd "$(dirname "$0")"
out="$PWD/../scripts/out/ios"
mkdir -p "$out"
swiftc Sources/Gateway.swift Tests/main.swift -o "$out/origin-tests"
"$out/origin-tests"
xcodegen generate
xcodebuild -project RemoteBrowser.xcodeproj -scheme RemoteBrowser -configuration Release \
  -destination "generic/platform=iOS Simulator" -derivedDataPath "$PWD/.build" \
  -quiet build
app="$PWD/.build/Build/Products/Release-iphonesimulator/RemoteBrowser.app"
test -x "$app/RemoteBrowser"
ditto -c -k --keepParent "$app" "$out/RemoteBrowser-Simulator.zip"
if [[ ${1:-} != --smoke ]]; then exit 0; fi

# Pick an installed iPhone without tying CI to a particular Xcode runtime.
device=$(xcrun simctl list devices available -j | python3 -c '
import json,sys
print(next(d["udid"] for group in json.load(sys.stdin)["devices"].values()
           for d in group if d["name"].startswith("iPhone")))')
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
xcrun simctl launch "$device" io.github.stdll00.remote-browser.preview
sleep 4
xcrun simctl io "$device" screenshot "$out/connection.png"
xcrun simctl terminate "$device" io.github.stdll00.remote-browser.preview
