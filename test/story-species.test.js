'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const se = require('../src/story-edits');
const species = require('../src/story-species');
const baseline = { stats: [95,85,110,80,130,65], types: [17,7], abilities: [28,1], hidden: 2,
  compat: Array.from({length:50}, (_,i) => Number(i === 23)), machines: [2,1,...Array(132).fill(0)],
  eggs:[247,33], learnset: [[27,247],[1,33]] };
function sample(game = 'colosseum') {
  return { game, decks: {}, trainers: [], shadows: {}, shops: [], items: [], tms: [], chests: [], spots: [],
    species: [{ id: 196 }, { id: 197 }], moves: [{ id: 33 }, { id: 247 }, { id: 356, shadow: true }],
    abilityNames: { 28:'Synchronize', 1:'Stench', 2:'Drizzle' },
    later: { species: [], items: [], moves: [{ id: 358, available: false }] } };
}
function fields(data, edit) {
  const version = se.normalizeVersion({ species: { 197: edit } }, data);
  return se.compileEdits(data,version);
}
test('a species version survives storage and sharing, using game byte order and full field lengths', () => {
  const d = sample();
  const v = se.normalizeVersion({id:'sample', species:{197:baseline}},d);
  const kept = se.normalizeStore({ colosseum: {active:v.id, versions:[v]} }).colosseum.versions[0];
  const copy = se.importVersion(JSON.stringify(se.exportVersion(kept,d.game)), d);
  assert.deepEqual(copy.species,v.species);
  assert.equal(se.summarize(d,copy).species,1);
  const { text, changes } = se.compileEdits(d,copy);
  assert.equal(changes,8);
  assert.match(text,/species 197 eggs 00f70021(?:00){60}\n/);
  assert.match(text,/species 197 stats 005f0055006e005000820041\n/);
  assert.match(text,/species 197 types 1107\n/);
  assert.match(text,/species 197 abilities 1c01\n/);
  assert.match(text,/species 197 hidden 02\n/);
  assert.match(text,/species 197 compat (?:00){23}01(?:00){26}\n/);
  assert.match(text,/species 197 machines 0201(?:00){132}\n/);
  assert.match(text,/species 197 learnset 010000211b0000f7(?:00){232}\n/);
});
test('invalid or unavailable fields do not replace a valid field, grant shadow moves or erase a learnset', () => {
  const d = sample();
  const bad = { stats:[1,2,3,4,5,256], types:[9,1], abilities:[0,2], hidden:255, learnset:[[3,356]],
    compat:Array(49).fill(1), machines:Array(134).fill(3) };
  assert.equal(fields(d,bad).changes,0);
  assert.equal(fields(d,{learnset:[]}).changes,0);
  assert.equal(fields(d,{learnset:Array.from({length:61},(_,i)=>[i+1,33])}).changes,0);
  const later = {learnset:[[1,358]], types:[18,18], stats:baseline.stats};
  assert.equal(fields(d,later).changes,1);
  d.later.speciesEdits = false;
  assert.equal(fields(d,later).changes,0);
  const enabled = sample();
  enabled.later.fairy = true;
  enabled.later.moves[0].available = true;
  assert.equal(fields(enabled,later).changes,3);
});
test('Egg Moves distinguish default and empty, reject duplicates and respect availability', () => {
  const d = sample();
  assert.doesNotMatch(fields(d,{types:[17,17]}).text,/ eggs /);
  assert.match(fields(d,{eggs:[]}).text,/species 197 eggs (?:00){64}\n/);
  for (const eggs of [[33,33],[0],[356],[99],[358],['33'],null]) {
    assert.equal(fields(d,{eggs,types:[17,7]}).changes,1);
  }
  const many = sample();
  many.moves = Array.from({length:33},(_,i) => ({id:i+1}));
  const ids = many.moves.map(m => m.id);
  assert.equal(fields(many,{eggs:ids.slice(0,32)}).changes,1);
  assert.equal(fields(many,{eggs:ids}).changes,0);
});
test('missing packs cannot overwrite a present pack that moved into their old slot', () => {
  const data = sample();
  data.later.species = [{ id:253, pack:'present/one', available:true }];
  const original = { species:{
    252:{pack:'present/one', types:[10,2]},
    253:{pack:'missing/two', types:[11,11]}
  }};
  const v = se.importVersion(se.exportVersion(original, data.game), data);
  assert.equal(se.summarize(data, v).species, 2);
  const first = se.compileEdits(data, v);
  assert.match(first.text, /species 253 types 0a02/);
  assert.equal(first.skipped.species, 1);
  const stored = se.normalizeStore({ colosseum:{versions:[v]} }).colosseum.versions[0];
  const restored = sample();
  restored.later.species = [{id:252, pack:'missing/two', available:true}, ...data.later.species];
  const copy = se.importVersion(JSON.stringify(se.exportVersion(stored, data.game)), restored);
  const second = se.compileEdits(restored, copy);
  assert.equal(second.changes, 2);
  assert.match(second.text, /species 252 types 0b0b/);
  assert.match(second.text, /species 253 types 0a02/);
});
test('pack species through the last registry slot survive storage and XD remapping', () => {
  for (const game of ['colosseum','xd']) {
    const d = sample(game), id = game === 'xd' ? 4002 : 4000;
    d.later.species = [{id, pack:'high/slot', available:true}];
    const v = se.normalizeVersion({species:{2048:{pack:'high/slot', eggs:[33]}}},d);
    const saved = se.normalizeStore({[game]:{versions:[v]}})[game].versions[0];
    assert.match(se.compileEdits(d,saved).text,new RegExp('species ' + id + ' eggs 0021'));
    assert.equal(se.compileEdits(d,se.normalizeVersion({species:{[id]:{pack:'high/slot',hidden:0}}},d)).changes,1);
    assert.deepEqual(se.normalizeVersion({species:{4096:{pack:'high/slot',hidden:0}}},d).species,{});
  }
});
test('older versions ignore evolution overrides and retain other species edits', () => {
  const d = sample();
  const version = se.normalizeVersion({species:{197:{types:[17,7],evolutions:[[4,0,38,196]]}}},d);
  assert.deepEqual(version.species[197], {types:[17,7]});
  assert.doesNotMatch(se.compileEdits(d,version).text,/evolutions/);
  assert.equal(fields(d,{evolutions:[]}).changes,0);
});
test('XD converts later move IDs and overflow levels', () => {
  const d = sample('xd');
  const row = Buffer.alloc(0x124);
  row.writeUInt16BE(95,0x8e);
  d.species = [{id:197,national:197,profile:species.profile(row,0,true)}];
  const moves = Buffer.alloc(80);
  moves.set([1,0,1,102]);
  const p = species.profiles(d,{built:{}, ownRows:[{id:197, moves, more:{moves:[[30,359]]}}]},[],new Map([[197,[33,358]]]))[197];
  assert.deepEqual(p.eggs,[33,375]);
  assert.equal(p.stats[0],95);
  assert.deepEqual(p.learnset,[[1,375],[30,376]]);
});
for (const [game,disc] of [['colosseum',process.env.COLO_TEST_DISC],['xd',process.env.COLO_TEST_XD_DISC]]) {
  test(game + ' reads species and edits only the requested fields', {skip:!disc || !fs.existsSync(disc)}, () => {
    const d = se.readStoryData(disc);
    const all = Object.fromEntries(d.species.map(s => [s.id,s.profile]));
    const checked = se.normalizeVersion({species:all},d);
    for (const s of d.species) assert.deepEqual(Object.keys(checked.species[s.id]).sort(),Object.keys(s.profile).sort(),s.name);
    const p = d.species.find(s => s.id === 197).profile;
    assert.deepEqual(p.stats,[95,65,110,60,130,65]);
    assert.deepEqual(p.types,[17,17]);
    assert.deepEqual(p.abilities,[28,0]);
    assert.equal(p.compat.length,50);
    assert.ok(p.learnset.some(([lv,move]) => lv===23 && move===98));
    assert.equal(fields(d,{types:baseline.types}).changes,1);
    assert.equal(fields(d,baseline).changes,8);
  });
}
