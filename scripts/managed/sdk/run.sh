#!/usr/bin/env bash
# Called from the trusted SDK directory. Never source a project's local.env or scripts.
set -euo pipefail
sdk=$(dirname "$(realpath "$0")")
cd "$sdk"
project=$(realpath "${2:?Expected a project directory}")
case ${1:-} in check|build|play) ;; *) exit 2 ;; esac
. "$sdk/campaign.sh"
orre_init "$1"
orre_graphics=$(orre_manifest graphics)
orre_graphics=" ${orre_graphics%$'\r'} "
if [[ $1 == play ]]; then
    orre_profile
    disc=$(realpath "$orre_disc")
    if [[ -n $ORRE_WINDOWS ]]; then disc=$(cygpath -m "$disc"); fi
    if [[ $orre_graphics == *" vulkan "* ]]; then export SMS_GX_BACKEND=${SMS_GX_BACKEND:-vulkan}; fi
    cd "$game"
    exec "./$exe" "$disc"
fi
. "$sdk/xd.sh"
step() { echo "▶ $1"; shift; "$@"; }
work=$(mktemp -d "${TMPDIR:-/tmp}/orre-build.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
orre_engine "$work"
python3 -I -B "$sdk/sdk.py" overlay "$project" "$work"
orre_sources
if [[ $1 == check ]]; then exit 0; fi
mkdir -p "$game"
# C-only Colosseum campaigns on Windows use the bundled native tools directly.
if [[ $orre_host != colosseum || -z $ORRE_WINDOWS ]]; then orre_python; fi
orre_compile
