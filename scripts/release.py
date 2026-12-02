#!/usr/bin/env python3
"""Package verified web/API/Android outputs."""
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile


def git(*args):
    return subprocess.check_output(["git", *args], text=True, timeout=30).strip()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def source():
    sha = os.environ["SOURCE_SHA"]
    if not re.fullmatch(r"[0-9a-f]{40}", sha) or git("rev-parse", "HEAD") != sha:
        raise SystemExit("Release source differs from the event commit")
    version = re.search(r"versionName '([0-9]+\.[0-9]+\.[0-9]+)'", Path("android/app/build.gradle").read_text()).group(1)
    return sha, version


def package(output):
    sha, version = source()
    output.mkdir(mode=0o700)
    release = Path(".release")
    # The existing packager verifies the input APK hash and retains all notices.
    subprocess.run(["node", "scripts/build-release.mjs"], check=True, timeout=60)
    checksums = (release / "SHA256SUMS").read_text().splitlines()
    actual = {str(p.relative_to(release)) for p in release.rglob("*") if p.is_file()} - {"SHA256SUMS"}
    listed = set()
    for line in checksums:
        expected, name = line.split("  ", 1)
        if name in listed or name not in actual or digest((release / name).read_bytes()) != expected:
            raise SystemExit("Website release checksums differ")
        listed.add(name)
    if listed != actual or json.loads((release / "public/release.json").read_text())["revision"] != sha:
        raise SystemExit("Website release manifest differs")
    metadata = json.loads((release / "public/downloads/android-release.json").read_text())
    if metadata["version"] != version or metadata["git_sha"] != sha:
        raise SystemExit("Android metadata differs from this build")
    apk = release / "public/downloads" / metadata["filename"]
    (output / apk.name).write_bytes(apk.read_bytes())
    (output / "android-release.json").write_text(json.dumps(metadata, indent=2) + "\n")
    with tarfile.open(output / ("audio-science-" + version + "-website.tar.gz"), "w:gz") as archive:
        archive.add(release, arcname="audio-science")
    raw = subprocess.check_output(["git", "archive", "--format=tar", "--prefix=audio-science/", "HEAD"], timeout=30)
    # Verify exact tracked names/blobs before distributing source.
    tracked = git("ls-tree", "-r", "--name-only", "HEAD").splitlines()
    with tarfile.open(fileobj=io.BytesIO(raw)) as archive:
        files = [m for m in archive.getmembers() if not m.isdir()]
        if any(not m.isfile() for m in files) or {m.name.removeprefix("audio-science/") for m in files} != set(tracked):
            raise SystemExit("Source archive paths differ")
        for member in files:
            name = member.name.removeprefix("audio-science/")
            if archive.extractfile(member).read() != subprocess.check_output(["git", "show", "HEAD:" + name], timeout=30):
                raise SystemExit("Source archive blob differs")
    (output / ("audio-science-" + version + "-source.tar.gz")).write_bytes(gzip.compress(raw, mtime=0))
    info = {"schema_version": 1, "source_sha": sha, "version": version,
            "run_id": metadata["ci_run_id"], "android_signing": metadata["signing"]}
    (output / "build-info.json").write_text(json.dumps(info, indent=2) + "\n")
    names = sorted(p.name for p in output.iterdir())
    (output / "SHA256SUMS").write_text("".join(digest((output / name).read_bytes()) + "  " + name + "\n" for name in names))
    print((output / "SHA256SUMS").read_text(), end="")


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] != "package":
        raise SystemExit("Usage: release.py package OUTPUT_DIRECTORY")
    package(Path(sys.argv[2]))
