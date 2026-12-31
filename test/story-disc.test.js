'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { lzss, entries } = require('../src/fsys');
const { editable, compress } = require('../src/story-disc-archive');
const { prepare, writeCopy, writeShops } = require('../src/story-disc');
const { Disc } = require('../src/disc');
const story = require('../src/story-edits');
const { makeStoryPack } = require('../src/hero-story');

function temp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orre-story-disc-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test('disc compression round trips literals, partial groups, overlaps and a wrapped ring', () => {
  for (const src of [Buffer.alloc(0), Buffer.from('ab'), Buffer.from('abbcdefgha'), Buffer.alloc(80000, 42),
    Buffer.from(Array.from({ length: 65537 }, (_, i) => (i ** 2 + Math.floor(i / 17)) & 255))]) {
    const packed = compress(src);
    assert.equal(packed.readUInt32BE(8), packed.length);
    assert.deepEqual(lzss(packed), src);
  }
});

test('a repacked member must fit before the next entry, with no changes to its neighbours', () => {
  const archive = Buffer.alloc(0x204);
  archive.write('FSYS');
  archive.writeUInt32BE(2, 12);
  archive.writeUInt32BE(0x40, 0x18);
  archive.writeUInt32BE(0x50, 0x40);
  for (let i = 0; i < 2; i++) {
    const record = 0x60 + 0x30 * i;
    const stored = compress(Buffer.alloc(500, i));
    archive.writeUInt32BE(record, 0x50 + 4 * i);
    archive.writeUInt32BE(0x100 + i * 0x60, record + 4);
    archive.writeUInt32BE(500, record + 8);
    archive.writeUInt32BE(0x80000000, record + 12);
    archive.writeUInt32BE(stored.length, record + 20);
    archive.writeUInt32BE(0xe0 + i * 4, record + 36);
    archive.write('s' + i, 0xe0 + i * 4);
    stored.copy(archive, 0x100 + i * 0x60);
  }
  const edit = editable(archive), changed = edit.get('s0');
  changed[5] = 1;
  const result = edit.finish();
  assert.deepEqual(entries(result)[0].data(), changed);
  assert.deepEqual(result.subarray(0x160), archive.subarray(0x160));
  assert.equal(entries(archive)[0].data()[5], 0);
  for (let i = 0; i < 500; i++) changed[i] = i;
  assert.throws(() => edit.finish(), /does not fit/);
});

test('shop lists may share storage but cannot grow into the following table', () => {
  const bytes = Buffer.alloc(40, 0xaa), layout = { rows: 0, lists: 16 };
  for (let i = 0; i < 3; i++) bytes.writeUInt16BE(i === 0 ? 0 : 3, 2 + i * 4);
  const shops = [0, 1, 2].map(id => ({ id, items: [4, 5] }));
  writeShops(bytes, layout, shops, new Map([[0, [6, 7]]]));
  assert.equal(bytes.readUInt16BE(6), bytes.readUInt16BE(10));
  assert.equal(bytes.readUInt16BE(16), 6);
  assert.equal(bytes.readUInt16BE(28), 0xaaaa);
  assert.throws(() => writeShops(bytes, layout, shops, new Map([[1, [8, 9, 10]]])), /more item slots/);
});

test('a disc copy is exclusive and verified, and removes its own incomplete output', t => {
  const root = temp(t), rom = path.join(root, 'source.iso'), target = path.join(root, 'edited.iso');
  const bytes = Buffer.alloc(0x600);
  bytes.writeUInt32BE(0x500, 0x424);
  bytes.writeUInt32BE(12, 0x428);
  bytes.writeUInt32BE(1, 0x508);
  fs.writeFileSync(rom, bytes);
  const s = fs.statSync(rom);
  const plan = { size: s.size, source: [s.dev, s.ino, s.size, s.mtimeMs].join('/'), ranges: [{ at: 0x530, bytes: Buffer.from('edit') }] };
  assert.throws(() => writeCopy(rom, rom, plan), /never replaced/);
  assert.throws(() => writeCopy(rom, target, { ...plan, source: 'stale' }), /changed/);
  assert.throws(() => writeCopy(rom, target, { ...plan, ranges: [{ at: s.size, bytes: Buffer.from('bad') }] }), /changed/);
  assert.equal(fs.existsSync(target), false);
  writeCopy(rom, target, plan);
  assert.deepEqual(fs.readFileSync(rom), bytes);
  bytes.write('edit', 0x530);
  assert.deepEqual(fs.readFileSync(target), bytes);
  assert.throws(() => writeCopy(rom, target, plan), /never replaced/);
});

for (const [game, rom] of [['colosseum', process.env.COLO_TEST_DISC], ['xd', process.env.COLO_TEST_XD_DISC]]) {
  const skip = !rom || !fs.existsSync(rom) ? 'set COLO_TEST_DISC / COLO_TEST_XD_DISC to run' : false;
  test(`${game} verifies data against the source disc and excludes teams needing extra rows`, { skip }, t => {
    const data = story.readStoryData(rom), xd = game === 'xd';
    const trainer = data.trainers.find(r => r.key === (xd ? '1:218' : 't15'));
    const team = structuredClone(trainer.team);
    const k = team.findIndex(m => m && !m.shadow && !m.shared);
    team[k].level = 37;
    const needsRows = xd ? data.trainers.find(r => r !== trainer && r.team.some(m => !m) && r.team.some(m => m && !m.shadow))
      : data.trainers.find(r => r.sharedWith.length);
    const extra = structuredClone(needsRows.team);
    extra[xd ? extra.indexOf(null) : 0] = team[k];
    const input = story.normalizeVersion({
      trainers: { [trainer.key]: team, [needsRows.key]: extra }, tms: { 1: 84 },
      attacks: { 33: { pp: 25, category: 2 } }, shops: { 0: [13, 4, 14] },
      shadows: { 1: { ...data.shadows[1].member, catchRate: 155, heart: 5700 } }
    }, data);
    const plan = prepare(rom, game, input);
    assert.equal(plan.included['Pokémon rows'], 1);
    assert.equal(plan.omitted['Teams needing new or separate rows'], 1);
    assert.equal(plan.omitted['Physical/special split'], 1);
    const disc = new Disc(rom);
    try {
      const common = plan.ranges.find(r => r.at === disc.files.get('common.fsys').offset);
      const rel = require('../src/pokedex').relData(entries(common.bytes).find(row => row.name === 'common_rel').data());
      const moves = (xd ? story.discLayout.XD : story.discLayout.COLO).moves;
      assert.equal(rel[moves.offset + moves.size * 33 + 1], 25);
      assert.equal(plan.ranges.find(r => r.at === disc.dolExtent().offset).bytes.length, disc.dolExtent().size);
    } finally { disc.close(); }
    const model = data.trainers.find(row => row.model === (xd ? 34 : 38)).model;
    const looks = { colors: {}, trainers: [{ id: String(model), ...data.trainerModels[model], hues: { 0: 85 } }] };
    const pack = makeStoryPack(rom, game, looks, temp(t));
    assert.ok(JSON.parse(fs.readFileSync(path.join(pack, 'made.json'))).textures > 0);
  });
}
