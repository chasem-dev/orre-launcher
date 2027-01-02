"""Wire one registered game into an isolated export of the pinned engine."""
from pathlib import Path
import json
import os
import re
import shutil
import subprocess
import sys

SDK = Path(__file__).resolve().parent


def install(project, engine):
    host = engine / "host"
    manifest = json.loads((project / "orre.json").read_text(encoding="utf-8"))
    slug = manifest["id"]
    if not re.fullmatch("[a-z][a-z0-9-]{0,63}", slug) or manifest.get("recipe") != "game":
        raise ValueError("Expected a registered Orre game")
    (host / "orre_identity.h").write_text(f'#define ORRE_GAME_ID "{slug}"\n', encoding="utf-8")
    if manifest["engine"] == "colosseum":
        with (host / "orre_identity.h").open("a", encoding="utf-8") as out:
            out.write("#define ORRE_COLOSSEUM_HOST 1\n")
    for name in ("orre_game.h", "orre_runtime.c"):
        shutil.copyfile(SDK / name, host / name)
    shutil.copyfile(project / "src/game.c", host / "orre_entry.c")
    modules = project / "src/game"
    if modules.is_dir():
        shutil.copytree(modules, host / "game")
    target = manifest["engine"]
    wraps = manifest.get("wraps", [])
    # Also check older pins, which cannot declare any overrides.
    # At this point in link.py the platform and game-specific flags are final.
    link = engine / "tools/link.py"
    text = link.read_text(encoding="utf-8")
    anchor = "# sms_gx's Vulkan backend needs glslang"
    if text.count(anchor) != 1:
        raise ValueError("Linker options changed")
    shutil.copyfile(SDK / "orre_wraps.py", link.with_name("orre_wraps.py"))
    check = f"""from orre_wraps import checked_flags
WRAP += checked_flags({wraps!r}, WRAP, sh([NM, "-g", B + "/host/orre_entry.c.o"]),
                      MAC, B, funcs, gd, gwhere, hd, hwhere, libc)
"""
    link.write_text(text.replace(anchor, check + anchor), encoding="utf-8")
    if wraps:
        with (host / "orre_identity.h").open("a", encoding="utf-8") as out:
            out.write("#define ORRE_WRAPS 1\n")
    if "light" in manifest.get("graphics", []):
        if os.name != "nt" and not os.getenv("ORRE_WINDOWS"):
            raise ValueError("The scene light is only available on Windows so far")
        # Only this export of the engine is changed. git must not take it for a part of a repository around it.
        subprocess.run(["git", "-c", "core.autocrlf=false", "apply", "--whitespace=nowarn",
                        str(SDK / "light/light.patch")], cwd=engine, check=True,
                       env=dict(os.environ, GIT_CEILING_DIRECTORIES=engine.resolve().parent.as_posix()))
        shutil.copyfile(SDK / "light/orre_light.h", host / "orre_light.h")

    def hook(name, anchor, code, before=False):
        file = host / name
        old = file.read_text(encoding="utf-8")
        if old.count(anchor) != 1:
            raise ValueError(f"{target} lifecycle hook changed in {name}")
        file.write_text(old.replace(anchor, code + anchor if before else anchor + code), encoding="utf-8")

    hook("main.c", "    low_memory();", "\n    { extern void orre_boot(void); orre_boot(); }")
    if target == "colosseum":
        hook("cheathooks.c", "    const int free = free_to_walk();",
             "\n    { extern int orre_update(int); if (orre_update(free)) return 0; }")
        # Report the final result after the engine applies co-op and recovery hooks.
        hook("coop.c", "    return result;\n}",
             "    { extern void orre_result(u32,u32); orre_result(id,result); }\n", True)
        return
    if target != "xd":
        raise ValueError("Unknown game engine")
    shutil.copyfile(SDK / "render.patch", engine / "patches/series-xd/9990-orre-render.patch")
    hook("xd/warp.c", "s32 __wrap_heroMoveMain(void)\n{",
         "\n    { extern int orre_update(int), colo_xd_free_to_walk(void);"
         " if (orre_update(colo_xd_free_to_walk())) return 0; }")
    hook("xd/coop.c", "u8 __wrap_GSfloorChange(u32 id)\n{",
         "\n    { extern u32 orre_floor(u32); id = orre_floor(id); }")
    hook("xd/hqmusic.c", "    const u8 played = __real_floorSound_playSound();",
         "    { extern int orre_owns_floor(u32); if (orre_owns_floor(floor)) return 0; }\n", True)
    hook("xd/coop.c", "    const u32 r = __real_fightEncount(id);",
         "\n    { extern void orre_result(u32,u32); orre_result(id,r); }")
    hook("audio.c", "    colo_gba_mix(buf, BLOCK_FRAMES, RATE);",
         "\n    { extern void orre_mix(s16*, int); orre_mix(buf, BLOCK_FRAMES); }")


if __name__ == "__main__":
    install(Path(sys.argv[1]), Path(sys.argv[2]))
