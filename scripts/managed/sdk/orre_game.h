#ifndef ORRE_GAME_H
#define ORRE_GAME_H
#include <stdint.h>
#include <stddef.h>
#include "orre_identity.h"

#define ORRE_GAME_API 1u

/* One statically linked game per executable. IDs and callbacks have process
 * lifetime. The host owns transition dispatch and the active level pointer. */
typedef struct OrreLevel {
    const char *id;
    int key; /* Game-local value, independent of registry order. */
    int (*load)(int key, const char *entrance); /* zero refuses a transition */
} OrreLevel;

typedef struct OrreGame {
    unsigned api, size;
    const char *id;
    const OrreLevel *levels;
    size_t count;
    const char *start;
    uint32_t field_floor; /* zero retains XD's original title and floors */
    int (*update)(int free_to_walk); /* nonzero consumes the hero tick */
    void (*leave_floor)(void);
    void (*battle_return)(uint32_t encounter, uint32_t result);
    int (*render)(uint32_t layer, int pass); /* nonzero replaces the native pass */
    int (*hide_particles)(void);
    void (*mix)(int16_t *stereo, int frames);
} OrreGame;

/* Defined by src/game.c. Registration happens once before the host enters its DOL.
 * Colosseum supports the level registry, update and battle_return. Leave field_floor,
 * leave_floor, render, hide_particles and mix zero for that target. */
const OrreGame *orre_game(void);
const OrreLevel *orre_level(const char *id);
const OrreLevel *orre_current(void);
int orre_enter(const char *id, const char *entrance);
#endif
