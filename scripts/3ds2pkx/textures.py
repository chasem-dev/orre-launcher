"""The CMPR (DXT1) texture encoder 3ds2pkx uses in place of the add-on's, as pbr2pkx's (tools/pbr2pkx/textures.py).

shared/texture_encoder.py takes each 4x4 block's two most distant colours as its endpoints. Where three colours meet, as
they do all along the painted outlines of the 3DS textures (Skitty's pink, its cream face and the dark line between),
that pair is the light and the dark one, and the colour between snaps to one of them: cream squares in the pink along
every seam, brown ones round Charmeleon's belly. Here an opaque block's endpoints are the extremes of its colours along
their principal axis, then refined by least squares for the colours each texel picks, and a block that still fits
poorly also tries the pairs of its commonest colours, keeping whichever has the least squared error. A block with clear
texels is encoded as the add-on does (_block: its 3 colours + clear mode), and so is the padding past an image's edge.
Floating-point maths in Python's doubles gives the same bytes on every system, with numpy or without; identical blocks
are encoded once.
"""

_R5 = tuple((i << 3) | (i >> 2) for i in range(32))
_G6 = tuple((i << 2) | (i >> 4) for i in range(64))
_W0 = (1.0, 0.0, 2.0 / 3.0, 1.0 / 3.0)
_W1 = (0.0, 1.0, 1.0 / 3.0, 2.0 / 3.0)
_W00 = (1.0, 0.0, (2.0 / 3.0) ** 2, (1.0 / 3.0) ** 2)
_W11 = (0.0, 1.0, (1.0 / 3.0) ** 2, (2.0 / 3.0) ** 2)
_W01 = (0.0, 0.0, (2.0 / 3.0) * (1.0 / 3.0), (1.0 / 3.0) * (2.0 / 3.0))
WEIGHTS = ((1.0, 0.0), (0.0, 1.0), (2 / 3, 1 / 3), (1 / 3, 2 / 3))   # each index's share of endpoint 0 and 1
POOR = 24 * 24 * 3   # a texel's squared error past which a block's fit is poor (about 24 off in each channel)
_BLOCK_CACHE = {}


def _block(b):
    # _encode_dxt1_block, for the block's 16 pixels as 64 RGBA bytes (rows top to bottom as GX has them)
    unique = []
    seen = set()
    transparent = False
    for i in range(0, 64, 4):
        if b[i + 3] < 0x80:
            transparent = True
            continue
        c = ((b[i] >> 3) << 11) | ((b[i + 1] >> 2) << 5) | (b[i + 2] >> 3)
        if c not in seen:
            seen.add(c)
            unique.append(c)
    if not unique:   # all transparent: null endpoints, every index 3
        return b'\0\0\0\0\xff\xff\xff\xff'
    nu = len(unique)
    if nu == 1:
        best0 = best1 = unique[0]
        if not transparent:
            return bytes((best0 >> 8, best0 & 0xFF, best0 >> 8, best0 & 0xFF, 0, 0, 0, 0))
    else:
        best0 = best1 = unique[0]
        rgb = [(((c >> 11) & 0x1F) << 3, ((c >> 5) & 0x3F) << 2, (c & 0x1F) << 3) for c in unique]
        greatest = -1
        for i in range(nu):
            c0 = unique[i]
            r0, g0, b0 = rgb[i]
            for j in range(nu):
                r1, g1, b1 = rgb[j]
                dr = r0 - r1
                dg = g0 - g1
                db = b0 - b1
                d = (dr if dr >= 0 else -dr) + (dg if dg >= 0 else -dg) + (db if db >= 0 else -db)
                if d > greatest:
                    greatest = d
                    best0 = c0
                    best1 = unique[j]
    if transparent:
        hex1, hex2 = (best0, best1) if best0 <= best1 else (best1, best0)
    else:
        hex1, hex2 = (best0, best1) if best0 >= best1 else (best1, best0)
    p1r = ((hex1 >> 11) & 0x1F) << 3
    p1g = ((hex1 >> 5) & 0x3F) << 2
    p1b = (hex1 & 0x1F) << 3
    p2r = ((hex2 >> 11) & 0x1F) << 3
    p2g = ((hex2 >> 5) & 0x3F) << 2
    p2b = (hex2 & 0x1F) << 3
    if hex1 > hex2:
        p3r = (2 * p1r + p2r) // 3; p3g = (2 * p1g + p2g) // 3; p3b = (2 * p1b + p2b) // 3
        p4r = (2 * p2r + p1r) // 3; p4g = (2 * p2g + p1g) // 3; p4b = (2 * p2b + p1b) // 3
    else:
        p3r = (p1r + p2r) >> 1; p3g = (p1g + p2g) >> 1; p3b = (p1b + p2b) >> 1
        p4r = p4g = p4b = 0
    bits = 0
    for i in range(0, 64, 4):
        bits <<= 2
        if b[i + 3] < 0x80:
            bits |= 3
            continue
        r, g, bl = b[i], b[i + 1], b[i + 2]
        d0 = abs(r - p1r) + abs(g - p1g) + abs(bl - p1b)
        d1 = abs(r - p2r) + abs(g - p2g) + abs(bl - p2b)
        d2 = abs(r - p3r) + abs(g - p3g) + abs(bl - p3b)
        d3 = abs(r - p4r) + abs(g - p4g) + abs(bl - p4b)
        best = 0; least = d0
        if d1 < least: least = d1; best = 1
        if d2 < least: least = d2; best = 2
        if d3 < least: best = 3
        bits |= best
    return bytes((hex1 >> 8, hex1 & 0xFF, hex2 >> 8, hex2 & 0xFF,
                  (bits >> 24) & 0xFF, (bits >> 16) & 0xFF, (bits >> 8) & 0xFF, bits & 0xFF))


def _565(c):
    r, g, b = c[0], c[1], c[2]
    if r < 0: r = 0
    elif r > 255: r = 255
    if g < 0: g = 0
    elif g > 255: g = 255
    if b < 0: b = 0
    elif b > 255: b = 255
    return ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)


def _rgb(v):
    # an endpoint as the game decodes it (the top bits repeated into the bottom ones)
    return (_R5[(v >> 11) & 0x1F], _G6[(v >> 5) & 0x3F], _R5[v & 0x1F])


def _fit(colours, a, b):
    """The block with endpoints a and b (RGB565, a above b: four colours) and each texel's nearest: (a, b, indices, error)."""
    if a < b:
        a, b = b, a
    p0 = _R5[(a >> 11) & 0x1F]; p1 = _G6[(a >> 5) & 0x3F]; p2 = _R5[a & 0x1F]
    if a == b:
        error = 0
        for r, g, bl in colours:
            dr = r - p0; dg = g - p1; db = bl - p2
            error += dr * dr + dg * dg + db * db
        return a, b, [0] * 16, error
    q0 = _R5[(b >> 11) & 0x1F]; q1 = _G6[(b >> 5) & 0x3F]; q2 = _R5[b & 0x1F]
    m0 = (2 * p0 + q0) // 3; m1 = (2 * p1 + q1) // 3; m2 = (2 * p2 + q2) // 3
    n0 = (p0 + 2 * q0) // 3; n1 = (p1 + 2 * q1) // 3; n2 = (p2 + 2 * q2) // 3
    indices = [0] * 16
    error = 0
    for idx in range(16):
        r, g, bl = colours[idx]
        dr = r - p0; dg = g - p1; db = bl - p2
        least = dr * dr + dg * dg + db * db
        best = 0
        dr = r - q0; dg = g - q1; db = bl - q2
        d = dr * dr + dg * dg + db * db
        if d < least:
            least = d; best = 1
        dr = r - m0; dg = g - m1; db = bl - m2
        d = dr * dr + dg * dg + db * db
        if d < least:
            least = d; best = 2
        dr = r - n0; dg = g - n1; db = bl - n2
        d = dr * dr + dg * dg + db * db
        if d < least:
            least = d; best = 3
        indices[idx] = best
        error += least
    return a, b, indices, error


def _fitted_block(colours):
    """An opaque block's 8 bytes, its 16 colours (r, g, b) in rows top to bottom."""
    c0 = colours[0]
    if colours.count(c0) == 16:
        a = ((c0[0] >> 3) << 11) | ((c0[1] >> 2) << 5) | (c0[2] >> 3)
        return bytes((a >> 8, a & 0xFF, a >> 8, a & 0xFF, 0, 0, 0, 0))
    sr = sg = sb = 0
    for r, g, b in colours:
        sr += r; sg += g; sb += b
    mr = sr / 16.0; mg = sg / 16.0; mb = sb / 16.0
    c00 = c01 = c02 = c11 = c12 = c22 = 0.0
    for r, g, b in colours:
        dr = r - mr; dg = g - mg; db = b - mb
        c00 += dr * dr; c01 += dr * dg; c02 += dr * db
        c11 += dg * dg; c12 += dg * db; c22 += db * db
    ax = ay = az = 1.0
    for _ in range(8):   # the principal axis, by power iteration
        nx = c00 * ax + c01 * ay + c02 * az
        ny = c01 * ax + c11 * ay + c12 * az
        nz = c02 * ax + c12 * ay + c22 * az
        top = abs(nx)
        t2 = abs(ny)
        if t2 > top: top = t2
        t3 = abs(nz)
        if t3 > top: top = t3
        if not top:
            top = 1.0
        ax = nx / top; ay = ny / top; az = nz / top
    hi_i = lo_i = 0
    r0, g0, b0 = colours[0]
    hi_v = lo_v = (r0 - mr) * ax + (g0 - mg) * ay + (b0 - mb) * az
    for i in range(1, 16):
        r, g, b = colours[i]
        v = (r - mr) * ax + (g - mg) * ay + (b - mb) * az
        if v > hi_v:
            hi_v = v; hi_i = i
        if v < lo_v:
            lo_v = v; lo_i = i
    chi = colours[hi_i]; clo = colours[lo_i]
    best = _fit(
        colours,
        ((chi[0] >> 3) << 11) | ((chi[1] >> 2) << 5) | (chi[2] >> 3),
        ((clo[0] >> 3) << 11) | ((clo[1] >> 2) << 5) | (clo[2] >> 3),
    )
    w0t, w1t, w00t, w11t, w01t = _W0, _W1, _W00, _W11, _W01
    for _ in range(3):   # the endpoints that best give each texel's colour, for the indices chosen
        a, b, indices, error = best
        aa = bb = ab = 0.0
        ar = ag = abl = br = bg = bbl = 0.0
        for idx in range(16):
            k = indices[idx]
            aa += w00t[k]; bb += w11t[k]; ab += w01t[k]
            w0 = w0t[k]; w1 = w1t[k]
            r, g, bl = colours[idx]
            ar += w0 * r; ag += w0 * g; abl += w0 * bl
            br += w1 * r; bg += w1 * g; bbl += w1 * bl
        det = aa * bb - ab * ab
        if det < 1e-9:
            break
        e0r = int(round((ar * bb - br * ab) / det))
        e0g = int(round((ag * bb - bg * ab) / det))
        e0b = int(round((abl * bb - bbl * ab) / det))
        e1r = int(round((br * aa - ar * ab) / det))
        e1g = int(round((bg * aa - ag * ab) / det))
        e1b = int(round((bbl * aa - abl * ab) / det))
        tried = _fit(colours, _565((e0r, e0g, e0b)), _565((e1r, e1g, e1b)))
        if tried[3] >= error:
            break
        best = tried
    if best[3] > POOR * 16:
        # a poor fit (an edge between three or more colours: pink skin, a white ring and its dark outline): the pairs
        # of its commonest colours too, so the colour most of the block is keeps its own, where the axis's line ran
        # dark to white and the skin between came out grey (the dashes round Jigglypuff's eyes)
        common = [c for c, _ in sorted(((c, colours.count(c)) for c in set(colours)), key=lambda x: (-x[1], x[0]))[:8]]
        nc = len(common)
        for i in range(nc):
            ci = common[i]
            ai = ((ci[0] >> 3) << 11) | ((ci[1] >> 2) << 5) | (ci[2] >> 3)
            for j in range(i + 1, nc):
                cj = common[j]
                aj = ((cj[0] >> 3) << 11) | ((cj[1] >> 2) << 5) | (cj[2] >> 3)
                tried = _fit(colours, ai, aj)
                if tried[3] < best[3]:
                    best = tried
    a, b, indices, _ = best
    bits = 0
    for k in indices:
        bits = (bits << 2) | k
    return bytes((a >> 8, a & 0xFF, b >> 8, b & 0xFF, (bits >> 24) & 0xFF, (bits >> 16) & 0xFF, (bits >> 8) & 0xFF,
                  bits & 0xFF))


def _encode_block(key):
    # a block (64 RGBA bytes, rows top to bottom): fitted where it's opaque, the add-on's way where it has clear texels
    for i in range(3, 64, 4):
        if key[i] < 0x80:
            return _block(key)
    return _fitted_block([(key[i], key[i + 1], key[i + 2]) for i in range(0, 64, 4)])




def _pixels_edge(pixels, width, height, x0, y0):
    plen = len(pixels)
    rows = []
    for y in range(y0, y0 + 4):
        fy = (height - 1) - y
        if 0 <= fy < height and 0 <= x0 and x0 + 4 <= width and (fy * width + x0 + 3) * 4 + 3 < plen:
            off = (fy * width + x0) * 4
            rows.append(pixels[off:off + 16])
        else:
            row = bytearray(16)
            for k in range(4):
                x = x0 + k
                off = (fy * width + x) * 4
                if 0 <= x < width and 0 <= fy < height and off + 3 < plen:
                    row[4 * k:4 * k + 4] = pixels[off:off + 4]
            rows.append(bytes(row))
    return b''.join(rows)


def encode_cmpr(pixels, width, height):
    """encode_cmpr: 8x8 macro-tiles of four 4x4 blocks, each block's 8 bytes."""
    pixels = pixels if type(pixels) is bytes else bytes(pixels)
    done = _BLOCK_CACHE
    if len(done) > 100000:
        done.clear()
    get = done.get
    out = []
    append = out.append
    stride = width * 4
    full = (width & 7) == 0 and (height & 7) == 0 and len(pixels) >= height * stride
    if full:
        h1 = height - 1
        for by in range(0, height, 8):
            for bx in range(0, width, 8):
                for y, x in ((by, bx), (by, bx + 4), (by + 4, bx), (by + 4, bx + 4)):
                    o0 = (h1 - y) * stride + x * 4
                    o1 = o0 - stride
                    o2 = o1 - stride
                    o3 = o2 - stride
                    key = pixels[o0:o0 + 16] + pixels[o1:o1 + 16] + pixels[o2:o2 + 16] + pixels[o3:o3 + 16]
                    block = get(key)
                    if block is None:
                        block = done[key] = _encode_block(key)
                    append(block)
        return b''.join(out)

    for by in range(0, height, 8):
        for bx in range(0, width, 8):
            for y, x in ((by, bx), (by, bx + 4), (by + 4, bx), (by + 4, bx + 4)):
                key = _pixels_edge(pixels, width, height, x, y)
                block = get(key)
                if block is None:
                    block = done[key] = _encode_block(key)
                append(block)
    return b''.join(out)


def shrink(px, w, h):
    """Half the size, each pixel the rounded mean of a 2x2 block's (convert.image_of's), by rows."""
    out = bytearray((w // 2) * (h // 2) * 4)
    row = (w // 2) * 4
    for y in range(h // 2):
        r0, r1 = px[(2 * y) * w * 4:(2 * y + 1) * w * 4], px[(2 * y + 1) * w * 4:(2 * y + 2) * w * 4]
        o = y * row
        for c in range(4):
            out[o + c:o + row:4] = bytes((a + b + p + q + 2) // 4 for a, b, p, q in
                                         zip(r0[c::8], r0[4 + c::8], r1[c::8], r1[4 + c::8]))
    return bytes(out)


def install(texture_encoder):
    """Put encode_cmpr in place of the add-on's (its numpy encoder picks the same endpoints as its plain one)."""
    texture_encoder.encode_cmpr = encode_cmpr
    for table in (getattr(texture_encoder, '_ENCODERS', None),):
        if table:
            for key, value in list(table.items()):
                if getattr(value, '__name__', '') == 'encode_cmpr':
                    table[key] = encode_cmpr
