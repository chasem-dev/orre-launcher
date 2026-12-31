#!/usr/bin/env bash
# Extra dependencies for XD adventures built with a player's MINGW64.
# Never run the private toolset's full update or mirror repair here.
set -euo pipefail
[[ ${MSYSTEM:-} == MINGW64 && -n ${COLO_MSYS2_ROOT:-} && -n ${ORRE_VENV:-} ]] || exit 1

packages=(mingw-w64-x86_64-{python-pip,python-numpy,python-scipy,python-cffi,python-pillow,cairo})
command -v flock >/dev/null || packages+=(util-linux)
command -v make >/dev/null || packages+=(make)
if [[ $1 == shadow ]]; then
    packages+=(mingw-w64-x86_64-libpng)
    command -v node >/dev/null || packages+=(mingw-w64-x86_64-nodejs)
fi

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
    mapfile -t needed <<< "$missing"
    echo "Installing missing packages in your MSYS2: ${needed[*]}"
    if ! "$pacman" -S --needed --noconfirm -- "${needed[@]}"; then
        echo "In your MSYS2 MINGW64 terminal, run pacman -S --needed ${needed[*]} and retry." >&2
        exit 1
    fi
}

# Keep this venv separate from the launcher's UCRT64 one. The SDK sees
# prebuilt MSYS2 modules through --system-site-packages.
venv=$ORRE_VENV
[[ -x "$venv/bin/python" ]] || python3 -m venv --system-site-packages "$venv"
python="$venv/bin/python"

# The SDK requires Pillow <13. On Python 3.14 use the MINGW64 build of the
# same release as the managed tools without downgrading the user's Pillow.
if "$python" -I -c 'import sys, PIL; sys.exit(not (sys.version_info[:2] == (3, 14) and int(PIL.__version__.split(".")[0]) >= 13))'; then
    archive=$(mktemp)
    trap 'rm -f -- "$archive"' EXIT
    echo "Preparing Pillow 12 for this adventure"
    curl -fsSL --retry 2 https://repo.msys2.org/mingw/mingw64/mingw-w64-x86_64-python-pillow-12.3.0-1-any.pkg.tar.zst -o "$archive"
    echo "e9e443bef86e997c12993c9672f0b90faf7d25d1ccab4bc4cbb9f281915089f4  $archive" | sha256sum -c --quiet -
    tar -xf "$archive" -C "$venv" --strip-components=1 mingw64/lib/python3.14/site-packages
fi

# Catch incompatible DLLs and old packages before pip tries a source build.
if ! "$python" -I - <<'PY'
from importlib.metadata import version
import cffi, numpy, scipy.ndimage
from PIL import Image

for name, minimum, limit in [('numpy', (2, 0), 3), ('scipy', (1, 13), 2), ('pillow', (10, 2), 13)]:
    installed = tuple(map(int, version(name).split('.')[:2]))
    if not minimum <= installed < (limit, 0):
        raise SystemExit(f'Unsupported {name} {version(name)}')
PY
then
    echo "Check the Python packages above in your MINGW64 installation or unset COLO_MSYS2_ROOT and restart the launcher." >&2
    exit 1
fi
