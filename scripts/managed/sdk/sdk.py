"""Orre SDK v1. Project inspection never imports project code or sources local.env."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

SDK = Path(__file__).resolve().parent
VERSION = (SDK / "VERSION").read_text(encoding="utf-8").strip()
API = 1
RELEASE = r"([1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-beta\.([1-9][0-9]*))?"
SOURCES = {"xd": "GXXE01", "colosseum": "GC6E01", "ultra": "Ultra Sun or Ultra Moon"}
MODULE = r"game(?:[.]c|/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+[.](?:h|inc))"
ASSET = r"assets/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+[.](?:bin|dat|png|rgba)"
ARTWORK = {"logo", "background"}
PHASES = ("check", "build", "play")
GRAPHICS = ("vulkan", "light")
WRAP = r"[A-Za-z_][A-Za-z0-9_]{0,199}"
ID = r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*"
RESERVED = r"con|prn|aux|nul|com[0-9]|lpt[0-9]|colosseum|xd|legacy|constructor|shadow-legacy"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def unique(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, f"Duplicate field {key}")
        result[key] = value
    return result


def check_release(release):
    match = isinstance(release, str) and re.fullmatch(RELEASE, release)
    require(match and (not match[4] or match[3] == "0"), "Expected X.Y.Z or X.Y.0-beta.N for sdkRelease")
    require(int(match[1]) == API, f"Unsupported SDK release {release}. Use SDK major {API}.")


def artwork_paths(data):
    result = set()
    for field in ARTWORK.intersection(data):
        name = data[field]
        require(isinstance(name, str) and len(name) <= 160 and
                re.fullmatch(r"(?:[a-z0-9_-]+/)*[a-z0-9_-]+[.]png", name, re.I | re.ASCII),
                f"Expected a relative PNG path for {field}")
        require(name.split("/")[0].lower() not in ("discs", "preview"), "Keep artwork outside local folders")
        result.add(name)
    return result


def check_artwork(root, data):
    # The launcher stages only game sources. Check actual shelf files in the
    # author's checkout when validating or packaging, never as build inputs.
    paths = artwork_paths(data)
    for name in paths:
        file = root
        for part in name.split("/"):
            file = file / part
            require(not file.is_symlink(), f"Unexpected artwork link: {name}")
        require(file.is_file(), f"Missing artwork: {name}")
        require(33 <= file.stat().st_size <= 8 * 1024 * 1024, f"Invalid artwork size: {name}")
        with file.open("rb") as src:
            header = src.read(24)
        require(header[:16] == bytes.fromhex("89504e470d0a1a0a0000000d49484452") and
                all(0 < int.from_bytes(header[i:i+4], "big") <= 4096 for i in (16, 20)),
                f"Expected a PNG up to 4096 pixels per side: {name}")
    return paths


def project(root):
    require(not (root / "orre.json").is_symlink(), "Unexpected manifest link")
    data = json.loads((root / "orre.json").read_text(encoding="utf-8"), object_pairs_hook=unique)
    fields = {"sdkRelease", "sdkVersion", "id", "name", "version", "status", "engine", "recipe", "inputs", "outputs"}
    require(isinstance(data, dict) and set(data) - ARTWORK - {"wraps", "graphics"} == fields,
            f"Expected fields: {', '.join(sorted(fields))}")
    artwork_paths(data)
    require(type(data["sdkVersion"]) is int and data["sdkVersion"] == API, f"Expected sdkVersion {API}")
    check_release(data["sdkRelease"])
    require(data["sdkRelease"] in ("1.0.0-beta.2", "1.0.0-beta.3", VERSION), f"Expected SDK {VERSION}")
    if "wraps" in data or "graphics" in data:
        require(data["sdkRelease"] == "1.0.0-beta.4", "wraps and graphics require SDK Beta 4")
    require(data["engine"] in ("xd", "colosseum") and data["recipe"] == "game",
            "Expected a registered XD or Colosseum game recipe")
    require(isinstance(data["id"], str) and re.fullmatch(ID, data["id"]) and len(data["id"]) <= 64, "Invalid project id")
    require(isinstance(data["name"], str) and data["name"].strip() and len(data["name"]) <= 65
            and not re.search(r"[\x00-\x1f]", data["name"]), "Invalid project name")
    require(not re.fullmatch(RESERVED, data["id"]), "Reserved project ID")
    require(isinstance(data["version"], str) and re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", data["version"]),
            "Expected a major.minor.patch version")
    require(data["status"] in ("development", "early-access", "stable"), "Unknown release status")
    inputs = data["inputs"]
    require(isinstance(inputs, dict) and set(inputs) == set(PHASES), "Declare inputs for check, build and play")
    for phase in PHASES:
        keys = inputs[phase]
        require(isinstance(keys, list) and all(isinstance(k, str) and k in SOURCES for k in keys)
                and len(set(keys)) == len(keys), f"Invalid {phase} inputs")
    if data["engine"] == "colosseum":
        require(inputs["play"] == inputs["build"] == ["colosseum"], "Colosseum requires its own US disc only")
    require(data["engine"] in inputs["play"] and "ultra" not in inputs["play"]
            and set(inputs["build"]) >= set(inputs["play"] + inputs["check"]),
            "Build inputs must cover check and play. Play needs the selected engine disc and cannot require Ultra.")
    require(isinstance(data["outputs"], list), "Expected an outputs list")
    require(all(isinstance(name, str) and re.fullmatch(ASSET, name) for name in data["outputs"]),
            "Outputs must be data files in assets/")
    require(len(set(data["outputs"])) == len(data["outputs"]), "Duplicate output")
    wraps = data.get("wraps", [])
    require(isinstance(wraps, list) and len(wraps) <= 256 and len(set(map(str, wraps))) == len(wraps)
            and all(isinstance(name, str) and re.fullmatch(WRAP, name) for name in wraps),
            "wraps must list up to 256 different engine function names")
    graphics = data.get("graphics", [])
    require(isinstance(graphics, list) and all(isinstance(name, str) and name in GRAPHICS for name in graphics)
            and len(set(graphics)) == len(graphics), "graphics may list: " + ", ".join(GRAPHICS))
    require("light" not in graphics or ("vulkan" in graphics and data["engine"] == "xd"),
            "The scene light needs vulkan and the XD engine")
    # The linker checks the actual compiled wrappers, including macros and headers.
    sources(root, data)
    return data


def sources(root, data):
    """Only native overlays and declared data enter the build. No tools or symlinks."""
    result = {}
    base = root / "src"
    require(not base.is_symlink(), "Unexpected project link")
    require(not (root / "preview").is_symlink() and not (root / ".deps").is_symlink(), "Unexpected build link")
    artwork = artwork_paths(data)
    for file in base.rglob("*"):
        name = file.relative_to(base).as_posix()
        if root == SDK.parent.parent and (file == SDK or SDK in file.parents):
            continue
        require(not file.is_symlink(), f"Unexpected link: {name}")
        if file.is_dir():
            continue
        if "src/" + name in artwork and name not in data["outputs"]:
            continue
        require(file.is_file() and (re.fullmatch(MODULE, name) or re.fullmatch(ASSET, name)),
                f"Unsupported source: {name}")
        result[name] = file
    require("game.c" in result, "Missing src/game.c registration")
    require({k for k in result if k.startswith("assets/")} == set(data["outputs"]),
            "List every file under src/assets in outputs")
    return result


def overlay(root, data, work):
    for name, file in sources(root, data).items():
        if not name.startswith("assets/"):
            continue
        target = root / "preview" / name
        rel = target.relative_to(root)
        require(all(not (root / part).is_symlink() for part in [rel, *rel.parents]), f"Unexpected link in {name}")
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(file, target)
    subprocess.run([sys.executable, "-I", "-B", str(SDK / "register.py"), str(root), str(work)], check=True)


def check_input(key):
    value = os.getenv("ORRE_" + key.upper())
    hint = f"Set ORRE_{key.upper()} to your {SOURCES[key]} image."
    require(value and Path(value).is_file(), hint)
    with open(value, "rb") as src:
        header = src.read(512)
        if key != "ultra":
            require(len(header) == 512 and header[:6] == SOURCES[key].encode()
                    and header[28:32] == bytes.fromhex("c2339f3d")
                    and (key != "colosseum" or header[7] == 0), hint)
            return
        require(header[256:260] == b"NCSD", hint)
        src.seek(int.from_bytes(header[288:292], "little") * 512)
        partition = src.read(512)
        require(len(partition) == 512 and partition[256:260] == b"NCCH"
                and partition[336:346] in (b"CTR-P-A2AA", b"CTR-P-A2BA")
                and partition[399] & 4, "Choose a decrypted Ultra Sun or Ultra Moon cartridge image.")


def verify_outputs(root, data):
    # Direct CLI verification runs outside campaign.sh, without its platform flag.
    windows = os.getenv("ORRE_WINDOWS", "1" if os.name == "nt" else "")
    exe = data["id"] + "-" + data["engine"] + (".exe" if windows else "")
    for name in [exe] + data["outputs"]:
        file = root / "preview" / name
        require(not file.is_symlink() and file.is_file() and file.stat().st_size, f"Missing preview/{name}. Run ./orre build.")


def init(directory, engine="xd"):
    slug = directory.name
    require(re.fullmatch(ID, slug) and len(slug) <= 64 and not re.fullmatch(RESERVED, slug),
            "Use a lowercase project id, e.g. my-quest")
    require(SDK not in directory.resolve().parents, "Create the project outside the SDK folder")
    directory.mkdir()
    (directory / "src/game").mkdir(parents=True)
    shutil.copyfile(SDK.parent / "game.c", directory / "src/game.c")
    (directory / "src/assets").mkdir()
    (directory / ".gitattributes").write_text("*.c text eol=lf\n*.h text eol=lf\n", encoding="utf-8")
    data = {
        "sdkVersion": API, "sdkRelease": VERSION, "id": slug, "name": slug.replace("-", " ").title(),
        "version": "0.1.0", "status": "development", "engine": engine, "recipe": "game",
        "inputs": {"check": [], "build": [engine], "play": [engine]}, "outputs": [],
    }
    (directory / "orre.json").write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    (directory / ".gitignore").write_text(
        "/preview/\n/.deps/\n/discs/\n/local.env\n__pycache__/\n*.iso\n*.gcm\n*.3ds\n*.sav\n", encoding="utf-8")
    (directory / "discs").mkdir()
    project(directory)
    print(f"Created {directory}. Use the SDK to validate and build this project.")


def package(root, data):
    """Package committed campaign files without the SDK or local build output."""
    def git(*args):
        return subprocess.check_output(["git", "-C", str(root), *args])

    require(not git("rev-parse", "--show-prefix").strip(), "Initialize Git at the project root")
    commit = git("rev-parse", "--verify", "HEAD").decode().strip()
    entries = {"orre.json", "src", "README.md", ".gitignore", ".gitattributes", "LICENSE"}
    artwork = check_artwork(root, data)
    selected = set()
    for entry in git("ls-tree", "-rz", commit).split(b"\x00"):
        if not entry:
            continue
        meta, name = entry.decode().split("\t", 1)
        if name not in artwork and name.split("/")[0] not in entries:
            continue
        if name.startswith("src/") and name not in artwork:
            if root == SDK.parent.parent and name.startswith("src/orre-sdk/"):
                continue
            require(re.fullmatch(MODULE, name[4:]) or re.fullmatch(ASSET, name[4:]),
                    f"Remove unsupported source: {name}")
        require(meta.startswith("100644 "), f"Expected regular data: {name}")
        selected.add(name)
    require({"orre.json", "src/game.c"} <= selected, "Commit the project manifest and game entry point first")
    require(artwork <= selected, "Commit the declared artwork before packaging")
    require(not git("status", "--porcelain", "--", "orre.json", "src", *sorted(artwork)), "Commit your project source before packaging")
    stem = f'{data["id"]}-{data["version"]}'
    preview = root / "preview"
    preview.mkdir(exist_ok=True)
    target = preview / (stem + ".tar.gz")
    with tempfile.TemporaryDirectory(dir=preview) as tmp:
        archive = Path(tmp) / target.name
        subprocess.run(["git", "-C", str(root), "archive", "--format=tar.gz", "--prefix=" + stem + "/",
                        "--output=" + str(archive), commit, "--", *sorted(selected)],
                       check=True)
        os.replace(archive, target)
    print(target)


def main():
    check_release(VERSION)
    cli = argparse.ArgumentParser(description="Orre SDK · XD and Colosseum campaigns")
    cli.add_argument("--version", action="version", version=f"Orre Launcher SDK {VERSION}")
    cli.add_argument("action", choices=["validate", "init", "package", "check", "build", "play", "verify", "overlay", "engine", "graphics"])
    cli.add_argument("directory", nargs="?")
    cli.add_argument("work", nargs="?")
    cli.add_argument("--engine", choices=["xd", "colosseum"], help="Select the game host when creating a project")
    args = cli.parse_intermixed_args()
    require(args.engine is None or args.action == "init", "Only init accepts --engine")
    require(bool(args.work) == (args.action == "overlay"), "Only overlay requires a work directory")
    root = SDK.parent.parent
    if args.action == "init":
        require(args.directory, "Usage: ./orre init [--engine xd|colosseum] <new-project-folder>")
        return init(Path(args.directory).absolute(), args.engine or "xd")
    if args.directory:
        root = Path(args.directory).resolve()
    data = project(root)
    if args.action == "engine":
        print(data["engine"])
        return
    if args.action == "graphics":
        print(" ".join(data.get("graphics", [])))
        return
    if args.action == "overlay":
        return overlay(root, data, Path(args.work))
    if args.action == "package":
        return package(root, data)
    if args.action in PHASES:
        if (root / ".git").exists():
            tracked = subprocess.check_output(["git", "-C", str(root), "ls-files", "--", "preview", ".deps"])
            require(not tracked, "Remove tracked tools and build output before using the SDK")
        for key in data["inputs"][args.action]:
            check_input(key)
    if args.action in ("play", "verify"):
        verify_outputs(root, data)
    if args.action == "validate":
        check_artwork(root, data)
        print(f'{data["name"]} {data["version"]} · Orre SDK {data["sdkRelease"]} · {"XD" if data["engine"] == "xd" else "Colosseum"} campaign')
    else:
        print(data["id"])

if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        sys.exit(f"orre: {error}")
