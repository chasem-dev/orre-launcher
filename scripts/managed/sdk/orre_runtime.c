#include "orre_game.h"
#include <stdlib.h>
#include <string.h>

extern void colo_log(const char *, ...);
extern void colo_fatal(const char *, ...);
static const OrreGame *active_game;
static const OrreLevel *current;
static int loading;

const OrreLevel *orre_current(void) { return current; }

const OrreLevel *orre_level(const char *id) {
    if (!active_game || !id) return NULL;
    for (size_t i = 0; i < active_game->count; ++i)
        if (!strcmp(id, active_game->levels[i].id)) return &active_game->levels[i];
    return NULL;
}

int orre_enter(const char *id, const char *entrance) {
    const OrreLevel *next = orre_level(id);
    if (!next || loading || !entrance || !*entrance) return 0;
    loading = 1;
    int ok = next->load(next->key, entrance);
    loading = 0;
    if (!ok) return 0;
    current = next;
    if (getenv("ORRE_TRACE")) colo_log("Orre level %s via %s\n", next->id, entrance);
    return 1;
}

static int register_game(const OrreGame *game) {
    if (active_game || !game || game->api != ORRE_GAME_API || game->size < sizeof *game ||
        !game->id || strcmp(game->id, ORRE_GAME_ID) || !game->levels ||
        !game->count || game->count > 4096 || !game->start) return 0;
#ifdef ORRE_COLOSSEUM_HOST
    /* The first Colosseum target retains native scene, audio and rendering control. */
    if (game->field_floor || game->leave_floor || game->render || game->hide_particles || game->mix) {
        colo_log("Unsupported Colosseum callback. Use boot, field update and battle return only.\n");
        return 0;
    }
#endif
    for (size_t i = 0; i < game->count; ++i) {
        const OrreLevel *level = &game->levels[i];
        if (!level->id || !*level->id || !level->load) return 0;
        for (size_t j = 0; j < i; ++j)
            if (!strcmp(level->id, game->levels[j].id)) return 0;
    }
    active_game = game;
    if (!orre_enter(game->start, "boot")) { active_game = NULL; return 0; }
    return 1;
}

void orre_boot(void) {
    if (!register_game(orre_game())) {
        colo_fatal("Invalid Orre game registration for %s", ORRE_GAME_ID);
        return;
    }
    colo_log("Orre game %s registered (API %u, %u levels)\n", active_game->id,
             active_game->api, (unsigned)active_game->count);
}

uint32_t orre_floor(uint32_t id) {
    if (active_game->leave_floor) active_game->leave_floor();
    if (id == 0x384 && active_game->field_floor) return active_game->field_floor;
    return id;
}
int orre_owns_floor(uint32_t id) {
    return active_game->field_floor && id == active_game->field_floor;
}
int orre_update(int free_to_walk) {
    return active_game->update && active_game->update(free_to_walk);
}
void orre_result(uint32_t id, uint32_t result) {
    if (active_game->battle_return) active_game->battle_return(id, result);
    if (getenv("ORRE_TRACE"))
        colo_log("Orre battle return %u result %u level %s\n", id, result, current->id);
}
int orre_render(uint32_t layer, int pass) {
    return active_game->render && active_game->render(layer, pass);
}
int orre_hide_particles(void) {
    return active_game->hide_particles && active_game->hide_particles();
}
void orre_mix(int16_t *samples, int frames) {
    if (active_game && active_game->mix) active_game->mix(samples, frames);
}
