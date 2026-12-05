'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const DIR = path.join(__dirname, '..', 'scripts', '3ds2pkx');
const python = ['python3', 'python'].find(name => spawnSync(name, ['--version']).status === 0);

function run(code) {
  const result = spawnSync(python, ['-I', '-c', `import sys; sys.path.insert(0, sys.argv[1])\n${code}`, DIR], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

// Decodes one CMPR block (8 bytes) to its 16 colours, as the game does.
const DECODE = `
R5 = [(i << 3) | (i >> 2) for i in range(32)]; G6 = [(i << 2) | (i >> 4) for i in range(64)]
def rgb(v): return (R5[(v >> 11) & 31], G6[(v >> 5) & 63], R5[v & 31])
def decode(blk):
    a = (blk[0] << 8) | blk[1]; b = (blk[2] << 8) | blk[3]; p, q = rgb(a), rgb(b)
    if a > b:
        pal = [p, q, tuple((2 * x + y) // 3 for x, y in zip(p, q)), tuple((x + 2 * y) // 3 for x, y in zip(p, q))]
    else:
        pal = [p, q, tuple((x + y) // 2 for x, y in zip(p, q)), (0, 0, 0)]
    bits = int.from_bytes(blk[4:8], 'big')
    return [pal[(bits >> (30 - 2 * i)) & 3] for i in range(16)]
`;

test('3DS textures: a block where pink, cream and a dark outline meet keeps its pink pink', { skip: !python }, () => {
  // one 4x4 block of Skitty's body texture (as the converter makes it) where its cream face, the dark painted line round
  // it and its pink fur meet
  const [pinks, worst] = JSON.parse(run(`${DECODE}
import json, textures
cols = [(234, 217, 152), (213, 188, 143), (134, 88, 88), (172, 110, 112), (232, 214, 151), (157, 116, 107), (141, 91, 92),
        (238, 135, 139), (198, 170, 138), (132, 85, 87), (197, 120, 122), (250, 142, 146), (148, 107, 101), (149, 97, 99),
        (245, 140, 143), (254, 147, 150)]
px = bytearray()
for y in range(7, -1, -1):          # an 8x8 image of the block, its rows bottom to top
    for x in range(8):
        px += bytes(cols[(y % 4) * 4 + x % 4] + (255,))
got = decode(textures.encode_cmpr(bytes(px), 8, 8)[:8])
pinks = [g for c, g in zip(cols, got) if c[0] > 230 and c[1] < 160]
print(json.dumps([pinks, max(sum(abs(a - b) for a, b in zip(c, g)) for c, g in zip(cols, got))]))
`));
  // the add-on's encoder took the cream and the line as its ends, and two of the four pink texels came out cream
  // (239, 219, 156): the cream squares along Skitty's seams
  assert.equal(pinks.length, 4);
  for (const [r, g, b] of pinks) assert.ok(r > 200 && g < 175 && b < 160, `pink came out ${[r, g, b]}`);
  assert.ok(worst < 70, `worst texel ${worst} off`);
});

test('3DS textures: blocks with clear texels and flat blocks encode as the add-on does', { skip: !python }, () => {
  assert.equal(run(`
import textures
flat = bytes((200, 100, 50, 255) * 64)
blk = textures.encode_cmpr(flat, 8, 8)[:8]
assert blk[:2] == blk[2:4] and blk[4:] == bytes(4), blk.hex()
clear = bytes((0, 0, 0, 0) * 64)
assert textures.encode_cmpr(clear, 8, 8)[:8] == b'\\0\\0\\0\\0\\xff\\xff\\xff\\xff'
src = open(sys.argv[1] + '/convert.py', encoding='utf-8').read()
assert 'textures.install(shared.texture_encoder)' in src
print('ok')
`), 'ok');
});
