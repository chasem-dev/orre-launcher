#!/usr/bin/env bash
# Generate the Windcut roads, the Agate grove and the Phenac oasis into the game folder.
# The sources come from the launcher's Windcut, Agate and Phenac playtests (src/windcut,
# src/agate and src/phenac). Called by build.sh with its scratch folder and the game folder.
set -euo pipefail
here=${3:?Missing staged sources}
work=${1:?Pass a scratch folder}
game=${2:?Pass the game folder}
: "${LEGACY_COLO:?Set LEGACY_COLO to the Colosseum disc}"
step() { echo "▶ $1"; shift; "$@"; }

# Earlier builds linked these folders into the launcher's preview. Replace the links, never their targets.
for area in agate oasis windcut; do
    if [[ -L "$game/$area" ]]; then rm -- "$game/$area"; fi
done
mkdir -p "$game"/{agate,oasis}/stone "$game/windcut"

# Roads: about 450 MB of meshes and walk grids. Rebuild only when a source changes.
fingerprint=$(cat "$here"/windcut/{pack,roads,route,chart,manifest}.py "$here/windcut/routes.def" \
    "$here"/windcut/wash/* "$here"/fonts/*.{ttf,otf,conf} | sha256sum | cut -d' ' -f1)
if [[ $(cat "$game/windcut/.sources" 2>/dev/null) != "$fingerprint" ]]; then
    rm -f -- "$game/windcut/.sources"
    step "road pack" python3 -B "$here/windcut/pack.py" "$game/windcut"
    step "road meshes" python3 -B "$here/windcut/roads.py" "$game/windcut"
    echo "$fingerprint" > "$game/windcut/.sources"
else
    echo "Windcut roads are up to date"
fi
step "road clearance" python3 -B "$here/windcut/clearance.py" "$game/windcut"

# The sun bakes read the disc's architecture through the model reader's internals.
cp "$here/launcher/"{hsd-model,gx-texture}.js "$work/"
echo 'Object.assign(module.exports, {Dat,readShape,makeDrawTable})' >> "$work/hsd-model.js"

# Texture overrides: generated materials, plus HD disc textures from LEGACY_HD_COLO when set.
stone() {
    local list=$1 folder=$2 name
    shift 2
    while read -r name; do
        name=${name%$'\r'}
        [[ -n $name ]] || continue
        local made=
        for pair in "$@"; do
            if [[ ${pair%%=*} == "$name" ]]; then made=${pair#*=}; fi
        done
        rm -f -- "$folder/$name.png"
        if [[ -n $made ]]; then
            install -m 0644 "$made" "$folder/$name.png"
        elif [[ -n ${LEGACY_HD_COLO:-} && -s "$LEGACY_HD_COLO/$name.png" ]]; then
            ln -s -- "$(realpath "$LEGACY_HD_COLO/$name.png")" "$folder/$name.png"
        fi
    done < "$list"
}

# libpng's flags from pkg-config where it has them (Homebrew's libpng isn't on the default paths).
if [[ ${ORRE_MANAGED_PNG:-} == 1 ]]; then
    png=(-lpng)
else
    read -r -a png <<< "$(pkg-config --cflags --libs libpng 2>/dev/null || echo -lpng)"
fi

# Agate Village: Moss and Stone.
agate() {
    c++ -std=c++17 -O3 "$here/agate/timber.cpp" "${png[@]}" -o "$work/timber"
    "$work/timber" "$work/woodland.png"
    stone "$here/agate/textures.txt" "$game/agate/stone" "tex1_1024x1024_181f19277901ec68_14=$work/woodland.png"
    install -m 0644 "$here"/agate/{light,detail}.frag "$game/agate/"
    python3 -B "$here/agate/grove.py" "$game/agate/garden.bin"
    node "$here/agate/sun.js" "$LEGACY_COLO" "$work/hsd-model.js" "$game/agate/sun.bin" "$game/agate/garden.bin"
}
step "Agate grove" agate

# Phenac City: Sunwell oasis.
phenac() {
    c++ -std=c++17 -O3 "$here/phenac/oasis/ceramics.cpp" "${png[@]}" -o "$work/ceramics"
    "$work/ceramics" "$work/tiles.png"
    stone "$here/phenac/textures.txt" "$game/oasis/stone" \
        "tex1_1024x1024_dbdb02dd3586ff5f_14=$work/tiles.png" "tex1_1024x1024_fa79ce38e8fd12e5_14=$work/tiles.png"
    install -m 0644 "$here"/phenac/oasis/{light,detail}.frag "$game/oasis/"
    python3 -B "$here/phenac/garden.py" "$game/oasis/garden.bin" --oasis
    node "$here/phenac/sun.js" "$LEGACY_COLO" "$work/hsd-model.js" "$game/oasis/sun.bin" "$game/oasis/garden.bin"
}
step "Phenac oasis" phenac
