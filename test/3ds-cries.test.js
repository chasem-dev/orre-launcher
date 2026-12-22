'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const port = require('../src/port');

const dir = path.join(__dirname, '..', 'scripts', '3ds2pkx');
const python = ['python3', 'python'].find(name => spawnSync(name, ['--version']).status === 0);

test('3DS cries: Pikachu extra voice clips shift PV026+ only, not Bulbasaur through Pikachu', { skip: !python }, () => {
  const result = spawnSync(python, ['-I', '-c', `
import struct, sys
sys.path.insert(0, sys.argv[1])
import cries

def make_cseq(label):
    if not label:
        return b'CSEQ' + b'\\x00' * 16
    raw = label.encode('ascii') + b'\\x00'
    # LABL header: 'LABL' + size + count(1) + pad(4) + loff(12) + pad(8) + slen + raw
    labl = b'LABL' + struct.pack('<IIIIII', 0, 1, 0, 12, 0, 0) + struct.pack('<I', len(raw)) + raw
    return b'CSEQ' + labl

cseqs = [
    make_cseq('PV001'), make_cseq(''), make_cseq(''), make_cseq(''), make_cseq(''),
    make_cseq('PV003_M01'), make_cseq(''),
    make_cseq('PV019'), make_cseq(''), make_cseq(''), make_cseq(''), make_cseq(''),
    make_cseq('PV022'), make_cseq(''), make_cseq(''), make_cseq(''), make_cseq(''),
    make_cseq('PV025'), make_cseq('PV025_BT'), make_cseq('PV025'), make_cseq('PV025_BT'),
    make_cseq('PV026'), make_cseq(''), make_cseq(''), make_cseq(''), make_cseq(''),
    make_cseq('PV027'), make_cseq(''), make_cseq(''), make_cseq(''), make_cseq(''),
]
# 10 CSEQ groups total, plus 3 extra Pikachu CWARs (13 CWARs total -> offset +3 after PV025)
cseq_end = len(cseqs)
entries = cseqs + [b'CWAR' + struct.pack('<I', i) for i in range(13)]

class FakeGarc:
    entry_cnt = len(entries)
    def get_entry_raw(self, i): return entries[i]
    def get_entry(self, i, decomp=False): return entries[i]

class FakeRom:
    def garc(self, p):
        assert p == '/a/0/7/3'
        return FakeGarc()

cmap = cries.build_cry_map(FakeRom())
# Pre-Pikachu and Pikachu's main cry: 1:1 (no +3 shift)
assert cmap['PV001'] == cseq_end + 0, cmap
assert cmap['PV003_M01'] == cseq_end + 1, cmap
assert cmap['PV019'] == cseq_end + 2, cmap
assert cmap['PV022'] == cseq_end + 3, cmap
assert cmap['PV025'] == cseq_end + 4, cmap
# Post-Pikachu: shifted by +3 past the 3 extra Pikachu voice CWARs
assert cmap['PV026'] == cseq_end + 8 + 3, cmap
assert cmap['PV027'] == cseq_end + 9 + 3, cmap
print('ok')
`, dir], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'ok');
});

test('3DS cries: remade version marks Bulbasaur through Pikachu outdated without touching Raichu+', () => {
  const models = fs.mkdtempSync(path.join(os.tmpdir(), 'usum-cries-'));
  try {
    for (const n of [3, 6, 19, 25, 26, 52]) {
      fs.mkdirSync(path.join(models, String(n)));
      fs.writeFileSync(path.join(models, String(n), 'models-version.txt'), '38\n');
    }
    assert.deepEqual([...port.usumOutdated(models, [3, 6, 19, 25, 26, 52])].sort((a, b) => a - b), [3, 6, 19, 25]);
    fs.writeFileSync(path.join(models, '19', 'models-version.txt'), '39\n');
    assert.deepEqual([...port.usumOutdated(models, [3, 6, 19, 25, 26, 52])].sort((a, b) => a - b), [3, 6, 25]);
  } finally {
    fs.rmSync(models, { recursive: true, force: true });
  }
});
