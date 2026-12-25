# The caller sets project and sdk separately. Only the SDK supplies tools.
orre_manifest() { python3 -I -B "$sdk/sdk.py" "$1" "$project"; }
orre_init() {
    game="$project/preview"
    deps=${ORRE_DEPS:-"$project/.deps"}
    tree=${ORRE_TREE:-"$deps/tree/xd"}
    export ORRE_XD=${ORRE_XD:-"$project/discs/GXXE01.iso"}
    export ORRE_COLOSSEUM=${ORRE_COLOSSEUM:-"$project/discs/GC6E01.iso"}
    export ORRE_ULTRA=${ORRE_ULTRA:-"$project/discs/ultra.3ds"}
    ORRE_WINDOWS=
    case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) ORRE_WINDOWS=1; export PYTHONUTF8=1 ;; esac
    if [[ -n $ORRE_WINDOWS ]]; then
        ORRE_XD=$(cygpath -m "$ORRE_XD")
        ORRE_COLOSSEUM=$(cygpath -m "$ORRE_COLOSSEUM")
        ORRE_ULTRA=$(cygpath -m "$ORRE_ULTRA")
    fi
    export ORRE_WINDOWS
    orre_id=$(orre_manifest "$1")
    orre_id=${orre_id%$'\r'}
    exe=$orre_id-xd${ORRE_WINDOWS:+.exe}
    export ORRE_PROFILE=${ORRE_PROFILE:-"$HOME/.local/share/$orre_id-xd"}
}

orre_profile() {
    local profile=$ORRE_PROFILE
    if [[ -n $ORRE_WINDOWS ]]; then profile=$(cygpath -m "$profile"); fi
    mkdir -p "$profile/data" "$profile/cache" "$profile/config" "$profile/state"
    export XDG_DATA_HOME="$profile/data" XDG_CACHE_HOME="$profile/cache"
    export XDG_CONFIG_HOME="$profile/config" XDG_STATE_HOME="$profile/state"
    export SMS_GX_SHADER_CACHE="$XDG_CACHE_HOME/programs.bin"
}
