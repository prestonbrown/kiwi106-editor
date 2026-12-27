#!/usr/bin/env python3
"""Packs a built plugin into its download, for the system this runs on.

Usage:
  scripts/package-plugin.py <cmake build folder> <output folder>

The build must be a Release build. The archive holds the plugin, README.txt and the license texts
of what is linked into it.

On a Mac the bundles are signed here:
  MACOS_SIGN_IDENTITY    a Developer ID Application identity; unset signs ad hoc
  MACOS_NOTARY_PROFILE   a `notarytool store-credentials` profile; set, the bundles are notarized and stapled
  MACOS_NOTARY_KEYCHAIN  the keychain holding that profile, when it is not the default one
"""
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PRODUCT = "Kiwi-106 Editor"
VST3 = f"{PRODUCT}.vst3"
AU = f"{PRODUCT}.component"
REPOSITORY = "https://github.com/prestonbrown/kiwi106-editor"
MANUAL = "https://prestonbrown.github.io/kiwi106-editor/manual/#plugin"

# The license files inside JUCE for the code in the plugin: name in the download, path under modules/.
JUCE_LICENSES = {
    "VST3-SDK.txt": "juce_audio_processors_headless/format_types/VST3_SDK/LICENSE.txt",
    "FLAC.txt": "juce_audio_formats/codecs/flac/Flac Licence.txt",
    "Ogg-Vorbis.txt": "juce_audio_formats/codecs/oggvorbis/Ogg Vorbis Licence.txt",
    "libjpeg.txt": "juce_graphics/image_formats/jpglib/README",
    "libpng.txt": "juce_graphics/image_formats/pnglib/LICENSE",
    "zlib.txt": "juce_core/zip/zlib/LICENSE",
    "HarfBuzz.txt": "juce_graphics/fonts/harfbuzz/COPYING",
    "SheenBidi.txt": "juce_graphics/unicode/sheenbidi/LICENSE",
}
AU_LICENSE = {"AudioUnitSDK.txt": "juce_audio_plugin_client/AU/AudioUnitSDK/LICENSE.txt"}


def cmake_cache(build):
    with open(os.path.join(build, "CMakeCache.txt"), encoding="utf-8") as f:
        entries = (line.rstrip("\n").split("=", 1) for line in f if "=" in line and not line.startswith(("#", "//")))
        return {key.split(":")[0]: value for key, value in entries}


def npm_packages():
    """The packages built into the page, as scripts/gen-third-party.py lists them."""
    spec = importlib.util.spec_from_file_location("third_party", os.path.join(ROOT, "scripts", "gen-third-party.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.npm_packages()


def read(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        return f.read()


def write_licenses(folder, cache):
    os.mkdir(folder)
    juce = cache["JUCE_SOURCE_DIR"]
    files = {
        "GPL-3.0.txt": os.path.join(ROOT, "LICENSE"),
        "AGPL-3.0.txt": os.path.join(ROOT, "plugin", "licenses", "AGPL-3.0.txt"),
        "JUCE.md": os.path.join(juce, "LICENSE.md"),
    }
    inside = dict(JUCE_LICENSES, **(AU_LICENSE if sys.platform == "darwin" else {}))
    files.update({name: os.path.join(juce, "modules", path) for name, path in inside.items()})
    if sys.platform == "win32":
        packages = cache["JUCE_WEBVIEW2_PACKAGE_LOCATION"]
        found = [n for n in os.listdir(packages) if n.startswith("Microsoft.Web.WebView2.")]
        if len(found) != 1:
            sys.exit(f"Expected one WebView2 package in {packages}, found {len(found)}")
        files["WebView2.txt"] = os.path.join(packages, found[0], "LICENSE.txt")
    for name, source in files.items():
        shutil.copyfile(source, os.path.join(folder, name))
    for name, version, _, sources in npm_packages():
        if not sources:
            sys.exit(f"No license file for the npm package {name}")
        with open(os.path.join(folder, name.lstrip("@").replace("/", "-") + ".txt"), "w", encoding="utf-8") as f:
            f.write(f"{name} {version}\n\n" + "\n\n".join(read(s).strip() for s in sources) + "\n")


def readme(version, notarized):
    if sys.platform == "linux":
        title = "VST3 for Linux (x86_64)"
        install = [f'Copy "{VST3}" to ~/.vst3']
        notes = ["The window needs WebKitGTK 4.1. If it stays empty, install libwebkit2gtk-4.1-0",
                 "(Fedora: webkit2gtk4.1)."]
    elif sys.platform == "win32":
        title = "VST3 for Windows (x64)"
        install = [f'Copy the folder "{VST3}" to C:\\Program Files\\Common Files\\VST3']
        notes = ["Not tested with a synth or a music program yet. It is not signed."]
    else:
        title = "VST3 and AU for macOS (Apple silicon and Intel)"
        install = [f'Copy "{VST3}" to ~/Library/Audio/Plug-Ins/VST3',
                   f'Copy "{AU}" to ~/Library/Audio/Plug-Ins/Components']
        notes = [] if notarized else [
            "This build is not notarized. After copying, run this in Terminal for each one:",
            "xattr -dr com.apple.quarantine <the copied file>"]
    return "\n".join([
        f"Kiwi-106 Editor plugin {version}, {title}",
        "Unofficial. It controls a Kiwi-106 from a music program and makes no sound of its own.",
        "",
        *install,
        "Then restart your music program.",
        "",
        "It needs a real Kiwi-106 with both MIDI cables connected.",
        *notes,
        "",
        f"Manual: {MANUAL}",
        f"Source code: {REPOSITORY}/tree/v{version}",
        "",
        'License: GPL-3.0-or-later. Built with JUCE, used under the AGPLv3. The license texts are in "licenses".',
        "This software is based in part on the work of the Independent JPEG Group.",
        "VST is a registered trademark of Steinberg Media Technologies GmbH.",
        "",
    ])


def run(*args):
    done = subprocess.run(args, capture_output=True, text=True)
    if done.returncode:
        sys.exit(f"{' '.join(args[:3])} failed ({done.returncode}):\n{done.stdout}{done.stderr}")
    return done.stdout


def sign(bundles, scratch):
    """Signs the Mac bundles, and notarizes and staples them when a profile is given. True if notarized."""
    for bundle in bundles:
        binary = os.path.join(bundle, "Contents", "MacOS", PRODUCT)
        archs = set(run("lipo", "-archs", binary).split())
        if not {"arm64", "x86_64"} <= archs:
            sys.exit(f"{os.path.basename(bundle)} holds only: {' '.join(sorted(archs))}")

    identity = os.environ.get("MACOS_SIGN_IDENTITY")
    options = ["--sign", identity, "--options", "runtime", "--timestamp"] if identity else ["--sign", "-"]
    for bundle in bundles:
        run("codesign", "--force", *options, bundle)
        run("codesign", "--verify", "--strict", bundle)

    profile = os.environ.get("MACOS_NOTARY_PROFILE")
    if not (identity and profile):
        print("Not notarized" if identity else "Signed ad hoc, not notarized")
        return False

    login = ["--keychain-profile", profile]
    if os.environ.get("MACOS_NOTARY_KEYCHAIN"):
        login += ["--keychain", os.environ["MACOS_NOTARY_KEYCHAIN"]]
    upload = os.path.join(scratch, "upload")
    os.mkdir(upload)
    for bundle in bundles:
        run("ditto", bundle, os.path.join(upload, os.path.basename(bundle)))
    run("ditto", "-c", "-k", upload, upload + ".zip")
    result = json.loads(run("xcrun", "notarytool", "submit", upload + ".zip", "--wait", "--output-format", "json", *login))
    if result.get("status") != "Accepted":
        print(run("xcrun", "notarytool", "log", result["id"], *login))
        sys.exit(f"Notarization: {result.get('status')}")
    for bundle in bundles:
        run("xcrun", "stapler", "staple", bundle)
        run("xcrun", "stapler", "validate", bundle)
    print("Signed, notarized and stapled")
    return True


def main():
    sys.dont_write_bytecode = True  # loading gen-third-party.py would leave a cache in scripts/
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    build, out = (os.path.abspath(p) for p in sys.argv[1:])
    cache = cmake_cache(build)
    with open(os.path.join(ROOT, "package.json"), encoding="utf-8") as f:
        version = json.load(f)["version"]
    # Release asset names, without spaces: GitHub turns those into dots.
    stem = {"linux": f"kiwi106-editor-plugin_{version}_amd64",
            "win32": f"Kiwi-106.Editor.Plugin_{version}_x64",
            "darwin": f"Kiwi-106.Editor.Plugin_{version}_universal"}[sys.platform]

    with tempfile.TemporaryDirectory() as scratch:
        stage = os.path.join(scratch, stem)
        os.mkdir(stage)
        artefacts = os.path.join(build, "Kiwi106_artefacts", "Release")
        built = [os.path.join("VST3", VST3)] + ([os.path.join("AU", AU)] if sys.platform == "darwin" else [])
        bundles = []
        for path in built:
            bundles.append(os.path.join(stage, os.path.basename(path)))
            shutil.copytree(os.path.join(artefacts, path), bundles[-1], symlinks=True)
        notarized = sys.platform == "darwin" and sign(bundles, scratch)
        write_licenses(os.path.join(stage, "licenses"), cache)
        with open(os.path.join(stage, "README.txt"), "w", encoding="utf-8",
                  newline="\r\n" if sys.platform == "win32" else "\n") as f:
            f.write(readme(version, notarized))

        os.makedirs(out, exist_ok=True)
        if sys.platform == "linux":
            archive = os.path.join(out, stem + ".tar.gz")
            with tarfile.open(archive, "w:gz") as tar:
                def anonymous(info):
                    info.uid = info.gid = 0
                    info.uname = info.gname = ""
                    return info
                tar.add(stage, stem, filter=anonymous)
        elif sys.platform == "win32":
            archive = os.path.join(out, stem + ".zip")
            with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
                for folder, _, names in os.walk(stage):
                    for name in sorted(names):
                        path = os.path.join(folder, name)
                        z.write(path, os.path.relpath(path, scratch))
        else:
            # ditto keeps the signatures and stapled tickets intact.
            archive = os.path.join(out, stem + ".zip")
            run("ditto", "-c", "-k", "--keepParent", stage, archive)
    print(archive)


if __name__ == "__main__":
    main()
