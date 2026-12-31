"""Populate src from pinned Git blobs. Never check out a campaign's working tree."""
from pathlib import Path
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile


def stage(root, commit, shadow, source_tree):
    git = ["git", "--no-replace-objects", "-C", str(root)]
    def read(*args):
        return subprocess.check_output([*git, *args])

    if not re.fullmatch("[a-f0-9]{40}", commit) or read("rev-parse", "HEAD").decode().strip() != commit:
        raise ValueError("Unexpected campaign revision")
    if shadow and (not re.fullmatch("[a-f0-9]{40}", source_tree) or
                   read("rev-parse", commit + ":src").decode().strip() != source_tree):
        raise ValueError("Unrecognized Shadow Legacy tools. Update the launcher.")
    artwork = set()
    if not shadow:
        manifest = json.loads((root / "orre.json").read_text(encoding="utf-8"))
        artwork = {manifest.get(field) for field in ("logo", "background")}
        artwork.difference_update("src/" + name for name in manifest["outputs"])
    entries = read("ls-tree", "-rz", commit, "--", "src").split(b"\0")
    # Stream the actual blobs. Git attributes, export substitutions, smudge
    # filters, submodules and paths outside src have no role in the build.
    with tempfile.TemporaryDirectory(dir=root) as scratch:
        with subprocess.Popen([*git, "cat-file", "--batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as cat:
            for entry in entries:
                if not entry:
                    continue
                meta, name = entry.decode().split("\t", 1)
                mode, kind, oid = meta.split()
                if name.startswith("src/orre-sdk/") or (shadow and (name.endswith(".sh") or name == "src/README.md")):
                    continue
                if kind != "blob" or mode != "100644" or not name.startswith("src/"):
                    raise ValueError(f"Expected ordinary source files: {name}")
                # The shelf loads PNGs from the selected commit independently.
                if name in artwork and name.lower().endswith(".png"):
                    continue
                if not shadow and not re.fullmatch(r"src/(?:game[.]c|game/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+[.](?:h|inc)|assets/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+[.](?:png|dat|bin|rgba))", name):
                    raise ValueError(f"Unsupported campaign source: {name}")
                target = Path(scratch) / name[4:]
                target.parent.mkdir(parents=True, exist_ok=True)
                cat.stdin.write((oid + "\n").encode())
                cat.stdin.flush()
                actual, kind, size = cat.stdout.readline().decode().split()
                if actual != oid or kind != "blob":
                    raise ValueError("Missing source blob")
                with target.open("xb") as out:
                    left = int(size)
                    while left:
                        chunk = cat.stdout.read(min(left, 1024 * 1024))
                        if not chunk:
                            raise ValueError("Truncated source")
                        out.write(chunk)
                        left -= len(chunk)
                if cat.stdout.read(1) != b"\n":
                    raise ValueError("Unexpected source data")
            cat.stdin.close()
            if cat.wait():
                raise ValueError("Cannot read campaign files")
        source = root / "src"
        if source.exists():
            shutil.rmtree(source)
        os.replace(scratch, source)


if __name__ == "__main__":
    stage(Path(sys.argv[1]), sys.argv[2], sys.argv[3] == "shadow", sys.argv[4] if len(sys.argv) > 4 else "")
