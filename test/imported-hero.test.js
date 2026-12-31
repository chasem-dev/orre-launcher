'use strict';

// An imported character's game files, made from Wes's models on a Colosseum disc (COLO_TEST_ROM; skipped without one).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const hsd = require('../src/hsd-model');
const field = require('../src/hero-field');
const importedHero = require('../src/imported-hero');
const modelImport = require('../src/model-import');

const rom = process.env.COLO_TEST_ROM || '';
const glbFile = process.env.COLO_TEST_GLB || '';   // a rigged character .glb with PNG textures
const ready = fs.existsSync(rom) && fs.existsSync(glbFile);
const datOf = pkx => pkx.subarray(0x40, 0x40 + pkx.readUInt32BE(0));

function wesModels() {
  const { Disc } = require('../src/disc'), fsys = require('../src/fsys'), disc = new Disc(rom);
  try {
    const entry = ({ file, entry: id }) => { const all = fsys.entries(disc.file(file)); return Buffer.from((id === undefined ? all[0] : all.find(e => e.id === id)).data()); };
    return { wesField: entry(importedHero.WES_FIELD), wesBattle: entry(importedHero.WES_BATTLE) };
  } finally { disc.close(); }
}

test('a character plays Wes\'s field and battle clips, at his clip indices, with his battle slots on its own joints', { skip: !ready }, () => {
  const { decodePng } = require('../src/pokemon-packs');
  const decodeImage = bytes => { const i = decodePng(Buffer.from(bytes), { maxSide: 8192 }); return { width: i.width, height: i.height, rgba: i.rgba }; };
  const glb = fs.readFileSync(glbFile), { pkx } = modelImport.convert(glb, { decodeImage });
  const remake = still => modelImport.convert(glb, { decodeImage, still, weights: importedHero.GAME_WEIGHTS }).pkx;
  const { wesField, wesBattle } = wesModels();
  const fieldModel = hsd.parseModel(field.asPkx(importedHero.buildFieldModel(pkx, wesField, { remake })));
  assert.deepEqual(fieldModel.animations, hsd.parseModel(field.asPkx(wesField)).animations);
  assert.ok(fieldModel.shapes.length <= 120, `${fieldModel.shapes.length} meshes`);
  const battle = importedHero.buildBattleModel(pkx, wesBattle, { remake }), battleModel = hsd.parseModel(battle), wes = hsd.parseModel(wesBattle);
  assert.equal(battleModel.animations.length, wes.animations.length);
  assert.deepEqual(battleModel.motions, wes.motions);
  assert.equal(battleModel.blink, -1);
  assert.equal(battle.readUInt32BE(0x10), 5);
  const slots = 0x40 + Math.ceil(battle.readUInt32BE(0) / 32) * 32;
  for (let i = 0; i < battle.readUInt32BE(8); i++) for (let k = 0; k < 16; k++) {
    const joint = battle.readInt32BE(slots + i * 0xd0 + 0x4c + k * 4);
    assert.ok(joint === -1 || (joint >= 2 && joint < battleModel.joints.length), `slot ${i} joint ${joint}`);
  }
});

test('a character walks and runs with its own animations when they\'re picked, as fast as Wes', { skip: !ready }, () => {
  const moves = require('../src/imported-moves'), { decodePng } = require('../src/pokemon-packs');
  const decodeImage = bytes => { const i = decodePng(Buffer.from(bytes), { maxSide: 8192 }); return { width: i.width, height: i.height, rgba: i.rgba }; };
  const glb = fs.readFileSync(glbFile), { pkx, info } = modelImport.convert(glb, { decodeImage });
  const roles = moves.rolesOf(info);
  if (!Number.isInteger(roles.walk)) return;   // (a model with no walking animation)
  const remake = still => modelImport.convert(glb, { decodeImage, still, weights: importedHero.GAME_WEIGHTS }).pkx;
  const { wesField } = wesModels(), wesPkx = field.asPkx(wesField);
  const dat = field.asPkx(importedHero.buildFieldModel(pkx, wesField, { remake, roles })), model = hsd.parseModel(dat);
  assert.ok(model.shapes.length <= 120, `${model.shapes.length} meshes`);
  // the game moves a person by the lengths of its walk and run clips: as long as Wes's, it moves as fast as he does
  const own = field.clipSlots(datOf(dat)), his = field.clipSlots(wesField);
  for (const index of [2, 3]) assert.equal(own[index].end, his[index].end, `clip ${index} ends where Wes's does`);
  assert.deepEqual(model.animations.slice(4), hsd.parseModel(wesPkx).animations.slice(4), 'the rest are Wes\'s');
});

const xdRom = process.env.COLO_TEST_XD_ROM || '';
test('XD: a character plays Michael\'s field clips at XD\'s numbers, with his Snag clips, and says its joints for the game', { skip: !(fs.existsSync(xdRom) && fs.existsSync(glbFile)) }, () => {
  const { Disc } = require('../src/disc'), fsys = require('../src/fsys'), snag = require('../src/hero-snag'), { colosseumPkx } = require('../src/xd-disc');
  const { decodePng } = require('../src/pokemon-packs');
  const decodeImage = bytes => { const i = decodePng(Buffer.from(bytes), { maxSide: 8192 }); return { width: i.width, height: i.height, rgba: i.rgba }; };
  const glb = fs.readFileSync(glbFile), { pkx } = modelImport.convert(glb, { decodeImage });
  const remake = still => modelImport.convert(glb, { decodeImage, still, weights: importedHero.GAME_WEIGHTS }).pkx;
  const disc = new Disc(xdRom);
  let sources;
  try {
    const first = name => Buffer.from(fsys.entries(disc.file(name))[0].data());
    const people = fsys.entries(disc.file('people_archive.fsys')), entry = id => Buffer.from(people.find(e => e.id === id).data());
    sources = { michaelPeople: entry(importedHero.XD_MICHAEL_FIELD), more: importedHero.XD_MICHAEL_MORE.map(entry),
      wesBattleXd: first('pkx_ken_a1.fsys'), snagXd: first(snag.MICHAEL_SNAG), throwXd: first(snag.MICHAEL_BATTLE) };
  } finally { disc.close(); }
  const made = importedHero.buildXdModels(pkx, sources, { remake });
  const fieldModel = hsd.parseModel(field.asPkx(made.field));
  assert.equal(fieldModel.animations.length, field.CLIP_SLOTS);
  for (const index of [3, 5, 8]) assert.ok(fieldModel.animations[index] > 0, `XD's people clip ${index}`);
  const [neck, chest, legs, neckY] = made.fit.trim().split(' ').map(Number);
  assert.ok(neck >= 2 && neck < fieldModel.joints.length && chest >= 2 && chest < neck, `neck ${neck}, chest ${chest}`);
  assert.ok(legs > 0.5 && legs < 3 && neckY > 5 && neckY < 30);
  assert.equal(made.battle.subarray(made.battle.length - 16, made.battle.length - 12).toString('latin1'), 'CHCS');
  // what XD checks before it serves the file (host/xd/player.c snag_file): the kind of model, 0xC at 0x1A; and the head
  // joint one of the character's
  assert.equal(made.battle.readUInt16BE(0x1a), 0xc);
  assert.ok(made.battle.readUInt16BE(0x6e) >= 2 && made.battle.readUInt16BE(0x6e) < fieldModel.joints.length);
  const battle = hsd.parseModel(colosseumPkx(made.battle.subarray(0, made.battle.length - 16)));
  assert.ok(battle.animations.length > hsd.parseModel(colosseumPkx(sources.wesBattleXd)).animations.length, 'Michael\'s snag clips added');
});

for (const [game, disc, fieldId, trainerId] of [['colosseum', rom, 252, 38], ['xd', xdRom, 6151, 50]]) {
  test(`${game} field and battle imports use the gallery's motions and map look targets onto the new rig`,
    { skip: !fs.existsSync(disc) || !fs.existsSync(glbFile) }, t => {
      const store = require('../src/model-import-store'), story = require('../src/story-edits'), models = require('../src/story-models');
      const { decodePng } = require('../src/pokemon-packs');
      const glb = fs.readFileSync(glbFile);
      const { pkx, info } = modelImport.convert(glb, { decodeImage: bytes => decodePng(Buffer.from(bytes), { maxSide: 8192 }) });
      const userData = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'story-imports-'));
      t.after(() => fs.rmSync(userData, { recursive: true, force: true }));
      const { id } = store.save(userData, { label: 'Gallery sample', glb, pkx, info });
      const options = { userData, game, rom: disc }, file = path.join(userData, 'story.bin');
      const data = story.readStoryData(disc);
      const version = story.normalizeVersion({ localModels: { ['field:' + fieldId]: id, ['battle:' + trainerId]: id } }, data);
      const requests = models.requests(data, version);
      assert.deepEqual(models.write(options, { file, requests }), { count: 2, errors: [] });
      const bytes = fs.readFileSync(file);
      assert.equal(bytes.toString('ascii', 0, 4), 'SCM1');
      let cursor = 4;
      for (const request of requests) {
        const { trainer } = request;
        const raw = models.preview(options, request);
        const length = bytes.readUInt32BE(cursor + 4);
        const model = hsd.parseModel(raw);
        assert.ok(model.animations.length);
        if (trainer.entry) {
          assert.equal(bytes.readUInt32BE(cursor), trainer.entry);
          assert.equal(bytes[cursor + 8], 0);
          const mapped = bytes.subarray(cursor + 72, cursor + 200);
          assert.ok(mapped.some(joint => joint !== 255));
          assert.ok(mapped.every(joint => joint === 255 || (joint >= 2 && joint < model.joints.length)));
          assert.deepEqual(bytes.subarray(cursor + 200, cursor + 200 + length), raw.subarray(0x40));
          assert.equal(model.animations.length, data.npcs.find(row => row.id === fieldId).motions);
        } else {
          assert.equal(bytes.toString('ascii', cursor + 8, cursor + 8 + trainer.file.length), trainer.file);
          const battle = bytes.subarray(cursor + 200, cursor + 200 + length);
          assert.deepEqual(game === 'xd' ? require('../src/xd-disc').colosseumPkx(battle) : battle, raw);
        }
        cursor += 200 + length;
      }
      assert.equal(cursor, bytes.length);
      store.remove(userData, id);
      assert.equal(models.write(options, { file, requests }).count, 0, 'a deleted import cannot be reused from cache');
      assert.ok(!fs.existsSync(file) && !fs.existsSync(file + '.tmp'));
    });
}
