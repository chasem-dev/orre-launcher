"""Validate the campaign object before the pinned engine's final link."""
import re
from pathlib import Path


def entry_symbols(listing, macho):
    """Read nm -g, keeping undefined original calls separate from definitions."""
    exports, originals = {}, set()
    for line in listing.splitlines():
        fields = line.split()
        if len(fields) < 2:
            continue
        kind, name = fields[-2:]
        if macho and name.startswith("_"):
            name = name[1:]
        if name.startswith("__real_"):
            if kind != "U":
                raise ValueError("Campaigns cannot define original calls: " + name)
            originals.add(name[len("__real_"):])
        if kind != "U":
            exports[name] = kind
    if exports.get("orre_game") != "T":
        raise ValueError("Missing compiled orre_game")
    return exports, originals


def checked_flags(requested, flags, listing, macho, build, functions, game_defs,
                  game_objects, host_defs, host_objects, libc):
    """Use the active game's retail function map and object ownership, never imports."""
    exports, originals = entry_symbols(listing, macho)
    declared = set(requested)
    compiled = set()
    for name, kind in exports.items():
        if name.startswith("__wrap_"):
            if kind != "T":
                raise ValueError("Expected a compiled wrapper function: " + name)
            compiled.add(name[len("__wrap_"):])
        # The port permits duplicate definitions at link time. Do not allow
        # direct replacement of a game, runtime or other host definition.
        if name in game_defs or name in libc or any(
                Path(p).name != "orre_entry.c.o" for p in host_objects.get(name, ())):
            raise ValueError("Campaign symbol conflicts with the engine: " + name)
    if compiled != declared:
        raise ValueError("Compiled wrappers differ from wraps: " + ", ".join(sorted(compiled ^ declared)))
    if originals - declared:
        raise ValueError("Undeclared original calls: " + ", ".join(sorted(originals - declared)))

    taken = set(re.findall(r"--wrap=(\w+)", flags))
    roots = {Path(build) / "obj" / group for group in ("game", "rel")}
    retail = set(functions.values())
    for name in requested:
        if name in taken:
            raise ValueError("The engine already wraps " + name)
        owners = game_objects.get(name, ())
        if (name not in retail or game_defs.get(name) != "T" or len(owners) != 1
                or not roots.intersection(Path(owners[0]).parents)
                or name in host_defs or name in libc or name.startswith(("__wrap_", "__real_"))
                or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,199}", name)):
            raise ValueError("Not an eligible game function: " + name)
    return "".join(",--wrap=" + name for name in requested)
