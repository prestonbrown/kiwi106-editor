#!/usr/bin/env bash
# Makes the .rpm from the binary `tauri build` left behind.
# RPM allows no '-' in a version, so a prerelease such as 0.1.0-beta.1 is packaged as version 0.1.0,
# release 0.beta.1, which sorts before the final 0.1.0.
set -euo pipefail
cd "$(dirname "$0")/.."

version=$(node -p 'require("./src-tauri/tauri.conf.json").version')
config='{}'
if [[ $version == *-* ]]; then
  config="{\"version\":\"${version%%-*}\",\"bundle\":{\"linux\":{\"rpm\":{\"release\":\"0.${version#*-}\"}}}}"
fi
npm run tauri bundle -- --bundles rpm --config "$config"
