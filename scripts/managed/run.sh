#!/usr/bin/env bash
set -euo pipefail
runner=$(dirname "$(realpath "$0")")
cd "$runner"
project=$(realpath "$2")
case $1 in
    build) python3 -I -B "$runner/stage.py" "$project" "$3" "$4" "${5:-}" ;;
    play) ;;
    *) exit 2 ;;
esac
case $4 in
    campaign) exec bash "$runner/sdk/run.sh" "$1" "$project" ;;
    shadow)
        sdk="$runner/sdk"
        here="$project/src"
        . "$sdk/campaign.sh"
        # The launcher has already validated the SDK manifest and published commit.
        orre_manifest() {
            case $1 in
                engine) echo xd ;;
                build|play|verify) echo shadow-legacy ;;
                *) return 2 ;;
            esac
        }
        orre_init "$1"
        LEGACY_WIN=$ORRE_WINDOWS
        winpath() { if [[ -n $LEGACY_WIN ]]; then cygpath -m "$1"; else echo "$1"; fi; }
        export LEGACY_COLO="$ORRE_COLOSSEUM" LEGACY_XD="$ORRE_XD" LEGACY_3DS="$ORRE_ULTRA"
        export LEGACY_WES="$here/models/wes" LEGACY_RUI="$here/models/rui/rui.dat"
        export LEGACY_MICHAEL="$here/models/michael/michael.dat"
        if [[ $1 == play ]]; then . "$runner/shadow/play.sh"; exit 1; fi
        ORRE_CONVERTER=1
        . "$sdk/xd.sh"
        . "$runner/shadow/build.sh" ;;
    *) exit 2 ;;
esac
