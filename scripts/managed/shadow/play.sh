# Launch only the locally built executable with the approved asset paths.
unset LEGACY_OLIVINE
disc=$(winpath "$ORRE_XD")
export LEGACY_XD_DISC="$disc" LEGACY_COLO_DISC="$(winpath "$ORRE_COLOSSEUM")"
export LEGACY_WES_BATTLE="$(winpath "$game/wes.pkx")"
export COLO_POKEMON_PACKS="$(winpath "$game/pokemon.bin")"
export COLO_POKEMON_WALKS="$(winpath "$game/walks.bin")"
export COLO_ITEM_SPRITES="$(winpath "$game/item-icons")"
export COLO_HERO_MODEL="$(winpath "$LEGACY_WES")"
orre_profile
export COLO_FAST_FORWARD=${COLO_FAST_FORWARD:-toggle}
export COLO_BATTLE_SPEED=${COLO_BATTLE_SPEED:-1.7}
export COLO_FAST_STATUS=${COLO_FAST_STATUS:-1}  # Let the next action start once the status message and sparks finish.
export COLO_PC_BOXES=100  # The expanded boxes are part of the campaign save.
export COLO_WINDCUT=1 COLO_SKIP_MOVIES=1 COLO_FPS=60 COLO_WIDESCREEN=16:9
export COLO_HD_MODELS=0 COLO_PLAYER=wes SMS_GX_SHADER_WARMUP=0 SMS_TEXTURE_PACK_SYNC=1
# XD runs its GPU work from interrupts, which arrive on whichever game thread can take them: keep the GL thread on so
# those threads can draw. The engine draws XD with Metal on Apple silicon. Its OpenGL path there shows only a black window.
if [[ $(uname -sm) == "Darwin arm64" ]]; then default_backend=metal; else default_backend=opengl; fi
export SMS_GX_BACKEND=${SMS_GX_BACKEND:-$default_backend}
pack_sep=:
if [[ -n $LEGACY_WIN ]]; then pack_sep=';'; fi
export SMS_TEXTURE_PACKS="$(winpath "$game/rider")${pack_sep}$(winpath "$game/agate/stone")${pack_sep}$(winpath "$game/oasis/stone")${pack_sep}$(winpath "$game/renewal")"
export SMS_GX_SCALE=${SMS_GX_SCALE:-2} SMS_MSAA=${SMS_MSAA:-2} SMS_ANISO=16
cd "$game"
# The signed preview can depend on @rpath/libc++.1.dylib from the build tools.
if [[ -n ${LEGACY_MAC_LIB:-} ]]; then
    export DYLD_LIBRARY_PATH="$LEGACY_MAC_LIB${DYLD_LIBRARY_PATH:+:$DYLD_LIBRARY_PATH}"
fi
exec "./$exe" "$disc"
