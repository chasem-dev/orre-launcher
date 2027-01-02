/* The scene light ("graphics": ["vulkan", "light"] in orre.json).
 *
 * One far light (a sun or a moon) with shadows from everything solid, a sky with clouds, light from the sky and the
 * ground, haze and up to ten lamps. It takes the place of the light a map was made with, for every model drawn through
 * a perspective camera. Nothing changes until a game calls orre_light(). Colours are linear, not sRGB. */
#ifndef ORRE_LIGHT_H
#define ORRE_LIGHT_H
#include <string.h>
#ifdef __cplusplus
extern "C" {
#endif

typedef struct OrreLamp {
    float position[3], reach; /* in the world; a reach of 0 ends the list */
    float color[3], strength;
} OrreLamp;

typedef struct OrreLight {
    float camera[12];                       /* world to camera, three rows of four */
    float to_light[3];                      /* a unit vector */
    float center[3], half_width, half_depth; /* the box in the world that gets shadows */
    /* the look, twelve rows of four */
    float look_way[3], unused0;             /* filled in by orre_light() */
    float sun[3], sun_size;                 /* its light, and the radius of its disc in radians */
    float sky_light[3], haze_distance;      /* light from above; how far one sees through the haze */
    float ground_light[3], exposure;        /* light from below; the brightness of the whole picture */
    float zenith[3], stars;                 /* the sky straight above; stars 0 to 1 */
    float horizon[3], clouds;               /* the sky low down; how much of it is cloud, 0 to 1 */
    float cloud_color[3], lamp_amount;      /* lamps, windows and signs: 0 off, 1 on */
    float haze[3], night;                   /* 0 day, 1 night: people and the ground are lit differently */
    float surface[3], painted;              /* a map's own brightness; how much of its painted shading stays */
    float plain_tint[3], night_gray;        /* for ORRE_PLAIN and ORRE_SHEET; how gray the ground is at night */
    float seconds, gloss, unused1[2];       /* moves the water; how much stone and wood shine */
    float unused2, shadow_offset;           /* offset against self shadowing, in the world */
    float sheets, effects;                  /* strength of ORRE_SHEET; 1: unmarked, unlit models (battle effects) stay as they are */
    OrreLamp lamps[10];
} OrreLight;

/* What the models drawn next are. Mark a map's parts for a good result; unmarked ones are ORRE_SURFACE. */
enum {
    ORRE_SURFACE,   /* ground, walls, people */
    ORRE_SKY,       /* replaced by the sky above */
    ORRE_HIDDEN,    /* not drawn: painted shadows */
    ORRE_SIGN,      /* shines when the lamps are on */
    ORRE_WATER,
    ORRE_PLAIN,     /* keeps its own look, tinted */
    ORRE_WINDOW,    /* lit from inside when the lamps are on */
    ORRE_SHEET = 8, /* a see-through sheet of light */
    ORRE_FIRE,      /* never darker than its texture */
    ORRE_UNLIT = 12 /* menus, text and particles: the engine's own drawing */
};

/* The drawing library's side. */
void xd_sun(const float *words, int from, int count); /* the far light: on, camera, direction, box; in the order of the draws */
void xd_ride(const float *look);                      /* 48 numbers; NULL: off */
void xd_place(const float *lamps);                    /* 80 numbers */

/* What the models drawn from here on are. */
static inline void orre_light_surface(int kind) {
    const float word = (float)kind;
    xd_sun(&word, 0xFD - 0x460, 1);
}

/* Call it for each picture, after the scene's camera is set and before its first model. NULL turns the light off: do
 * that before a menu or another camera draws. */
static inline void orre_light(const OrreLight *light) {
    float words[21] = {0}, look[48];
    if (!light) {
        xd_ride(0);
        xd_sun(words, 0, 21);
        return;
    }
    memcpy(look, light->look_way, sizeof look);
    memcpy(look, light->to_light, 12);
    look[3] = 3;   /* a place */
    look[43] = 16; /* looks into the shadow picture for each point */
    xd_place((const float *)light->lamps);
    xd_ride(look);
    words[0] = 1;
    memcpy(words + 1, light->camera, 20 * 4);
    xd_sun(words, 0, 21);
}

/* Drawing programs a game wants made ahead, in the background, may be listed by defining orre_light_programs():
 * word, value, ..., 0xffffffff for each program (SMS_GX_SHADER_KEYS writes them), 0xfffffffe, N before those of group
 * N. xd_programs_first(N) makes that group's first. */
const unsigned *orre_light_programs(size_t *words);
void xd_programs_first(int group);

/* Further effects, each off until it is called. Made for single scenes: see gx_shader.cpp for their numbers. */
void xd_light(int on, const float rgb[3], const float direction[3], float narrow, float wrap); /* light for each pixel of the next model */
void xd_moon(const float rgb[3], const float direction[3], const float *parts, int count);
void xd_sea(const float *numbers, int count);
void xd_stands(const float *numbers);
void xd_night(const float *numbers);

#ifdef __cplusplus
}
#endif
#endif
