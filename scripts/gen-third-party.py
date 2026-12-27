#!/usr/bin/env python3
"""Writes THIRD-PARTY-LICENSES.md: every Rust crate linked into the Linux, Windows and macOS builds and
every npm package built into the page, with the license each declares and the license files in its
source, and checks that each can be used in a program under GPL-3.0-or-later.

Usage:
  scripts/gen-third-party.py > THIRD-PARTY-LICENSES.md
  scripts/gen-third-party.py --check     fail if the committed file is out of date

Exits 1 and lists the crates on stderr when a license is not on the compatible list.
Needs `npm ci` and a populated cargo registry (run `cargo fetch` first).
"""
import hashlib
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUTPUT = os.path.join(ROOT, "THIRD-PARTY-LICENSES.md")
LICENSE_FILE = re.compile(r"^(LICEN[CS]E|COPYING|UNLICENSE|NOTICE)", re.I)
CRATE_DIR = os.path.join(ROOT, "src-tauri")
OWN_CRATES = {"kiwi106-editor"}
TARGETS = ["x86_64-unknown-linux-gnu", "x86_64-pc-windows-msvc", "x86_64-apple-darwin", "aarch64-apple-darwin"]
# The packages whose code ends up in the built page.
NPM_PACKAGES = ["@tauri-apps/api", "svelte"]

# Licenses whose terms allow linking into a GPL-3.0-or-later program. Permissive ones
# need only their notice kept; MPL-2.0 files stay under MPL-2.0 (no changes are made to
# them here); LGPL and GPL-3 are fine with GPL-3.
COMPATIBLE = {
    "0BSD", "Apache-2.0", "Apache-2.0 WITH LLVM-exception", "BSD-2-Clause", "BSD-3-Clause",
    "BSL-1.0", "CC0-1.0", "ISC", "MIT", "MIT-0", "MPL-2.0", "Unicode-3.0", "Unicode-DFS-2016",
    "Unlicense", "Zlib", "OFL-1.1", "LGPL-2.1-or-later", "LGPL-3.0-or-later",
    "GPL-3.0-or-later", "GPL-3.0-only", "CDLA-Permissive-2.0",
}


def run(*args):
    return subprocess.run(args, cwd=CRATE_DIR, check=True, capture_output=True, text=True).stdout


def linked_crates():
    found = set()
    for target in TARGETS:
        out = run("cargo", "tree", "--locked", "-e", "normal", "--target", target, "--prefix", "none", "--format", "{p}")
        found |= {m.groups() for m in map(lambda l: re.match(r"(\S+) v(\S+)", l), out.splitlines()) if m}
    return found


# For crates with no license field: what their license file says, by a phrase from it.
TEXT_SIGNATURES = [
    ("Mozilla Public License Version 2.0", "MPL-2.0"),
    ("free and unencumbered software released into the public domain", "Unlicense"),
    ("Permission is hereby granted, free of charge", "MIT"),
    ("Apache License", "Apache-2.0"),
    ("GNU GENERAL PUBLIC LICENSE\n                       Version 3", "GPL-3.0-only"),
]


def license_from_text(bodies):
    for signature, spdx in TEXT_SIGNATURES:
        if any(signature in b for b in bodies):
            return spdx + " (from license text)"
    return "see license text"


def license_ok(expr):
    expr = expr.removesuffix(" (from license text)")
    """True when the SPDX expression offers at least one compatible choice."""
    tokens = re.findall(r"\(|\)|[^\s()]+", expr.replace("/", " OR "))
    pos = 0

    def parse_or():
        nonlocal pos
        ok = parse_and()
        while pos < len(tokens) and tokens[pos].upper() == "OR":
            pos += 1
            ok = parse_and() or ok
        return ok

    def parse_and():
        nonlocal pos
        ok = parse_term()
        while pos < len(tokens) and tokens[pos].upper() == "AND":
            pos += 1
            ok = parse_term() and ok
        return ok

    def parse_term():
        nonlocal pos
        if tokens[pos] == "(":
            pos += 1
            ok = parse_or()
            pos += 1
            return ok
        name = tokens[pos]
        pos += 1
        if pos + 1 < len(tokens) and tokens[pos].upper() == "WITH":
            name += " WITH " + tokens[pos + 1]
            pos += 2
        return name in COMPATIBLE

    return parse_or()


def license_files(manifest):
    """License files next to the manifest, else in the nearest parent that has some
    (workspace crates keep them at the repository root), plus any shipped with bundled C
    sources (rusqlite's SQLite is public domain and says so in its own notice)."""
    d = os.path.dirname(manifest)
    nested = []
    for sub in ("vendor", "third_party", "thirdparty", "deps", "res"):
        for dirpath, dirs, names in os.walk(os.path.join(d, sub)):
            dirs.sort()
            if dirpath[len(d):].count(os.sep) > 4:
                dirs[:] = []
            nested += [os.path.join(dirpath, n) for n in sorted(names) if LICENSE_FILE.match(n)]
    return nested + _own_license_files(d)


def _own_license_files(d):
    for _ in range(4):
        # A crate vendored inside this repository must not pick up the program's own LICENSE.
        if d == ROOT:
            break
        found = sorted(f for f in os.listdir(d) if LICENSE_FILE.match(f) and os.path.isfile(os.path.join(d, f)))
        if found:
            return [os.path.join(d, f) for f in found]
        if os.path.exists(os.path.join(d, ".git")):
            break
        d = os.path.dirname(d)
    return []


def npm_packages():
    for name in NPM_PACKAGES:
        d = os.path.join(ROOT, "node_modules", name)
        with open(os.path.join(d, "package.json"), encoding="utf-8") as f:
            p = json.load(f)
        yield name, p["version"], p.get("license", "see license text"), _own_license_files(d)


def render():
    wanted = linked_crates()
    meta = json.loads(run("cargo", "metadata", "--locked", "--format-version", "1"))
    crates = []
    for p in meta["packages"]:
        if (p["name"], p["version"]) in wanted and p["name"] not in OWN_CRATES:
            files = license_files(p["manifest_path"])
            lic = p.get("license") or license_from_text(
                [open(f, encoding="utf-8", errors="replace").read() for f in files])
            crates.append((p["name"], p["version"], lic, files))
    texts, flagged = {}, []
    out = ["# Third-party licenses\n",
           "Generated by `scripts/gen-third-party.py`. Lists the Rust crates linked into the desktop app and the "
           "npm packages built into its page, with the license each declares and the license files in its source.\n",
           "The Kiwi-106 Editor itself is GPL-3.0-or-later (see `LICENSE`). Its icons were drawn for it.\n"]
    for title, items in (("Crates", sorted(crates)), ("npm packages", sorted(npm_packages()))):
        out += [f"## {title}\n", "| Name | Version | License | Text |\n|---|---|---|---|"]
        for name, ver, lic, files in items:
            if not license_ok(lic):
                flagged.append(f"{name} {ver}: {lic}")
            links = []
            for f in files:
                body = open(f, encoding="utf-8", errors="replace").read().strip()
                h = hashlib.sha256(body.encode()).hexdigest()[:12]
                texts.setdefault(h, [body, []])[1].append(f"{name} {ver}")
                links.append(f"[{h}](#text-{h})")
            out.append(f"| {name} | {ver} | {lic} | {', '.join(links) or '-'} |")
        out.append("")
    out.append("## License texts\n")
    for h, (body, users) in sorted(texts.items()):
        out.append(f'<a id="text-{h}"></a>\n### Text {h}\n')
        out.append("Used by: " + ", ".join(users) + "\n")
        out.append("```text\n" + body + "\n```\n")
    return "\n".join(out), flagged


def main():
    text, flagged = render()
    for line in flagged:
        print(f"NOT ON THE COMPATIBLE LIST: {line}", file=sys.stderr)
    if "--check" in sys.argv:
        if open(OUTPUT, encoding="utf-8").read() != text + "\n":
            print("THIRD-PARTY-LICENSES.md is out of date; run scripts/gen-third-party.py", file=sys.stderr)
            return 1
    else:
        print(text)
    return 1 if flagged else 0


if __name__ == "__main__":
    sys.exit(main())
