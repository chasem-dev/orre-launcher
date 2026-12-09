"""The 3DS models' painted-in shadows, lifted to the colour they shade, so the GameCube's light does all the shading.

A 3DS Pokémon is cel-shaded: its combiner draws the colour texture as it is where lit, and in shadow that colour
darkened, by its shadow texture (PTS shaders: texture + 2 * (shadow texture - 0.5)) or by a constant (PDC shaders:
texture times 0.87 or so). Where the artist wanted a part always in shadow (under the chin, round the neck, inside
the legs, under the tail) the colour texture has the shadow colour painted in, and under it the shadow texture is
grey, so it darkens no further: Meowth's cream fur is 239 234 208, darkened to 191 180 160 in shadow, and the disc
under its head is painted 193 182 162. On the 3DS the cel shadow beside it is that same colour, and the two read as
one shadow. Lit as the GameCube lights a model, smoothly and everywhere, the painted part stood alone: a flat patch
or ring darker than the fur round it, with hard edges (necklines, legs, tails, paws), whatever the colour grading
(colour.py) did to it.

lift() finds the colours a texture has much of (bases) and the colour each is drawn in shadow. A base that is that
shadow of another one, or near it (0.5 to 1.6 of the way there), and darkens no further in shadow itself, is a painted
shadow of it, if it covers less of the texture than the colour it shades (Heatmor's brown head is the shadow colour
of its pale spots, but it is the head's own colour). A texel on the way from the base to its painted shadow is drawn
in the base colour, its soft edge as well, tapering off past the shadow so an outline's edge isn't brightened.

Only where the shadow comes from a shadow texture: that is what tells painted shadow from paint that happens to be
darker. With a constant shadow, a darker shade of the same hue is as often the paint's own (Butterfree's wing dots,
the bevels of Nosepass's stones) and is left as it is. So are black lines, eyes, irises and mouths.
"""
import array
import collections
import itertools
import sys

import tev

SHARE = 0.002       # a base: a colour with at least this share of a texture's texels
LEAST = 16
MIN_DROP = 6.0      # a base whose shadow is less darker than this (levels, RGB length) has no painted shadow
DARKEST = 40        # a base must be lighter than this (levels, its brightest channel): not lines
NEAR = 8.0          # how far off the way from a base to its shadow (or painted shadow) a colour may be (levels, RGB length)
DROP_NEAR = 8.0     # how far a painted shadow's own darkening in shadow may be from what's left of its base's (levels)
DROP_SHARE = 0.3    # or this share of the base's drop, if more: an edge texel's shadow texture is a little off grey
SAME = 3            # colours this close (levels, each channel) count as one paint
SHADE_FROM = 0.5    # a painted shadow of a base is this much of the way to the base's shadow, at least
SHADE_TO = 1.6      # and at most
FROM = 0.1          # a texel less than this far to the painted shadow is the base's own (noise, anti-aliasing)
PAST = 1.5          # past the painted shadow (1) the lift tapers to none here: an outline's soft edge isn't brightened
SKIP_NAMES = ('eye', 'iris', 'mouth', 'tongue', 'tooth', 'teeth')

LIT_FSEC = (1.0, 0.0, 1.0, 1.0)
SHADOW_FSEC = (0.0, 0.0, 0.0, 0.0)
_PROBES = (((0.8, 0.6, 0.4, 1.0), (0.3, 0.55, 0.62, 1.0)), ((0.35, 0.7, 0.9, 1.0), (0.42, 0.4, 0.45, 1.0)))
_GREY = (0.5, 0.5, 0.5, 1.0)


def shadow_of(prog):
    """The material's colour in shadow, fn(t0 RGBA 0..1, t1 RGBA 0..1) -> RGB 0..1, when its combiner draws its first
    texture as it is where lit and darker in shadow; else None. Also whether the shadow reads the second texture."""
    fn = tev.compile_program(prog)
    reads_t1 = False
    for t0, t1 in _PROBES:
        lit = fn(t0, t1, _GREY, fsec=LIT_FSEC)
        if any(abs(lit[i] - t0[i]) > 0.01 for i in range(3)):
            return None, False
        dark = fn(t0, t1, _GREY, fsec=SHADOW_FSEC)
        if sum(dark[:3]) > sum(t0[:3]) - 0.02:
            return None, False
        other = fn(t0, (0.5, 0.5, 0.5, 1.0), _GREY, fsec=SHADOW_FSEC)
        reads_t1 = reads_t1 or any(abs(other[i] - dark[i]) > 0.01 for i in range(3))
    return (lambda t0, t1: fn(t0, t1, _GREY, fsec=SHADOW_FSEC)[:3]), reads_t1


def _words(px):
    """RGBA bytes as one int per texel: red in the low byte, alpha in the high"""
    a = array.array('I')
    a.frombytes(bytes(px))
    if sys.byteorder != 'little':
        a.byteswap()
    return a


def _texels(px, w, h, t1, w1, h1):
    """(each texel of px (RGBA bytes w x h) as an int, t1's texel at the same place (nearest), or None's 128 grey)"""
    p = _words(px)
    if t1 is None:
        return p, itertools.repeat(0xFF808080, len(p))
    q = _words(t1)
    if (w1, h1) != (w, h):
        q = array.array('I', (q[(y * h1 // h) * w1 + x * w1 // w] for y in range(h) for x in range(w)))
    return p, q


def _rgb(v):
    return (v & 255, v >> 8 & 255, v >> 16 & 255)


def _dark(shadow, p, q):
    s = shadow((p[0] / 255.0, p[1] / 255.0, p[2] / 255.0, 1.0), (q[0] / 255.0, q[1] / 255.0, q[2] / 255.0, 1.0))
    return tuple(min(255.0, max(0.0, c * 255.0)) for c in s)


def _pairs(px, w, h, t1, w1, h1):
    """{(texel, t1 texel) with RGB only: how many}, texels without alpha left out"""
    p, q = _texels(px, w, h, t1, w1, h1)
    out = {}
    for (a, b), n in collections.Counter(zip(p, q)).items():
        if a >> 24:
            key = (a & 0xFFFFFF, b & 0xFFFFFF)
            out[key] = out.get(key, 0) + n
    return out


def plan(px, w, h, t1, w1, h1, shadow, reads_t1, pairs=None):
    """The painted shadows of a texture: [(base RGB, painted shadow RGB, the base's drop to its shadow RGB)], for each
    colour it has much of that is painted as another one's shadow."""
    counts = {}
    for (a, b), n in (pairs or _pairs(px, w, h, t1, w1, h1)).items():
        by = counts.setdefault(a, {})
        by[b] = by.get(b, 0) + n
    least = max(LEAST, sum(sum(v.values()) for v in counts.values()) * SHARE)
    bases = []
    for a, by in sorted(counts.items(), key=lambda kv: -sum(kv[1].values())):
        p = _rgb(a)
        if sum(by.values()) < least or max(p) < DARKEST:
            continue
        q = _rgb(max(by, key=by.get))
        s = _dark(shadow, p, q)
        bases.append((p, sum(by.values()), tuple(p[i] - s[i] for i in range(3))))
    # how much of the texture each base and the colours a few levels off it (noise in the paint) cover
    near = [sum(n for c, n, _d in bases if max(abs(c[i] - p[i]) for i in range(3)) <= SAME) for p, _n, _d in bases]
    bases = [(p, near[k], drop) for k, (p, _n, drop) in enumerate(bases)]
    out = []
    for s, ns, own in bases:
        best = None
        for b, nb, drop in bases:
            dd = sum(d * d for d in drop)
            # a painted shadow covers less than the colour it shades: Heatmor's brown head isn't a shadow of its spots
            if b == s or nb < ns or dd < MIN_DROP * MIN_DROP or min(drop) <= -2.0:
                continue
            off = tuple(b[i] - s[i] for i in range(3))
            t = sum(off[i] * drop[i] for i in range(3)) / dd
            miss = sum((off[i] - t * drop[i]) ** 2 for i in range(3))
            if not SHADE_FROM <= t <= SHADE_TO or miss > NEAR * NEAR or (best and miss >= best[0]):
                continue
            # painted shadow: in shadow it darkens only by what's left of the base's drop (none, mostly)
            if reads_t1 and sum((own[i] - max(0.0, 1.0 - t) * drop[i]) ** 2 for i in range(3)) > _room(drop):
                continue
            best = (miss, b, drop, t)
        if best:
            out.append((best[1], s, best[2], best[3]))
    return [(b, s, drop) for b, s, drop, _t in out]


def _room(drop):
    """how far (squared) a painted shadow's own darkening may be from what's left of the base's"""
    return max(DROP_NEAR * DROP_NEAR, DROP_SHARE * DROP_SHARE * sum(d * d for d in drop))


def _lifted(p, q, shades, shadow, reads_t1):
    best = None
    p0, p1, p2 = p
    for b, s, drop in shades:
        d0, d1, d2 = b[0] - s[0], b[1] - s[1], b[2] - s[2]
        o0, o1, o2 = b[0] - p0, b[1] - p1, b[2] - p2
        dd = d0 * d0 + d1 * d1 + d2 * d2
        t = (o0 * d0 + o1 * d1 + o2 * d2) / dd
        if t < FROM or t >= PAST:
            continue
        m0, m1, m2 = o0 - t * d0, o1 - t * d1, o2 - t * d2
        miss = m0 * m0 + m1 * m1 + m2 * m2
        if miss > NEAR * NEAR or (best and miss >= best[0]):
            continue
        if reads_t1:
            # as the painted shadow, or on the way to it: darkens in shadow by what's left of the base's drop
            own = _dark(shadow, p, q)
            whole = sum(x * y for x, y in zip(drop, (d0, d1, d2))) / sum(x * x for x in drop)
            rest = max(0.0, 1.0 - t * whole)
            if sum((p[i] - own[i] - rest * drop[i]) ** 2 for i in range(3)) > _room(drop):
                continue
        best = (miss, t, (d0, d1, d2))
    if not best:
        return None
    _miss, t, step = best
    k = t if t <= 1.0 else (PAST - t) / (PAST - 1.0)
    return tuple(min(255, max(0, int(round(p[i] + k * step[i])))) for i in range(3))


def apply(px, w, h, t1, w1, h1, bases, shadow, reads_t1, pairs=None):
    """px (RGBA bytes) with its painted shadows of `bases` (plan()) in the base colour; None when nothing changes"""
    if not bases:
        return None
    moved = {}
    for a, b in (pairs or _pairs(px, w, h, t1, w1, h1)):
        to = _lifted(_rgb(a), _rgb(b), bases, shadow, reads_t1)
        if to is not None:
            to = to[0] | to[1] << 8 | to[2] << 16
            if to != a:
                moved[(a, b)] = to
    if not moved:
        return None
    p, q = _texels(px, w, h, t1, w1, h1)
    get = moved.get
    out = array.array('I', (v if not v >> 24 else (get((v & 0xFFFFFF, u & 0xFFFFFF), v & 0xFFFFFF) | (v & 0xFF000000))
                            for v, u in zip(p, q)))
    if sys.byteorder != 'little':
        out.byteswap()
    return out.tobytes()


def lift(gf_mats, tex_dict, shader_regs):
    """Replace in `tex_dict` each colour texture a cel-shaded material draws with its painted shadows lifted.
    Returns {texture name: (bases, shadow, reads_t1, shadow texture name)} of those changed."""
    done = {}
    for m in gf_mats.values():
        units = m.get('tex_coords') or []
        regs = shader_regs.get(m.get('shader')) if shader_regs else None
        if not regs or not units:
            continue
        name = units[0]['name'].lower()
        if name in done or any(s in name for s in SKIP_NAMES) or any(s in m['name'].lower() for s in SKIP_NAMES):
            continue
        tex = tex_dict.get(name)
        if not tex or units[0].get('mapping', 0) != 0:
            continue
        shadow, reads_t1 = shadow_of(tev.program(regs, m))
        if not shadow or not reads_t1 or len(units) < 2:
            continue
        t1 = tex_dict.get(units[1]['name'].lower())
        if t1 is None or any(units[1].get(k) != units[0].get(k) for k in ('mapping', 'scale', 'rotation', 'translation')):
            continue
        px, w, h = tex['rgba_flipped'], tex['width'], tex['height']
        args = (t1['rgba_flipped'], t1['width'], t1['height'])
        pairs = _pairs(px, w, h, *args)
        bases = plan(px, w, h, *args, shadow, reads_t1, pairs)
        out = apply(px, w, h, *args, bases, shadow, reads_t1, pairs)
        done[name] = None
        if out is not None:
            dict.__setitem__(tex_dict, name, dict(tex, rgba_flipped=out))
            done[name] = (bases, shadow, reads_t1, units[1]['name'].lower())
    return {k: v for k, v in done.items() if v}
