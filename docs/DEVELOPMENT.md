# Building from source

## Web editor

    npm ci
    npm run dev        # http://localhost:5173, add ?demo for the virtual synth
    npm test           # also fails when the tests outgrow 35% of the app
    npm run check      # svelte-check and tsc
    npm run build
    npm run preview    # serves the built editor and prints its address

`npm test` needs no files from anyone else. `npm run test:vendor` checks the protocol code against
Kiwitechnics' factory patch file; run `scripts/fetch-ref.sh` first to download it into `ref/`, which is not
committed.

The protocol follows the SysEx tables in the Kiwi-106 Upgrade User Manual v207 (pages 46-55).

## Desktop app

The same editor in a [Tauri](https://v2.tauri.app/) window with native MIDI (`src-tauri/`). It needs Rust 1.95 or
newer and the [Tauri system packages](https://v2.tauri.app/start/prerequisites/); on Linux also the ALSA
development package (`libasound2-dev`).

    npm run tauri dev
    npm run tauri build
    cd src-tauri && cargo test    # Linux; needs the ALSA sequencer, uses virtual ports only

Debug builds, and builds with `--features test-hooks`, read `KIWI106_PORT_PREFIX`, which hides every port whose
name does not start with it. Set it when testing with a real instrument connected.

## Plugin

The same editor as a VST3, and an AU on a Mac, in `plugin/`. It needs CMake, Ninja and a C++20 compiler. Releases
carry it as separate downloads. Building, installing, testing and known problems: [plugin/README.md](../plugin/README.md).

`scripts/package-plugin.py <build folder> <output folder>` packs a Release build into the download for the system it runs
on, with a README.txt and the license texts. On a Mac it signs ad hoc; its comment names the variables for Developer ID
signing and notarization. A new JUCE module or native library needs its license added to the script.

## Third-party notices

After a dependency change, run `scripts/gen-third-party.py > THIRD-PARTY-LICENSES.md`. CI fails when it is stale.

## Web version

The Pages workflow publishes `main` to GitHub Pages. The repository's Pages source must be set to
**GitHub Actions**.

## Releasing

1. Set the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`. Then run `npm install --package-lock-only`
   and `cargo update --workspace --offline` in `src-tauri/`, so both lock files follow.
2. Give the Unreleased part of `CHANGELOG.md` a `## [<version>] - <date>` heading. It becomes the release notes.
   Add a `<release>` to the metainfo file in `src-tauri/linux/`, with `~` where the version has `-`.
3. Push the commit to a branch and wait for CI to pass. Then push a `v<version>` tag on it. Not `main` yet: that publishes
   the site, whose download links must work.
4. The Release workflow tests, then builds the installers and the plugin downloads into a draft prerelease. It takes
   10 to 20 minutes, longer when Apple's notary service is slow.
5. Check the draft, all with the new version:
   - the editor: AppImage, `.deb`, `.rpm`, Windows installer and Mac `.dmg`
   - the plugin: `kiwi106-editor-plugin_<version>_amd64.tar.gz` (Linux), `Kiwi-106.Editor.Plugin_<version>_x64.zip`
     (Windows) and `Kiwi-106.Editor.Plugin_<version>_universal.zip` (Mac)

   Start one of the editors, and open one of the plugins in a DAW.
6. Publish it: `gh release edit v<version> --draft=false`. Leave it marked as a prerelease while the project is in beta.
7. Push `main`, and look at the site.

New features raise the middle number (0.1 to 0.2). Fixes alone raise the beta number.
