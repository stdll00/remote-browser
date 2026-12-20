#!/usr/bin/env bash
# Runs from the extracted host archive, including on macOS with Docker Desktop.
set -euo pipefail
cd "$(dirname "$0")"
case "${1:-}" in
  ""|--nvidia) ;;
  *) echo "Usage: ./start.sh [--nvidia]" >&2; exit 1 ;;
esac
platform=$(cat PLATFORM)
if [[ $(docker version --format '{{.Server.Os}}/{{.Server.Arch}}') != "$platform" ]]; then
  echo "This bundle requires a $platform Docker engine. Check Docker Desktop and your current Docker context." >&2
  exit 1
fi
docker image load --input images.tar
exec ./scripts/bootstrap.sh --prebuilt "$@"
