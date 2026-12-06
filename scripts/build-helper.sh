#!/usr/bin/env bash
# Copyright 2026 Carlos Fernández San Millán.
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
#
# Builds the helper program for every supported system into dist/:
#   ldap-people-photos-helper-<version>-<os>-<arch>.tar.gz (.zip on Windows)
# Usage: scripts/build-helper.sh <version>
set -euo pipefail
VERSION="${1:?usage: scripts/build-helper.sh <version>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/dist"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$OUT"
for target in darwin/arm64 darwin/amd64 linux/amd64 linux/arm64 windows/amd64 windows/arm64; do
  os="${target%/*}" arch="${target#*/}"
  name="ldap-people-photos-helper-$VERSION-$os-$arch"
  exe="ldap-people-photos-helper"; [ "$os" = windows ] && exe="$exe.exe"
  mkdir -p "$WORK/$name"
  (cd "$ROOT/helper" && CGO_ENABLED=0 GOOS="$os" GOARCH="$arch" go build -trimpath -ldflags "-s -w -X main.version=$VERSION" -o "$WORK/$name/$exe" .)
  cp "$ROOT/LICENSE" "$ROOT/docs/helper.md" "$WORK/$name/"
  if [ "$os" = windows ]; then
    (cd "$WORK" && zip -qr "$OUT/$name.zip" "$name")
  else
    tar -C "$WORK" -czf "$OUT/$name.tar.gz" "$name"
  fi
  echo "$OUT/$name"
done
