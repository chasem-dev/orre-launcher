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

// GFMotion skeletal channels encode mode 0 as absent (keep rest value), mode 1 as constant 0.0,
// and mode 2 as constant 1.0 with no payload bytes. Mega Steelix's orbiting crystal clusters
// (FeelerG3..Q3) have large rest translations and use mode 1 on TX/TY/TZ to snap onto the ring.
test('3DS motions: skeletal mode 1 (constant 0) and mode 2 (constant 1) override rest values', { skip: !python }, () => {
  const out = JSON.parse(run(`
import json, struct, gfmotion

def make_motion(bone_name, modes):
    flags = 0
    for ch, m in enumerate(modes):
        flags |= (m & 7) << (ch * 3)
    sec0 = struct.pack('<II', 10, 1)  # 10 frames, loop
    name_bytes = bytes([len(bone_name)]) + bone_name.encode('ascii')
    sec1 = struct.pack('<II', 1, len(name_bytes)) + name_bytes + struct.pack('<II', flags, 0)
    header_size = 8 + 2 * 12
    blob = struct.pack('<II', 0x00060000, 2)
    blob += struct.pack('<III', 0, len(sec0), header_size)
    blob += struct.pack('<III', 1, len(sec1), header_size + len(sec0))
    return blob + sec0 + sec1

# Mode 0 (absent) on scale X, mode 2 (1.0) on scale Y, mode 1 (0.0) on TX/TY/TZ, mode 2 (1.0) on rot X
mot = gfmotion.read_gfmotion(make_motion('FeelerG3', [0, 2, 0, 2, 1, 0, 1, 1, 1]))
tr = mot['bones']['FeelerG3']['tracks']
rest = [2.0, 2.0, 2.0, 0.5, 0.5, 0.5, 149.7, 449.5, 333.0]
vals = [gfmotion.evaluate_track(tr[k], 5, rest[k]) for k in range(9)]
print(json.dumps({'tracks': tr, 'vals': vals}))
`));
  assert.deepEqual(out.tracks[0], []);
  assert.deepEqual(out.tracks[1], [[0, 1.0, 0.0]]);
  assert.deepEqual(out.tracks[6], [[0, 0.0, 0.0]]);
  assert.deepEqual(out.vals, [2.0, 1.0, 2.0, 1.0, 0.0, 0.5, 0.0, 0.0, 0.0]);
});
