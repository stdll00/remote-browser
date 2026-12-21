#!/usr/bin/env bash
# Stage a portable Windows x64 host. Run on Linux with the built workspace.
set -euo pipefail
cd "$(dirname "$0")/.."
out="$PWD/scripts/out/windows-gpu"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
bundle="$work/remote-browser-windows-x64"
mkdir -p "$out" "$bundle/scripts" "$bundle/packages/"{gateway,viewer} "$bundle/docs" "$work/deps"

# Use the frozen dependency graph. No install scripts, dev tools or pnpm symlinks in the zip.
cp --parents package.json pnpm-lock.yaml pnpm-workspace.yaml patches/*.patch packages/*/package.json "$work/deps"
(cd "$work/deps" && pnpm --config.node-linker=hoisted --filter @mirror/gateway install --prod --frozen-lockfile --ignore-scripts)
mkdir "$bundle/node_modules"
cp -r "$work/deps/node_modules/"* "$bundle/node_modules/"
if find "$bundle" \( -name '*.node' -o -type l \) -print -quit | grep -q .; then
  echo "Unexpected platform-specific module or symlink in the portable host" >&2
  exit 1
fi
cp -r packages/gateway/dist "$bundle/packages/gateway/"
cp -r packages/viewer/dist "$bundle/packages/viewer/"
cp scripts/native-gpu.mjs "$bundle/scripts/"
cp LICENSE NOTICE THIRD_PARTY_NOTICES.md "$bundle/"
cp docs/{gpu,security,microphone,deployment,containers}.md "$bundle/docs/"
cp deploy/windows-gpu/*.cmd "$bundle/"
git rev-parse HEAD > "$bundle/REVISION"

# Pin the Windows runtime to the project Node version and verify before extracting.
runtime="node-v$(cat .nvmrc)-win-x64"
curl --fail --silent --show-error --location --retry 3 --proto '=https' \
  "https://nodejs.org/dist/v$(cat .nvmrc)/$runtime.zip" -o "$work/node.zip"
echo "7df0bc9375723f4a86b3aa1b7cc73342423d9677a8df4538aca31a049e309c29  $work/node.zip" | sha256sum --check
unzip -p "$work/node.zip" "$runtime/node.exe" > "$bundle/node.exe"
unzip -p "$work/node.zip" "$runtime/LICENSE" > "$bundle/NODE-LICENSE"
cd "$work"
zip -q -X -r windows-gpu.zip remote-browser-windows-x64
mv windows-gpu.zip "$out/"
cd "$out"
sha256sum windows-gpu.zip > windows-gpu.zip.sha256
sha256sum -c windows-gpu.zip.sha256
