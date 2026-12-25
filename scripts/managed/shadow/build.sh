# Launcher adapter for the frozen first-party Shadow Legacy asset pipeline.
# The project's shell scripts, local settings, CLI and SDK are never exported.
step() { echo "▶ $1"; shift; "$@"; }
work=$(realpath "$(mktemp -d "${TMPDIR:-/tmp}/legacy-build.XXXXXXXX")")
pending_pack=
cleanup() {
    if [[ -n ${pending_pack:-} ]]; then rm -f -- "$pending_pack"; fi
    rm -rf -- "$work"
}
trap cleanup EXIT
step "engine export" orre_engine "$work"
# The overlay and the checks import the art packages too.
step "python environment" orre_python
overlay() {
    python3 "$here/windcut/apply.py" "$work"
    python3 "$here/install.py" "$work"
    python3 "$here/xd/hooks.py" "$work"
    python3 -I -B "$sdk/register.py" "$project" "$work"
}
step "engine overlay" overlay
orre_sources
# Apple's linker calls section garbage collection -dead_strip.
# MinGW's PE linker keeps SEH unwind tables and global functions alive under --gc-sections.
if [[ $(uname) == Darwin ]]; then
    gc=(-Wl,-dead_strip)
    checks_gc=(-ffunction-sections -fdata-sections -Wl,-dead_strip)
elif [[ -n $LEGACY_WIN ]]; then
    gc=(-fno-asynchronous-unwind-tables -fno-unwind-tables -Wl,--gc-sections)
    checks_gc=(-fwhole-program -Wl,--stack,8388608)
else
    gc=(-Wl,--gc-sections)
    checks_gc=(-ffunction-sections -fdata-sections -Wl,--gc-sections)
fi
step "wild habitat check" node "$here/habitat.cjs" "$work" "$LEGACY_COLO"
step "compile checks" gcc -O2 "${checks_gc[@]}" -I"$work/host" "$here/checks.c" -lm -o "$work/checks"
step "heritage rooms" node "$here/heritage.cjs" "$LEGACY_COLO" "$LEGACY_XD" "$work"
step "game checks" env LEGACY_GROUND="$(winpath "$work")" "$work/checks"
step "compile XD checks" gcc -O2 -I"$work/host" "$here/xd_checks.c" -o "$work/xd_checks"
step "XD checks" "$work/xd_checks"
step "compile Wes check" gcc -O1 -DCOLO_XD=1 -ffunction-sections -fdata-sections -I"$work/host" \
    "$here/xd/wes_check.c" "$work/host/xd/packs.c" "${gc[@]}" -lm -o "$work/wes_check"
step "Wes snag throw" node "$here/xd/wes-snag.cjs" "$work/launcher" "$LEGACY_XD" "$work/wes.pkx"
step "Wes battle model" env COLO_HERO_MODEL="$(winpath "$here/models/wes")" LEGACY_WES_BATTLE="$(winpath "$work/wes.pkx")" "$work/wes_check"
step "Pokémon roster check" node "$here/pokemon.cjs" "$work" "$LEGACY_COLO" --check
step "Voss model" node "$here/models/voss/build.cjs" "$LEGACY_COLO" "$work"
step "Homeward directors and the Overhang band" node "$here/models/homeward/build.cjs" "$LEGACY_COLO" "$work"
step "clerk model" node "$here/models/clerk/build.cjs" "$LEGACY_COLO" "$work"
step "pier cook" node "$here/models/cook/build.cjs" "$LEGACY_COLO" "$work"
mkdir -p "$game"
install -m 0644 "$work/wes.pkx" "$game/wes.pkx"
# The converter reuses finished species after
# an interrupted build. Only publish a complete replacement.
mkdir -p "$deps/usum"
# What the pack is made from: its writer, the launcher's converter and pack code as the overlay
# leaves them, and the two discs.
pack_sources() {
    {
        cat "$here/pokemon.cjs"
        (cd "$work/launcher" && find . -type f | LC_ALL=C sort | while IFS= read -r f; do echo "$f"; cat "$f"; done)
        python3 -c 'import os, sys
for p in sys.argv[1:]:
    s = os.stat(p); print(os.path.realpath(p), s.st_size, int(s.st_mtime))' "$LEGACY_3DS" "$LEGACY_COLO"
    } | sha256sum | cut -d' ' -f1
}
pokemon_pack() {
    local roster="$game/pokemon.bin" stamp="$game/.pokemon.sources" sources
    sources=$(pack_sources)
    # Packs from before the fingerprint: keep one that is newer than what it was made from.
    if [[ ! -f $stamp && -s $roster && ! "$here/pokemon.cjs" -nt "$roster" && ! "$here/install.py" -nt "$roster" &&
          ! "$LEGACY_3DS" -nt "$roster" && ! "$LEGACY_COLO" -nt "$roster" ]]; then
        echo "$sources" > "$stamp"
    fi
    if [[ -s $roster && $(cat "$stamp" 2>/dev/null) == "$sources" ]]; then
        echo "Pokémon pack is up to date"
        return
    fi
    rm -f -- "$stamp"
    step "3DS models" python3 -B "$work/launcher/scripts/3ds2pkx/make_models.py" "$LEGACY_3DS" "$deps/usum" {1..807}
    pending_pack=$(mktemp "$game/.pokemon.bin.XXXXXXXX")
    step "write pack" node "$here/pokemon.cjs" "$work" "$LEGACY_COLO" "$deps/usum/models" "$pending_pack"
    chmod 0644 "$pending_pack"
    mv -f -- "$pending_pack" "$roster"
    pending_pack=
    echo "$sources" > "$stamp"
}
roaming_walks() {
    local output="$game/walks.bin" stamp="$game/.walks.sources" sources
    # The roster stamp already covers the model converter, follower code and ROM.
    sources=$(cat "$game/.pokemon.sources" "$here/roaming-walks.cjs" | sha256sum | cut -d' ' -f1)
    if [[ -s $output && $(cat "$stamp" 2>/dev/null) == "$sources" ]]; then
        echo "Pokémon walks are up to date"
        return
    fi
    step "3DS field motions" python3 -B "$work/launcher/scripts/3ds2pkx/walks.py" "$LEGACY_3DS" "$work/field.pk" {1..807}
    pending_pack=$(mktemp "$game/.walks.bin.XXXXXXXX")
    step "write walks" node "$here/roaming-walks.cjs" "$work" "$deps/usum/models" "$work/field.pk" "$pending_pack"
    chmod 0644 "$pending_pack"
    mv -f -- "$pending_pack" "$output"
    pending_pack=
    echo "$sources" > "$stamp"
}
{
    # Keep the lock on the shell's open descriptor through publication.
    orre_lock_fd 9
    step "Pokémon pack" pokemon_pack
    step "Pokémon walks" roaming_walks
    pending_pack=$(mktemp "$game/.gateon-calls.XXXXXXXX")
    step "Gateon calls" python3 -B "$here/carrier_calls.py" "$deps/usum/models" "$pending_pack"
    chmod 0644 "$pending_pack"
    mv -f -- "$pending_pack" "$game/gateon-calls.pcm"
    pending_pack=
    pending_pack=$(mktemp "$game/.pc-art.XXXXXXXX")
    step "PC wallpapers and icons" node "$here/pc-art.cjs" "$work" "$LEGACY_XD" "$deps/usum/models" "$pending_pack"
    chmod 0644 "$pending_pack"
    mv -f -- "$pending_pack" "$game/pc-art.bin"
    pending_pack=
} 9>"$deps/usum/build.lock"
item_icons() {
    local name
    python3 -B "$work/launcher/scripts/3ds2pkx/item_icons.py" "$LEGACY_3DS" "$work/item-icons"
    for name in great-ball ultra-ball super-potion hyper-potion revive; do
        [[ -s "$work/item-icons/$name.png" ]] || { echo "Missing 3DS item icon $name" >&2; return 1; }
    done
    mkdir -p "$game/item-icons"
    install -m 0644 "$work/item-icons/"*.png "$game/item-icons/"
    install -m 0644 "$work/item-icons/item-icons-version.txt" "$game/item-icons/"
}
step "3DS item icons" item_icons
install_assets() {
    install -m 0644 "$here/music/Horizon's Edge Title.mp3" "$game/title.mp3"
    install -m 0644 "$here/music/Sun-bleached Boardwalk.mp3" "$game/boardwalk.mp3"
    # The scene and town themes. There is no procedural fallback, so each one must be present.
    local song
    for song in "road:Riding the Roads" "rail:Cinder Freight Office" "hush:Quiet Tension" "case:Depot Infiltration" \
                "dread:Shadow Reveal" "home:HQ Lab" "night:Night Road" "gateon:Gateon Port" "drywash:Drywash" \
                "pyrite:Pyrite Town" "under:The Under" "overhang:Overhang" "agate:Agate Village" "mosswell:Mosswell"; do
        install -m 0644 "$here/music/${song#*:}.mp3" "$game/${song%%:*}.mp3"
    done
    install -m 0644 "$here/music/Vela Live.mp3" "$game/vela-live.mp3"
    if [[ -s "$here/music/Vela Finale.mp3" ]]; then
        install -m 0644 "$here/music/Vela Finale.mp3" "$game/vela-finale.mp3"
    else
        rm -f -- "$game/vela-finale.mp3"
    fi
    install -m 0644 "$work"/*.nav "$work"/*.dat "$work"/{voss,marlow,venn,vela,kira,mio,lux,jade}.pkx "$game/"
}
step "music and rooms" install_assets
# Optional HD field textures from LEGACY_HD_COLO and LEGACY_HD_XD. Without them the towns use the disc's.
town_textures() {
    node "$here/town-textures.cjs" "$work" "$work/renewal"
    rm -rf -- "$game/renewal"
    mkdir -p "$game/renewal"
    find "$work/renewal" -mindepth 1 -maxdepth 1 -name '*.png' -exec cp -P {} "$game/renewal/" \;
    install -m 0644 "$here/townlight.frag" "$game/"
}
step "town textures" town_textures
# The generated scenery below is reused while nothing it read last time has changed. Each run records
# the files its Python and Node code read (src/trace). Each --also names what its shell and C++ parts
# and the font libraries read. The tools' versions and the LEGACY_ settings count too.
# LEGACY_REBUILD_ASSETS=1 regenerates it anyway.
tool_versions="$(uname -m) $(python3 -V 2>&1) node $(node -v) $(c++ --version 2>/dev/null | head -1) $(cat "$venv/.legacy-packages" 2>/dev/null)
$(env | grep '^LEGACY_' | grep -v -E '^LEGACY_(TIMES|STEP|TRACE)=' | LC_ALL=C sort)"
trace_skip=(--skip "$(winpath "$work")" --skip "$(winpath "$venv")" --skip "$(python3 -c 'import sys; print(sys.base_prefix)')")
if [[ -n $LEGACY_WIN ]]; then
    trace_skip+=(--skip "$(winpath /mingw64)" --skip "$(winpath /usr)")
    if command -v node >/dev/null; then trace_skip+=(--skip "$(winpath "$(dirname "$(command -v node)")")"); fi
    if [[ -n ${WINDIR:-} ]]; then trace_skip+=(--skip "$(winpath "$WINDIR")"); fi
fi
step_fingerprint() { python3 -B "$here/fingerprint.py" --list "$1" "=$tool_versions"; }
# cached NAME [--also PATH]... OUTPUT... -- COMMAND...: run COMMAND unless every OUTPUT exists and
# nothing the last run of NAME read has changed.
cached() {
    local name=$1 stamp="$game/.$1.sources" inputs="$game/.$1.inputs" missing= also=()
    shift
    while [[ $1 == --also ]]; do
        also+=(--also "$2")
        shift 2
    done
    while [[ $1 != -- ]]; do
        [[ -e $1 ]] || missing=1
        shift
    done
    shift
    if [[ -z $missing && -z ${LEGACY_REBUILD_ASSETS:-} && -s $inputs && -s $stamp &&
          $(step_fingerprint "$inputs") == "$(cat "$stamp")" ]]; then
        echo "Nothing $name reads has changed: reusing the last build's output"
        return
    fi
    rm -f -- "$stamp" "$inputs"
    local trace="$work/.trace-$name" py_sep=:
    if [[ -n $LEGACY_WIN ]]; then py_sep=';'; fi
    : > "$trace"
    LEGACY_TRACE="$(winpath "$trace")" PYTHONPATH="$(winpath "$here/trace")${PYTHONPATH:+$py_sep$PYTHONPATH}" \
        NODE_OPTIONS="--require \"$(winpath "$here/trace/trace.cjs")\"${NODE_OPTIONS:+ $NODE_OPTIONS}" "$@"
    python3 -B "$here/trace/inputs.py" "$trace" "${trace_skip[@]}" "${also[@]}" > "$inputs.new"
    mv -f -- "$inputs.new" "$inputs"
    step_fingerprint "$inputs" > "$stamp"
    echo "$name read $(wc -l < "$inputs" | tr -d ' ') inputs"
}
fonts=(--also "$here/fonts")
step "scenery" cached scenery "${fonts[@]}" --also "$runner/shadow/scenery.sh" --also "$here/windcut" --also "$here/agate" \
    --also "$here/phenac" --also "$here/launcher" "$game/windcut/.sources" "$game/agate/sun.bin" "$game/oasis/sun.bin" -- \
    bash "$runner/shadow/scenery.sh" "$work" "$game" "$here"
step "touring bike" node "$here/touring.cjs" "$LEGACY_WES" "$game"
step "lab cast" node "$here/lab-cast.cjs" "$LEGACY_XD" "$game"
step "XD battles" node "$here/xd-battles.cjs" "$LEGACY_XD" "$game"
# Rui Decade's C2 outfit. The model already includes the skinned mesh,
# clothing, five expressions and the handheld attachment.
if [[ ! -f "$LEGACY_RUI" || $(head -c4 "$LEGACY_RUI") != RUI3 ]]; then
    echo "Shadow Legacy needs the Rui Decade RUI3 model at $LEGACY_RUI." >&2
    exit 1
fi
install -m 0644 "$LEGACY_RUI" "$game/rui.dat"
# The launcher can start during a bake. Keep the previous pack readable
# until the writer closes the replacement on the same filesystem.
publish_scenery() {
    pending_pack=$(mktemp "$game/.$2.XXXXXXXX")
    python3 -B "$here/$1" "$pending_pack"
    chmod 0644 "$pending_pack"
    mv -f -- "$pending_pack" "$game/$2"
    pending_pack=
}
step "roadside" cached roadside "${fonts[@]}" "$game/roadside.bin" -- publish_scenery roadside.py roadside.bin
step "places" cached places "${fonts[@]}" "$game/places.bin" -- publish_scenery places.py places.bin
trail_grids() {
    c++ -std=c++17 -O3 "$here/trailgrid.cpp" -o "$work/trailgrid"
    pending_pack=$(mktemp "$game/.trails.bin.XXXXXXXX")
    "$work/trailgrid" "$game" "$pending_pack"
    chmod 0644 "$pending_pack"
    mv -f -- "$pending_pack" "$game/trails.bin"
    pending_pack=
}
# trailgrid is C++, so nothing is traced: its source and table, and the stamps of the places pack and the roads it reads.
step "trail grids" cached trails --also "$here/trailgrid.cpp" --also "$here/place_file.h" --also "$here/frame.h" --also "$here/roadbook.inc" --also "$game/.places.sources" \
    --also "$game/.scenery.sources" "$game/trails.bin" -- trail_grids
travel_check() { (cd "$game" && LEGACY_CHECK_TRAVEL=1 "$work/checks"); }
step "travel check" travel_check
step "depot art" cached depot "${fonts[@]}" "$game/depot.bin" -- publish_scenery art.py depot.bin
orre_compile
