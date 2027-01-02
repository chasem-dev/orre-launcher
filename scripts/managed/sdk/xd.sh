# Orre SDK v1 shared engine, converter and toolchain pins. Sourced after orre_init.
ENGINE_REPO=${ORRE_ENGINE_REPO:-https://git.softwareauralabs.com/chase/pokemon-colosseum.git}
ENGINE_REF=ac3ca65f47d27a9d8f04895409b1da2869a27954
# 3DS converter, generation tables and CPKM writer matched to this engine.
LAUNCHER_REPO=https://github.com/chasem-dev/orre-launcher.git
LAUNCHER_REF=c8dae0cc97fa72fecd0a25bf5f603fc3a49719fb
# The engine's patches/pkmn-xd-base.txt names this commit.
XD_DECOMP_REPO=https://github.com/chasem-dev/Pokemon-XD-Decomp.git
XD_DECOMP_REF=919b71308ac76bf788b5ad8b67c8f7830793eaf1
COLO_DECOMP_REPO=https://github.com/chasem-dev/pkmn-colosseum.git
COLO_DECOMP_REF=c2684d5dfc059603c7cb4c0063a9c383b5de8111
NINJA_VERSION=1.13.2
ZIG_VERSION=0.17.0.post0
ART_PACKAGES=("numpy>=2,<3" "scipy>=1.13,<2" "pillow>=10.2,<13" "cairocffi>=1.7,<2")

# A repository at one commit, shallow. Skips the network when it is already there.
orre_fetch() {
    local dir=$1 repo=$2 ref=$3
    if [[ ! -d "$dir/.git" || "$(git -C "$dir" rev-parse -q --verify "$ref^{commit}" 2>/dev/null)" != "$ref" ]]; then
        echo "Fetching $repo at ${ref:0:10}"
        [[ -d "$dir/.git" ]] || { git init -q "$dir" && git -C "$dir" remote add origin "$repo"; }
        git -C "$dir" remote set-url origin "$repo"
        git -C "$dir" fetch -q --depth 1 origin "$ref"
    fi
    if [[ "$(git -C "$dir" rev-parse HEAD 2>/dev/null)" != "$ref" ]]; then
        git -C "$dir" checkout -q --detach "$ref"
    fi
}

# Writes a clean export of the pinned engine into $1.
orre_engine() {
    mkdir -p "$deps"
    orre_fetch "$deps/engine" "$ENGINE_REPO" "$ENGINE_REF"
    git -C "$deps/engine" archive "$ENGINE_REF" | tar -x -C "$1"
    [[ ${ORRE_CONVERTER:-} == 1 ]] || return 0
    orre_fetch "$deps/launcher" "$LAUNCHER_REPO" "$LAUNCHER_REF"
    mkdir -p "$1/launcher"
    git -C "$deps/launcher" archive "$LAUNCHER_REF" src scripts/3ds2pkx | tar -x -C "$1/launcher"
}

# Puts a Python with the art packages, ninja and zig's clang first on PATH. Sets venv.
orre_python() {
    mkdir -p "$deps"
    venv=${ORRE_VENV:-$deps/venv}
    local win=
    case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) win=1 ;; esac
    if [[ -n $win ]]; then
        [[ -x "$venv/bin/python" ]] || python3 -m venv --system-site-packages "$venv"
        local wanted="win ${ART_PACKAGES[*]}"
        if [[ $(cat "$venv/.legacy-packages" 2>/dev/null) != "$wanted" ]]; then
            rm -f -- "$venv/.legacy-packages"
            "$venv/bin/python" -m pip install -q --disable-pip-version-check "${ART_PACKAGES[@]}"
            echo "$wanted" > "$venv/.legacy-packages"
        fi
    else
        [[ -x "$venv/bin/python" ]] || python3 -m venv "$venv"
        # pip takes several seconds even when everything is installed. Skip it while the list is unchanged.
        local wanted="ninja==$NINJA_VERSION ziglang==$ZIG_VERSION ${ART_PACKAGES[*]}"
        if [[ $(cat "$venv/.legacy-packages" 2>/dev/null) != "$wanted" ]]; then
            rm -f -- "$venv/.legacy-packages"
            "$venv/bin/python" -m pip install -q --disable-pip-version-check \
                "ninja==$NINJA_VERSION" "ziglang==$ZIG_VERSION" "${ART_PACKAGES[@]}"
            echo "$wanted" > "$venv/.legacy-packages"
        fi
    fi
    local venv_bin="$venv/bin"
    if [[ -n $win ]]; then venv_bin="$(cygpath -u "$venv")/bin"; fi
    export PATH="$venv_bin:$PATH"
}

# Sets COLO_GAME, DECOMP, COLO_CLANG, COLO_CLANG_INC and COLO_UNIT_CACHE for the engine's build.sh.
orre_toolchain() {
    [[ -n ${venv:-} || ( $orre_host == colosseum && -n $ORRE_WINDOWS ) ]] || orre_python
    export COLO_GAME=$orre_host
    if [[ $orre_host == colosseum ]]; then
        DECOMP="$deps/pkmn-colosseum"
        orre_fetch "$DECOMP" "$COLO_DECOMP_REPO" "$COLO_DECOMP_REF"
        [[ -f "$DECOMP/build.ninja" ]] || (cd "$DECOMP" && python3 configure.py > /dev/null)
    else
        DECOMP=${XD_DECOMP:-}
    fi
    if [[ -z $DECOMP ]]; then
        DECOMP="$deps/pkmn-xd"
        orre_fetch "$DECOMP" "$XD_DECOMP_REPO" "$XD_DECOMP_REF"
    fi
    # The engine reads the decomp's objdiff.json and build.ninja. Neither needs game files.
    [[ $orre_host != xd || -f "$DECOMP/objdiff.json" ]] || (cd "$DECOMP" && python3 configure.py > /dev/null)
    export DECOMP
    case "$(uname -s)" in
        MINGW*|MSYS*|CYGWIN*) ;;
        *)
            local zig
            zig=$("$venv/bin/python" -c 'import os, ziglang; print(os.path.dirname(ziglang.__file__))')
            export COLO_CLANG="\"$zig/zig\" clang" COLO_CLANG_INC="$zig/lib/include"
            ;;
    esac
    export COLO_UNIT_CACHE=${COLO_UNIT_CACHE:-"$deps/unit-cache"}
}

orre_lock_fd() {
    if [[ -n $ORRE_WINDOWS ]]; then
        flock "$1"
    else
        python3 -c "import fcntl; fcntl.flock($1, fcntl.LOCK_EX)"
    fi
}
# Snapshot the exported filenames before a campaign writes its generated assets.
orre_sources() {
    engine_parts=()
    local part
    for part in "$work"/* "$work"/.[!.]*; do
        [[ -e "$part" && ${part##*/} != .times ]] || continue
        engine_parts+=("${part##*/}")
    done
}

orre_compile() {
    step "toolchain" orre_toolchain
    export JOBS=${JOBS:-$(nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)}
    exe_ext=
    if [[ -n $ORRE_WINDOWS ]]; then exe_ext=.exe; fi
    engine_exe=$orre_host$exe_ext
    local host_objects='build/xd-game/host/*.o'
    if [[ $orre_host == colosseum ]]; then host_objects='build/host/*.o'; fi
    target_exe=$exe
    local vulkan=OFF
    if [[ ${orre_graphics:-} == *" vulkan "* ]]; then vulkan=ON; fi
    # macOS: the engine's universal SDL2.framework and Apple's clang, as its own build.sh configures them.
    # Apple silicon also gets the Metal renderer, which XD draws with there (play.sh). Intel Macs keep OpenGL only, as on Linux.
    mac=()
    if [[ $(uname) == Darwin ]]; then
        if [[ ${COLO_ARCH:-$(uname -m)} == arm64 ]]; then metal=ON; else metal=OFF; fi
        mac=("-DCMAKE_OSX_ARCHITECTURES=${COLO_ARCH:-$(uname -m)}" "-DCMAKE_OSX_DEPLOYMENT_TARGET=${MACOSX_DEPLOYMENT_TARGET:-11.0}"
             -DCMAKE_C_COMPILER=/usr/bin/clang -DCMAKE_CXX_COMPILER=/usr/bin/clang++ "-DSMS_GX_METAL=$metal"
             "-DSMS_SDL2_FRAMEWORK=$tree/build/deps/SDL2.framework")
    fi
    # Builds that share a unit cache take turns. Perl's flock where util-linux's isn't installed (macOS).
    take_lock() {
        if command -v flock >/dev/null; then
            flock "$@"
        else
            perl -MFcntl=:flock -e 'open(my $f, ">>", shift) or die "$!\n"; flock($f, LOCK_EX) or die "$!\n"; exec @ARGV or die "$!\n"' "$@"
        fi
    }
    in_tree() { (cd "$tree" && "$@"); }
    mkdir -p "$(dirname "$tree")"
    {
        # One build at a time in the tree, from syncing the sources to installing the executable.
        orre_lock_fd 8
        # The engine's link step tracks only a few headers of the host code. Rebuild all of it (a few seconds) when any header changes.
        step "sync build tree" python3 -B "$sdk/sync_tree.py" --invalidate "$host_objects" \
            "$work" "$tree" "${engine_parts[@]}"
        if [[ $(uname) == Darwin ]]; then step "macOS libraries" env P="$tree" "$tree/tools/macos_deps.sh"; fi
        step "configure graphics" in_tree cmake -G Ninja -S ext/sms_gx -B build/sms_gx -DSMS_GX_VULKAN=$vulkan \
            -DCMAKE_BUILD_TYPE=Release -DSMS_GX_BUILD_TESTS=OFF ${mac[@]+"${mac[@]}"}
        step "compile engine" in_tree take_lock "${ORRE_BUILD_LOCK:-$deps/build.lock}" ./build.sh
        if [[ $(uname) == Darwin ]]; then
            # Signed by the engine's link and loading SDL2.framework from beside it. Stripping would void the signature.
            rm -rf -- "$game/SDL2.framework"
            cp -R "$tree/build/SDL2.framework" "$game/"
            install -m 0755 "$tree/build/$engine_exe" "$game/$target_exe"
        else
            strip -o "$work/$target_exe" "$tree/build/$engine_exe"
            install -m 0755 "$work/$target_exe" "$game/$target_exe"
        fi
    } 8>"$tree.lock"
    orre_manifest verify >/dev/null
}
