#!/usr/bin/env bash
# Downloads the Kiwitechnics factory patch file the tests read into ref/, which is never committed.
set -euo pipefail
cd "$(dirname "$0")/.."

url=https://www.kiwitechnics.com/downloads/Kiwi-106/K106_P207_B203_Build1.zip
file='K106 All Groups.syx'
sha=1f2597db3d35caaf96ce435146d86d1deaefd8805ec0afb904d1b0c5e19be623

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL --retry 3 -o "$tmp/firmware.zip" "$url"
unzip -q "$tmp/firmware.zip" "$file" -d "$tmp"
echo "$sha  $tmp/$file" | sha256sum -c --quiet
mkdir -p ref
mv "$tmp/$file" "ref/$file"
