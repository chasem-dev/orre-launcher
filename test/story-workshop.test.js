'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const story = require('../src/story-edits');
const dialogue = require('../src/story-dialogue');
const { practice } = require('../src/story-practice');
const saves = require('../src/save-pokemon');

const member = (species, level = 12, row = 10) => ({ row, species, level, moves: [33, 0, 0, 0], item: 0,
  nature: null, gender: null, ability: 0, ivs: null, evs: Array(6).fill(0) });
const team = (first, second = null) => [first, second, null, null, null, null];

function fixture() {
  const raw = new Map();
  for (let i = 10; i <= 15; i++) {
    const row = Buffer.alloc(0x50);
    if (i <= 11) { row.writeUInt16BE(i - 9, 10); row[4] = 12; }
    raw.set(i, row);
  }
  const trainer = index => ({ key: 't' + index, index, nameId: index + 50, model: index, first: 10, sharedWith: ['Other trainer'],
    group: 'Story', name: 'Rider', team: team(member(1), member(2, 12, 11)) });
  return { game: 'colosseum', evMax: 255, abilityRandom: true, ivRandom: true, species: [1, 2, 3].map(id => ({ id, name: String(id) })),
    trainers: [trainer(20), trainer(21)], raw, moves: [{ id: 33, name: 'Tackle' }], items: [{ id: 13, name: 'Potion' }],
    shadows: {}, scents: [{ id: 543 }], shops: [], later: { species: [], moves: [], items: [], shadows: { ok: true } } };
}

test('field dialogue validates controls, keeps unrelated translations and updates a shared trainer name once', () => {
  const row = { id: 42, area: 'Town', text: '[1]Hello[2]', controls: ['{01}', '{3f:ab}'], font: 1 };
  const messages = [row], trainers = [{ nameId: 50, name: 'Rider' }, { nameId: 50, name: 'Rider' }];
  const edits = dialogue.normalize({ 42: '[1]Hello\nthere[2]', 43: 'Bad {01}', 44: 'one\ttwo', 0: 'Not a line' });
  assert.deepEqual(edits, { 42: '[1]Hello\nthere[2]' });
  dialogue.validate(messages, edits);
  assert.throws(() => dialogue.validate(messages, { 42: '[2]out of order[1]' }), /markers/);
  assert.throws(() => dialogue.validate(messages, { 1: 'Unknown' }), /missing/);
  const text = dialogue.combined('[font 0]\n2a\tBefore\n2b\tKeep\n32\tTrainer\n', messages, trainers, { dialogue: edits, names: { 50: 'Sam' } });
  assert.ok(text.includes('2b\tKeep'));
  assert.equal(text.match(/32\tSam/g).length, 1);
  assert.ok(!text.includes('Before'));
  assert.ok(text.includes('[font 1]\n2a\t{01}Hello\\nthere{3f:ab}'));
});

test('shared versions keep gifts, trainer appearances, scents, and a post-snag team without claiming another slot', () => {
  const data = fixture();
  const first = { ...member(2), addShadow: true, heart: 6300, catchRate: 220, replacement: { ...member(3, 35), addShadow: true, item: 13 } };
  const edits = story.normalizeVersion({ name: 'Summer', gifts: { 0: { ...member(3, 20), shiny: true }, 12: member(1) },
    trainers: { t20: team(first, member(2, 12, 11)) }, models: { t20: 21, t21: 250 }, names: { 70: 'Robin', 5000: 'Unknown' },
    scents: { 543: 1200, 544: 300 }, dialogue: { 42: 'Come this way.' } }, data);
  const copy = story.importVersion(JSON.stringify(story.exportVersion(edits, data.game)), data);
  assert.deepEqual(copy.names, { 70: 'Robin' });
  assert.deepEqual(copy.models, { t20: 21 });
  assert.deepEqual(copy.scents, { 543: 1200 });
  assert.deepEqual(copy.dialogue, edits.dialogue);
  assert.deepEqual(Object.keys(copy.gifts), ['0']);
  assert.equal(copy.trainers.t20[0].replacement.addShadow, undefined);
  const { text } = story.compileEdits(data, copy);
  assert.match(text, /^model 0 20 21$/m);
  assert.match(text, /^gift 0 3 20 0 0 255 255 1 33 /m);
  assert.match(text, /^scent 543 1200$/m);
  assert.match(text, /^addshadow 0 20 0 12 /m);
  assert.match(text, /^rematch 0 20 0 220 6300 [0-9a-f]{160}$/m);
  assert.match(text, /^split 20 10 5510$/m);
  assert.doesNotMatch(text, /^row 0 10 /m);
  const file = story.parseRunTeams('storyteams 1 colosseum\nrun cafe 4 7\n' + text.replace(/^split 20 10 /m, 'split 20 ').replace(/^row 0 /gm, 'row '));
  const run = story.runTeams(data, [file]);
  assert.equal(run.trainers.t20[0].species, 2);
  assert.equal(run.trainers.t21[0].species, 1);
  assert.equal(run.trainers.t20[1].species, 2);
});

test('an edit to a catch rate or gauge alone keeps the randomized encounter intact', () => {
  const data = fixture();
  const original = { ...member(2), shadow: 5 };
  data.shadows[5] = { id: 5, rows: [10], member: original };
  const version = story.normalizeVersion({ shadows: { 5: { ...original, heart: 4500, catchRate: 180 } } }, data);
  const { text } = story.compileEdits(data, version);
  assert.match(text, /^gauge 5 180 4500$/m);
  assert.doesNotMatch(text, /^row /m);
});

test('a practice match uses each edited level, the trainer name, and the local AI', () => {
  const data = fixture();
  const version = story.normalizeVersion({ names: { 70: 'June' }, trainers: { t20: team(member(2, 14), member(3, 23)) } }, data);
  const text = practice(data, version, { opponent: 't20', player: 'mirror', seed: 41 });
  assert.match(text, /^start 41 Player June 2 3 /m);
  for (const side of [0, 1]) assert.ok(text.includes(`level ${side} 0 14\nlevel ${side} 1 23`));
  assert.ok(text.endsWith('double\nmenu 0\ncpu 1\n'));
  assert.throws(() => practice(data, version, { opponent: 't20', player: 'save' }), /no available/);
  const save = { trainer: 'Player', members: [{ ...member(1, 45), moves: [[33, 0], [0, 0], [0, 0], [0, 0]],
    ivs: Array(6).fill(0), evs: Array(6).fill(0), rnd: 7, trainer: 3, ball: 4, ability: 0, friendship: 70,
    nicknameUnits: [], amari: 0xd03f }] };
  const saved = practice(data, version, { opponent: 't20', player: 'save', save });
  assert.ok(saved.includes(`level 0 0 45 0 ${0xd03f}`));
  assert.doesNotMatch(saved, /double\n/);
  version.trainers.t20[0].pack = 'missing:one';
  assert.throws(() => practice(data, version, { opponent: 't20', player: 'mirror' }), /Enable the pack/);
  assert.doesNotMatch(story.compileEdits(data, version).text, /^row 0 5510 /m);
});

test('Colosseum only reads extra Shadow records with the right save header, range and ownership', () => {
  const plain = Buffer.alloc(0x1e000), start = 0x1c508;
  assert.equal(saves.overflowRecord(plain, 97), null);
  plain.writeUInt32BE(0x43534531, start);
  plain.writeUInt32BE(16 + 32 * 158, start + 4);
  assert.equal(saves.overflowRecord(plain, 254), null);
  const mark = start + 16 + 157 * 32;
  plain[mark + 0x13] = 0xd1;
  plain[mark] = 3;
  plain.writeUInt16BE(150, mark + 16);
  plain[mark + 0x1a] = 0xd1;
  plain.writeUInt16BE(201, mark + 0x18);
  plain[mark + 0x1b] = 6;
  const snapshot = Buffer.from(plain);
  const result = saves.model({ game: 'colosseum', plain, extra: null });
  assert.equal(result.extraShadows[254].snagged, true);
  assert.equal(result.extraShadows[254].trainer, 201);
  assert.equal(result.extraShadows[254].slot, 5);
  assert.equal(result.extraShadows[254].species, 150);
  assert.equal(result.shadows[254], undefined);
  assert.equal(saves.overflowRecord(plain, 255), null);
  assert.equal(saves.overflowRecord(plain, 96), null);
  assert.deepEqual(plain, snapshot);
});

test('shared move references follow the installed pack through teams, gifts, attacks, TMs and evolutions', () => {
  function setup(id) {
    const data = fixture();
    data.tms = [{ id: 1, move: 33 }];
    if (id) data.later.moves.push({ id, name: 'Bash', pack: 'snow/bash', available: true });
    if (id !== 1000) data.later.moves.push({ id: 1000, name: 'Else', pack: 'another/bash', available: true });
    return data;
  }
  const first = { ...member(1), moves: [1000, 0, 0, 0] };
  const version = story.normalizeVersion({
    trainers: { t20: team({ ...first, addShadow: true, replacement: first }) },
    gifts: { 0: first }, attacks: { 1000: { power: 80 } }, tms: { 1: 1000 },
    growth: { 1: { slots: { 0: { kind: 16, value: 1000, to: 2 } } } }
  }, setup(1000));
  assert.deepEqual(version.packMoves, { 1000: 'snow/bash' });
  const shared = JSON.stringify(story.exportVersion(version, 'colosseum'));
  const without = setup(0), missing = story.importVersion(shared, without);
  assert.notEqual(missing.gifts[0].moves[0], 1000);
  const { text, skipped } = story.compileEdits(without, missing);
  assert.ok(skipped.moves > 0);
  assert.doesNotMatch(text, /^(?:attack|evolve|tm) /m);
  const later = setup(1004);
  for (const edit of [story.importVersion(shared, later), story.normalizeVersion(missing, later)]) {
    assert.equal(edit.gifts[0].moves[0], 1004);
    assert.equal(edit.trainers.t20[0].moves[0], 1004);
    assert.equal(edit.trainers.t20[0].replacement.moves[0], 1004);
    assert.equal(edit.tms[1], 1004);
    assert.equal(edit.attacks[1004].power, 80);
    assert.equal(edit.growth[1].slots[0].value, 1004);
    assert.deepEqual(edit.packMoves, { 1004: 'snow/bash' });
  }
});

test('moves and evolution slots validate and compile independently, including XD’s extra evolution method', () => {
  const data = fixture();
  data.later.species.push({ id: 252, pack: 'ocean/heart', available: true });
  const input = {
    attacks: { 99: { pp: 1 }, 33: { power: 65, pp: 22, contact: 2, typeId: 9, effectOf: 33, category: 3, target: 8, priority: -8 } },
    growth: {
      1: { curve: 4, slots: { 0: { kind: 4, to: 1, value: 30 }, 1: null, 2: { kind: 16, to: 333, pack: 'ocean/heart', value: 33 },
        3: { kind: 23, value: 7777, to: 3 }, 4: { kind: 7, to: 3, value: 13 }, 5: { kind: 4, to: 2, value: 13 } } },
      2: { curve: 9, slots: { 0: { kind: 4, to: 3, value: 101 } } }
    }
  };
  const version = story.normalizeVersion(input, data);
  assert.deepEqual(version.attacks, { 33: { power: 65, pp: 22, effectOf: 33 } });
  assert.deepEqual(version.growth, { 1: { curve: 4, slots: { 1: null, 2: { kind: 16, to: 252, pack: 'ocean/heart', value: 33 } } } });
  const { text } = story.compileEdits(data, version);
  assert.match(text, /^curve 1 4$/m);
  assert.match(text, /^evolve 1 1 0 0 0 0$/m);
  assert.match(text, /^evolve 1 2 16 0 33 252$/m);
  assert.match(text, /^attack 33 -100 22(?: -100){6} 65 33 -100$/m);
  const xd = { ...data, game: 'xd', trainers: [], decks: {} };
  assert.match(story.compileEdits(xd, version).text, /^evolve 1 2 17 0 33 252$/m);
});

test('Mega type overrides are scoped by species and stone. Custom stones remap when sharing versions', () => {
  const data = fixture();
  data.species[0].national = 359;
  data.later.items.push({ id: 912, name: 'Thornite', group: 'mega', pack: 'rose/thorn', available: true });
  data.shops = [{ id: 0, items: [13] }];
  data.chests = [{ id: 1, item: 13, count: 1 }];
  const input = {
    shops: { 0: [13, 912] }, prices: { 912: { price: 9900 } }, chests: { 1: { item: 912, count: 1 } },
    gifts: { 0: { ...member(1), item: 912 } }, growth: {
      1: { megaTypes: { 711: [17, 18], 677: [12, 9] } }, 2: { megaTypes: { 711: [17, 17] } }
    }
  };
  const version = story.normalizeVersion(input, data);
  assert.deepEqual(version.growth, { 1: { megaTypes: { 711: [17, 18] } } });
  assert.match(story.compileEdits(data, version).text, /^mega 359 711 17 18$/m);
  assert.deepEqual(version.packItems, { 912: 'rose/thorn' });
  const other = { ...data, later: { ...data.later, items: [{ ...data.later.items[0], id: 922 }] } };
  const remapped = story.importVersion(story.exportVersion(version, 'colosseum'), other);
  assert.equal(remapped.gifts[0].item, 922);
  assert.equal(remapped.prices[922].price, 9900);
  assert.deepEqual(remapped.shops[0], [13, 922]);
  assert.equal(remapped.chests[1].item, 922);
  assert.deepEqual(remapped.packItems, { 922: 'rose/thorn' });
});

test('presets retain Mega timing through sharing, a split row and an offline battle', () => {
  const data = fixture();
  const first = { ...member(1), item: 13, megaWhen: 40, shiny: true };
  const base = { name: 'Ridge', team: team(first, member(2)) };
  const v = story.normalizeVersion({ presets: [base, null, { name: 'Empty', team: team(null) }], trainers: { t20: base.team } }, data);
  const copy = story.importVersion(JSON.stringify(story.exportVersion(v, data.game)), data);
  assert.equal(copy.presets.length, 1);
  assert.equal(copy.presets[0].team[0].megaWhen, 40);
  copy.trainers.t20[0].megaWhen = 100;
  assert.equal(copy.presets[0].team[0].megaWhen, 40);
  assert.match(story.compileEdits(data, copy).text, /^row 0 5510 [a-f0-9]+ shiny 100$/m);
  const lines = practice(data, copy, { opponent: 't20', player: 'mirror' });
  assert.match(lines, /^level 1 0 12 100$/m);
  assert.match(lines, /^level 0 0 12$/m);
  for (const invalid of [-1, 0, 0.1, 102, '100\nrow 0 1']) {
    assert.equal(story.normalizeMember({ ...first, megaWhen: invalid }, data).megaWhen, undefined);
  }
});

test('Bottle Caps are bag items in each game, with separate numbers from pack stones', () => {
  for (const game of ['colosseum', 'xd']) {
    const data = fixture();
    data.game = game;
    data.decks = {};
    data.later.items = story.bottleCaps(game, true);
    const ids = game === 'xd' ? [956, 957] : [910, 911];
    assert.deepEqual(data.later.items.map(item => item.id), ids);
    assert.ok(story.bottleCaps(game, false).every(item => item.needsUpdate));
    assert.equal(story.normalizeMember({ ...member(2), item: ids[0] }, data).item, 0);
    data.shops = [{ id: 0, items: [13], locked: false }];
    const edit = story.normalizeVersion({ shops: { 0: ids } }, data);
    assert.deepEqual(edit.shops[0], ids);
    assert.ok(story.compileEdits(data, edit).text.includes(ids.join(' ')));
  }
});


test('field roles share compatible motion tables and exchange the original models in one step', () => {
  const { shufflePeople } = require('../src/story-teams.mjs');
  const data = fixture();
  data.npcs = [7, 7, 7, 18, 18, 9].map((motions, i) => ({ motions, id: 101 + i }));
  const choices = shufflePeople(data.npcs, 'ORRE');
  assert.deepEqual(choices, shufflePeople([...data.npcs].reverse(), 'ORRE'));
  const holes = [{ id: 1, motions: 4, slots: [0, 1, 3] }, { id: 2, motions: 4, slots: [0, 2, 3] }];
  assert.deepEqual(shufflePeople(holes, 'ORRE'), {});
  assert.equal(story.normalizeVersion({ npcs: { 1: 2 } }, { ...data, npcs: holes }).npcs, undefined);
  assert.deepEqual(Object.keys(choices), ['101', '102', '103', '104', '105']);
  assert.deepEqual(Object.values(choices).sort(), [101, 102, 103, 104, 105]);
  assert.equal(choices[104], 105);
  assert.equal(choices[105], 104);
  for (const [key, id] of Object.entries(choices)) assert.notEqual(+key, id);

  const raw = { npcs: { 101: 106, 102: 103, 103: 103, 104: 105, 105: 104, 106: 400, 107: 104, '-1': 104, '0105': 104 } };
  const version = story.normalizeVersion(raw, data);
  assert.deepEqual(version.npcs, { 102: 103, 104: 105, 105: 104 });
  const store = story.normalizeStore({ colosseum: { versions: [version] } });
  const shared = story.exportVersion(store.colosseum.versions[0], data.game);
  const copy = story.importVersion(JSON.stringify(shared), data);
  assert.deepEqual(copy.npcs, version.npcs);
  assert.equal(story.summarize(data, copy).npcs, 3);
  assert.deepEqual(story.compileEdits(data, copy).text.match(/^npc .*$/gm), ['npc 102 103', 'npc 104 105', 'npc 105 104']);
});

test('imported actors stay local and only replace known field and trainer models', () => {
  const data = fixture(), id = 'import:custom-rig-acc012';
  data.npcs = [{ id: 7 }];
  data.trainerModels = { 20: { file: 'pkx_rider.fsys' } };
  const localModels = { 'battle:20': id, 'field:7': id };
  const version = story.normalizeVersion({ localModels: { ...localModels, 'field:42': id, 'battle:7': id,
    'battle:21': 'import:../private', 'other:20': id, 'battle:020': id } }, data);
  assert.deepEqual(version.localModels, localModels);
  assert.equal(story.summarize(data, version).localModels, 2);
  const kept = story.normalizeStore({ colosseum: { versions: [version] } }).colosseum.versions[0];
  assert.deepEqual(kept.localModels, localModels);
  assert.deepEqual(require('../src/story-models').requests(data, kept), [
    { trainer: { file: 'pkx_rider.fsys' }, custom: id },
    { trainer: { file: 'people_archive.fsys', entry: 0x070400 }, custom: id }
  ]);
  const file = story.exportVersion(kept, data.game);
  assert.ok(!JSON.stringify(file).includes(id));
  assert.equal(story.importVersion({ ...file, localModels }, data).localModels, undefined);
  assert.ok(!story.compileEdits(data, kept).text.includes(id));
});
