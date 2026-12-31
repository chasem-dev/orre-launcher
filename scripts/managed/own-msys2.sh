#!/usr/bin/env bash
# Extra dependencies for XD adventures built with a player's MINGW64.
# Never run the private toolset's full update or mirror repair here.
set -euo pipefail
[[ ${MSYSTEM:-} == MINGW64 && -n ${COLO_MSYS2_ROOT:-} && -n ${ORRE_VENV:-} ]] || exit 1

packages=(mingw-w64-x86_64-{python-pip,python-numpy,python-scipy,python-cffi,python-pillow,cairo,libpng})
command -v flock >/dev/null || packages+=(util-linux)
command -v make >/dev/null || packages+=(make)
if [[ $1 == shadow ]]; then
    command -v node >/dev/null || packages+=(mingw-w64-x86_64-nodejs)
fi

# MSYS2 retired most MINGW64 packages from pacman's index. Its signed
# archives still have the last CPython 3.14 builds. Keep their Python
# modules and DLLs in this adventure's venv, never in the compiler tree.
venv=$ORRE_VENV
python="$venv/bin/python"
declare -A private=()
abi=$(python3 -I -c 'import sysconfig; print(sysconfig.get_config_var("SOABI"))')
archive_abi=cp314-mingw_x86_64_msvcrt_gnu
abi=${abi%$'\r'}

# -T only checks the local database. Asking -S for the entire list could
# upgrade working packages even with --needed. 127 means unmet dependencies.
# Don't fall through to another installation on the Windows PATH.
pacman=${COLO_MSYS2_ROOT//\\//}/usr/bin/pacman
if [[ ! -x $pacman ]]; then
    echo "Cannot find pacman in your MSYS2. Check COLO_MSYS2_ROOT." >&2
    exit 1
fi
missing=$("$pacman" -T "${packages[@]}") || {
    status=$?
    if [[ $status != 127 || -z $missing ]]; then
        echo "Could not check packages in your MSYS2. Check COLO_MSYS2_ROOT." >&2
        exit 1
    fi
    needed=()
    while read -r package; do
        package=${package%$'\r'}
        if [[ $abi == "$archive_abi" ]]; then
            case ${package#mingw-w64-x86_64-} in
                python-pip) private[pip]=1; continue ;;
                python-numpy|python-scipy) private[math]=1; continue ;;
                python-cffi) private[ffi]=1; continue ;;
                python-pillow|cairo) private[art]=1; continue ;;
                nodejs) private[node]=1; continue ;;
            esac
        fi
        needed+=("$package")
    done <<< "$missing"
    if (( ${#needed[@]} )); then
        echo "Installing missing packages in your MSYS2: ${needed[*]}"
        if ! "$pacman" -S --needed --noconfirm -- "${needed[@]}"; then
            if [[ $abi != "$archive_abi" ]]; then
                echo "If your MSYS2 no longer offers these packages, use MINGW64 Python 3.14 or unset COLO_MSYS2_ROOT and restart the launcher." >&2
            else
                echo "Check your MSYS2 repositories for ${needed[*]} and retry setup." >&2
            fi
            exit 1
        fi
    fi
}

if [[ ! -x $python ]]; then
    options=(--system-site-packages)
    if [[ -n ${private[pip]:-} ]]; then options+=(--without-pip); fi
    python3 -m venv "${options[@]}" "$venv"
fi
export PATH="$(cygpath -u "$venv")/bin:$PATH"

# Pillow 13 is outside the SDK's supported range even if already installed.
if [[ $abi == "$archive_abi" && -z ${private[art]:-} ]] &&
    "$python" -I -c 'import sys, PIL; sys.exit(int(PIL.__version__.split(".")[0]) < 13)'; then
    private[art]=1
fi

if (( ${#private[@]} )); then
    archive=$(mktemp)
    trap 'rm -f -- "$archive"' EXIT
    mkdir -p "$venv/.archives"
    # Keep completed packages across interrupted downloads. Only extract the
    # listed runtime files, so no SDK headers or compiler tools are replaced.
    while read -r group package hash members; do
        [[ -n ${private[$group]:-} && ! -f $venv/.archives/$hash ]] || continue
        read -ra files <<< "${members%$'\r'}"
        echo "Preparing $package for this adventure"
        curl -fsSL --retry 2 "https://repo.msys2.org/mingw/mingw64/mingw-w64-x86_64-$package-any.pkg.tar.zst" -o "$archive"
        echo "$hash  $archive" | sha256sum -c --quiet -
        tar -xf "$archive" -C "$venv" --strip-components=1 "${files[@]/#/mingw64/}"
        touch "$venv/.archives/$hash"
    done < mingw64-runtime.txt
    # Native Python extensions need the private DLLs even when the Windows
    # loader ignores PATH. Keep this search path local to the adventure.
    echo 'import os, sys; sys._orre_dlls = os.add_dll_directory(os.path.join(sys.prefix, "bin"))' > "$venv/lib/python3.14/site-packages/orre.pth"
fi

# Catch incompatible DLLs and old packages before pip tries a source build.
if ! "$python" -I - <<'PY'
from importlib.metadata import version
import cffi, numpy, scipy.ndimage, pip
from PIL import Image, ImageFont

for name, minimum, limit in [('numpy', (2, 0), 3), ('scipy', (1, 13), 2), ('pillow', (10, 2), 13)]:
    installed = tuple(map(int, version(name).split('.')[:2]))
    if not minimum <= installed < (limit, 0):
        raise SystemExit(f'Unsupported {name} {version(name)}')
PY
then
    echo "Check the Python packages above in your MINGW64 installation or unset COLO_MSYS2_ROOT and restart the launcher." >&2
    exit 1
fi
