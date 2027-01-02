# Launcher adapter for the first-party Shadow Legacy asset pipeline.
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
step "Bodybuilder trainers" node "$here/models/lifters/build.cjs" "$LEGACY_COLO" "$work"
step "Crossroads trainers" node "$here/models/crossroads/build.cjs" "$LEGACY_COLO" "$work" --cache "$deps/wardrobe"
step "Campaign cast" node "$here/models/crossroads/build.cjs" "$LEGACY_COLO" "$work" --campaign --cache "$deps/wardrobe"
step "Homeward directors and the Overhang band" node "$here/models/homeward/build.cjs" "$LEGACY_COLO" "$work"
step "clerk model" node "$here/models/clerk/build.cjs" "$LEGACY_COLO" "$work"
step "pier cook" node "$here/models/cook/build.cjs" "$LEGACY_COLO" "$work"
mkdir -p "$game"
# The first native fight opens this lazily. Keep the old model readable
# until the complete, checked replacement is on the same filesystem.
pending_pack=$(mktemp "$game/.wes.pkx.XXXXXXXX")
install -m 0644 "$work/wes.pkx" "$pending_pack"
mv -f -- "$pending_pack" "$game/wes.pkx"
pending_pack=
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
reuse_pack() {
    if [[ -n ${ORRE_PREVIOUS_SHADOW:-} && -z ${LEGACY_REBUILD_ASSETS:-} && ! -e "$game/$1.bin" ]]; then
        python3 -I -B "$runner/shadow/reuse.py" "$project" "$ORRE_PREVIOUS_SHADOW" "$1" "$2"
    fi
}
pokemon_pack() {
    local roster="$game/pokemon.bin" stamp="$game/.pokemon.sources" sources
    sources=$(pack_sources)
    reuse_pack pokemon "$sources"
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
    reuse_pack walks "$sources"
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
}
step "music" install_assets
# Optional HD field textures from LEGACY_HD_COLO and LEGACY_HD_XD. Without them the towns use the disc's.
town_textures() {
    node "$here/town-textures.cjs" "$work" "$work/renewal"
    # The field and arena share these atlases. Keep them readable through
    # a rebuild, including when two builds finish their costumes together.
    {
        orre_lock_fd 9
        python3 -B "$here/field_install.py" "$work" "$game"
    } 9>"$deps/field.lock"
    install -m 0644 "$here/townlight.frag" "$game/"
}
step "rooms, costumes and town textures" town_textures
# The generated scenery below is reused while nothing it read last time has changed. Each run records
# the files its Python and Node code read (src/trace). Each --also names what its shell and C++ parts
# and the font libraries read. The tools' versions and the LEGACY_ settings count too.
# LEGACY_REBUILD_ASSETS=1 regenerates it anyway.
tool_versions="$(uname -m) $(python3 -V 2>&1) node $(node -v) $(c++ --version 2>/dev/null | head -1) $(cat "$venv/.legacy-packages" 2>/dev/null)
$(env | grep '^LEGACY_' | grep -v -E '^LEGACY_(TIMES|STEP|TRACE|NVENC|RENDER_OPENING)=' | LC_ALL=C sort)"
trace_skip=(--skip "$(winpath "$work")" --skip "$(winpath "$venv")" --skip "$(python3 -c 'import sys; print(sys.base_prefix)')")
if [[ -n $LEGACY_WIN ]]; then
    trace_skip+=(--skip "$(winpath /mingw64)" --skip "$(winpath /usr)")
    if command -v node >/dev/null; then trace_skip+=(--skip "$(winpath "$(dirname "$(command -v node)")")"); fi
    if [[ -n ${WINDIR:-} ]]; then trace_skip+=(--skip "$(winpath "$WINDIR")"); fi
fi
step_fingerprint() { python3 -B "$here/fingerprint.py" --list "$1" "${@:2}" "=$tool_versions"; }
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
    local trace="$work/.trace-$name" started="$work/.started-$name" py_sep=:
    if [[ -n $LEGACY_WIN ]]; then py_sep=';'; fi
    : > "$trace"
    : > "$started"
    LEGACY_TRACE="$(winpath "$trace")" PYTHONPATH="$(winpath "$here/trace")${PYTHONPATH:+$py_sep$PYTHONPATH}" \
        NODE_OPTIONS="--require \"$(winpath "$here/trace/trace.cjs")\"${NODE_OPTIONS:+ $NODE_OPTIONS}" "$@"
    python3 -B "$here/trace/inputs.py" "$trace" "${trace_skip[@]}" "${also[@]}" > "$inputs.new"
    mv -f -- "$inputs.new" "$inputs"
    # A long bake may have imported a module before someone edited it.
    # Never certify that pack against the newer source on the next build.
    step_fingerprint "$inputs" --since "$started" > "$stamp"
    echo "$name read $(wc -l < "$inputs" | tr -d ' ') inputs"
}
fonts=(--also "$here/fonts")
step "scenery" cached scenery "${fonts[@]}" --also "$runner/shadow/scenery.sh" --also "$here/windcut" --also "$here/agate" \
    --also "$here/phenac" --also "$here/launcher" "$game/windcut/.sources" "$game/agate/sun.bin" "$game/oasis/sun.bin" -- \
    bash "$runner/shadow/scenery.sh" "$work" "$game" "$here"
step "touring bike" node "$here/touring.cjs" "$LEGACY_WES" "$game"
# Rui Decade's C2 outfit. The model already includes the skinned mesh,
# clothing, five expressions and the handheld attachment.
if [[ ! -f "$LEGACY_RUI" || $(head -c4 "$LEGACY_RUI") != RUI3 ]]; then
    echo "Shadow Legacy needs the Rui Decade RUI3 model at $LEGACY_RUI." >&2
    exit 1
fi
# The road loads m5_out on demand. Baking in place could truncate that
# archive just as a running game arrived at HQ. Stage all five lab files,
# then replace each complete archive on the launcher's filesystem.
lab_cast() {
    local lab="$work/hq" file
    mkdir -p "$lab" "$game/krane-looks"
    node "$here/lab-cast.cjs" "$LEGACY_XD" "$lab"
    install -m 0644 "$LEGACY_RUI" "$lab/rui.dat"
    install -m 0644 "$lab/krane-looks/"*.dat "$game/krane-looks/"
    for file in "$lab/"*.dat; do
        pending_pack=$(mktemp "$game/.${file##*/}.XXXXXXXX")
        install -m 0644 "$file" "$pending_pack"
        mv -f -- "$pending_pack" "$game/${file##*/}"
        pending_pack=
    done
}
step "lab cast" lab_cast
step "XD battles" node "$here/xd-battles.cjs" "$LEGACY_XD" "$game"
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
reuse_pack places "$tool_versions"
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

# Generate the movies after the title atlas and local roster are ready.
legacy_film_tools() {
    local packages=("moderngl==5.13.0" "glcontext==3.3.0" "imageio-ffmpeg==0.8.2")
    if [[ $(cat "$venv/.sky-packages" 2>/dev/null) != "${packages[*]}" ]]; then
        "$venv/bin/python" -m pip install -q --disable-pip-version-check "${packages[@]}"
        echo "${packages[*]}" > "$venv/.sky-packages"
    fi
}
build_movies() {
    legacy_film_tools
    OPENBLAS_NUM_THREADS=1 python3 -B "$here/sky/build.py" "$game" "$deps/usum/models/384"
}
if [[ $(uname -s) == Linux && ${LEGACY_RENDER_OPENING:-auto} != 0 ]]; then
    step "Opening, Pyrite and chapter movies" build_movies
fi
