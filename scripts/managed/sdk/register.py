"""Wire one registered game into an isolated export of the pinned XD engine."""
from pathlib import Path
import json
import re
import shutil
import sys

SDK = Path(__file__).resolve().parent


def install(project, engine):
    host = engine / "host"
    manifest = json.loads((project / "orre.json").read_text(encoding="utf-8"))
    slug = manifest["id"]
    if not re.fullmatch("[a-z][a-z0-9-]{0,63}", slug) or manifest.get("recipe") != "game":
        raise ValueError("Expected a registered Orre game")
    (host / "orre_identity.h").write_text(f'#define ORRE_GAME_ID "{slug}"\n', encoding="utf-8")
    for name in ("orre_game.h", "orre_runtime.c"):
        shutil.copyfile(SDK / name, host / name)
    shutil.copyfile(project / "src/game.c", host / "orre_entry.c")
    modules = project / "src/game"
    if modules.is_dir():
        shutil.copytree(modules, host / "game")
    shutil.copyfile(SDK / "render.patch", engine / "patches/series-xd/9990-orre-render.patch")

    def hook(name, anchor, code, before=False):
        file = host / name
        old = file.read_text(encoding="utf-8")
        if old.count(anchor) != 1:
            raise ValueError(f"XD lifecycle hook changed in {name}")
        file.write_text(old.replace(anchor, code + anchor if before else anchor + code), encoding="utf-8")

    hook("main.c", "    low_memory();", "\n    { extern void orre_boot(void); orre_boot(); }")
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
