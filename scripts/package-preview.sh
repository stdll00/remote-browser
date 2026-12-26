#!/usr/bin/env bash
# Stage versioned, verified artifacts for a GitHub release. Never upload signing keys.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(node -p 'require("./package.json").version')
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[a-zA-Z0-9.-]+)?$ ]]
pnpm android:build
pnpm pages:build
dir="$PWD/scripts/out/preview-$version"
mkdir -p "$dir"
cp "scripts/out/android/remote-browser-$version.apk" "$dir/"
(cd scripts/out/pages && zip -q -X - index.html mirror.html postcard.html peer.js style.css > "$dir/postcard-webrtc-$version.zip")
(cd "$dir" && sha256sum "remote-browser-$version.apk" "postcard-webrtc-$version.zip" > SHA256SUMS && sha256sum --check SHA256SUMS)
echo "Release files in $dir"
