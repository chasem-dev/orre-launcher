"""Populate src from pinned Git blobs. Never check out a campaign's working tree."""
from pathlib import Path
import os
import re
import shutil
import subprocess
import sys
import tempfile


# The early access port uses first-party Python, Node and native asset generators.
# No catalog or project may opt a new revision into this exception.
SHADOW_TREE = "51a0d269772773a1d59d19fd73866a7ba3a2c9b8"


def stage(root, commit, shadow):
    git = ["git", "--no-replace-objects", "-C", str(root)]
    def read(*args):
        return subprocess.check_output([*git, *args])

    if not re.fullmatch("[a-f0-9]{40}", commit) or read("rev-parse", "HEAD").decode().strip() != commit:
        raise ValueError("Unexpected campaign revision")
    if shadow and read("rev-parse", commit + ":src").decode().strip() != SHADOW_TREE:
        raise ValueError("Unrecognized Shadow Legacy tools. Update the launcher.")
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
                if shadow and (name.endswith(".sh") or name.startswith("src/orre-sdk/") or name == "src/README.md"):
                    continue
                if kind != "blob" or mode != "100644" or not name.startswith("src/"):
                    raise ValueError(f"Expected ordinary source files: {name}")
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
    stage(Path(sys.argv[1]), sys.argv[2], sys.argv[3] == "shadow")
