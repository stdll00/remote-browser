#!/usr/bin/env bash
# Build and test the exact downloadable host bundle on a native Linux Docker host.
set -euo pipefail
cd "$(dirname "$0")/.."
arch=${1:?Specify the target Docker architecture}
[[ $arch == arm64 || $arch == amd64 ]]
platform="linux/$arch"
[[ $(docker version --format '{{.Server.Os}}/{{.Server.Arch}}') == "$platform" ]] || {
  echo "A native $platform Docker engine is required." >&2
  exit 1
}
version=$(node -p 'require("./package.json").version')
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[a-zA-Z0-9.-]+)?$ ]]
revision=$(git rev-parse HEAD)
name="remote-browser-$version-linux-$arch"
out="$PWD/scripts/out/preview-$version"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
bundle="$work/$name"
mkdir -p "$bundle/scripts" "$bundle/docs" "$out"

# Keep runtime settings in one place. Do not bake credentials, local paths or
# build instructions into the downloadable Compose file.
docker compose --env-file /dev/null -f compose.yml config \
  --no-interpolate --no-normalize --no-path-resolution --format json |
  jq --arg platform "$platform" --arg tag "$version-$arch" '
    .services |= map_values(
      del(.build) | .image |= sub(":local$"; ":" + $tag) |
      .platform = $platform | .pull_policy = "never"
    ) |
    .services.gateway.ports = ["127.0.0.1:${REMOTE_BROWSER_PORT:-8080}:3000"]
  ' > "$bundle/compose.yml"
grep -Fq '${MIRROR_ACCESS_PASSWORD:?' "$bundle/compose.yml"

images=()
for service in browser gateway; do
  image=$(jq -er --arg service "$service" '.services[$service].image' "$bundle/compose.yml")
  [[ $image == *":$version-$arch" ]]
  docker build --platform "$platform" -f "deploy/Dockerfile.$service" -t "$image" \
    --label "org.opencontainers.image.version=$version" \
    --label "org.opencontainers.image.revision=$revision" \
    --label "org.opencontainers.image.source=https://github.com/stdll00/remote-browser" .
  [[ $(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image") == "$platform" ]]
  images+=("$image")
done

printf '%s\n' "$platform" > "$bundle/PLATFORM"
printf 'Source commit %s\n' "$revision" > "$bundle/IMAGES.txt"
for image in "${images[@]}"; do
  printf '%s %s\n' "$image" "$(docker image inspect --format '{{.Id}}' "$image")" >> "$bundle/IMAGES.txt"
done
docker image save -o "$bundle/images.tar" "${images[@]}"
cp compose.nvidia.yml LICENSE NOTICE THIRD_PARTY_NOTICES.md "$bundle/"
cp docs/{containers,security,deployment,microphone,gpu,sign-in}.md "$bundle/docs/"
cp scripts/bootstrap.sh "$bundle/scripts/"
cp deploy/start-bundle.sh "$bundle/start.sh"
cp deploy/start-bundle.ps1 "$bundle/start.ps1"
tar -C "$work" -cf - "$name" | gzip -1 > "$out/$name.tar.gz"
(cd "$out" && sha256sum "$name.tar.gz" > "$name.tar.gz.sha256" && sha256sum --check "$name.tar.gz.sha256")

# Exercise the archive from a clean directory, without access to the checkout's
# Dockerfiles. Only the explicitly staged files above may enter the release.
mkdir "$work/test"
tar -xzf "$out/$name.tar.gz" -C "$work/test"
smoke="$PWD/scripts/compose-smoke.sh"
(cd "$work/test/$name" && bash "$smoke" --bundle)
cat "$bundle/IMAGES.txt" "$out/$name.tar.gz.sha256"
