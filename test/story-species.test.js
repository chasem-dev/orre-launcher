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
function tmEditor(data, current, run) {
  data = se.view(data, run);
  data.species[1].national ??= 197;
  data.later.profiles = { 197: { ...baseline, machines: Array(134).fill(0) } };
  data.species[1].name = 'Umbreon';
  const source = fs.readFileSync(require.resolve('../src/story-species-page.js'), 'utf8');
  const document = { getElementById: () => ({ scrollTop: 0, querySelector: () => null }), querySelector: () => null };
  const editor = require('node:vm').runInNewContext(source.replace('export function', 'function') + '\nspeciesEditor', { document, structuredClone });
  const panel = editor({ data, lookup: { species: new Map(data.species.map(s => [s.id,s])), moves: new Map([...data.moves, ...data.later.moves].map(m => [m.id,m])) },
    current: () => current, editable: () => current, changed() {}, renderDetail() {}, sprite: () => '', escape: String });
  const click = spAction => panel.click({ dataset: { spAction } });
  click('tab.3');
  return { panel, click };
}

test('TM search follows edited moves, expands extra matches and preserves checkbox edits', () => {
  const data = sample(), current = { species: {}, tms: { 17: 247 } };
  data.tms = [{ id: 17, name: 'TM17', move: 33 }, { id: 24, name: 'TM24', move: 33 }];
  data.moves = [{ id: 33, name: 'Tackle' }, { id: 247, name: 'Shadow Ball' }];
  data.later.items = [{ id: 1200, group: 'machines', name: 'TM51 · Roost', moveName: 'Roost', national: 355, available: true }];
  const { panel } = tmEditor(data, current);
  const search = value => {
    const nextElementSibling = {};
    panel.searchTms({ value, nextElementSibling });
    return nextElementSibling.innerHTML;
  };
  assert.match(search('shadowball'), /TM17/);
  assert.doesNotMatch(search('Tackle'), /TM17/);
  assert.match(search('tm 051'), /TM51<\/b> Roost/);
  assert.doesNotMatch(search('ROOST'), /TM24/);
  assert.match(search('999'), /No TMs match/);
  assert.deepEqual(current.species, {});
  assert.match(search('17'), /Shadow Ball/);
  panel.change({ type: 'checkbox', checked: true, dataset: { sp: 'regular.16' }, hasAttribute: () => false });
  assert.match(panel.detail(), /data-sp-search[^>]*value="17"/);
  const all = search('');
  assert.match(all, /regular.16" checked/);
  assert.match(all, /regular.23" checked/);
  assert.match(all, /TM51<\/b> Roost/);
});

test('TM Learning starts from game flags and keeps other moves when editing either range', () => {
  const data = sample(), current = { species: {} };
  data.tms = Array.from({ length: 50 }, (_, i) => ({ id: i + 1, move: i === 16 ? 182 : 33 }));
  data.later.items = se.cornerItems(data, [], true);
  data.later.historicalTms = true;
  const { panel, click } = tmEditor(data, current);
  const toggle = (sp, checked) => panel.change({ type: 'checkbox', checked, dataset: { sp }, hasAttribute: () => false });
  const html = panel.detail();
  assert.equal(html.match(/type="checkbox"/g).length, 184);
  assert.doesNotMatch(html, /historical|<details|Use only checked|<select/i);
  assert.match(html, /regular.16" checked/);
  assert.match(html, /machines.7" checked/); // Endure
  assert.deepEqual(current.species, {});
  toggle('regular.23', false);
  assert.equal(current.species[197].regular[16], 0);
  toggle('machines.0', true); // Roost is off, but the selection survives.
  toggle('machines.7', false);
  assert.match(panel.detail(), /machines.0" checked[^]*?Roost \(off\)/);
  assert.deepEqual(Array.from(current.species[197].machines.slice(0,8)), [1,0,0,0,0,0,0,2]);
  assert.match(se.compileEdits(data, se.normalizeVersion(current, data)).text, /species 197 machines 0100000000000002/);
  toggle('machines.7', true);
  assert.equal(current.species[197].machines[7], 0);
  click('reset.tms');
  assert.equal(current.species[197], undefined);
  assert.match(panel.detail(), /regular.23" checked/);
  assert.match(panel.detail(), /machines.7" checked/);
  toggle('regular.16', false);
  assert.equal(current.species[197].regular[16], 2);
  toggle('regular.16', true);
  assert.equal(current.species[197], undefined);
});

test('one TM edit survives sharing without pinning unrelated historical learners', () => {
  const data = sample(), current = { species: {} };
  data.tms = [{ id: 4, move: 347 }, { id: 24, move: 85 }];
  data.later.historicalTms = true;
  const { panel } = tmEditor(data, current);
  assert.match(panel.detail(), /regular.3" checked/);
  panel.change({ type: 'checkbox', checked: false, dataset: { sp: 'regular.23' }, hasAttribute: () => false });
  const saved = se.importVersion(JSON.stringify(se.exportVersion(current, data.game)), data);
  assert.match(se.compileEdits(data, saved).text, /species 197 regular (?:00){23}02(?:00){26}\n/);
  data.later.historicalTms = false;
  assert.doesNotMatch(tmEditor(data, saved).panel.detail(), /regular.(3|23)" checked/);
  data.later.historicalTms = true;
  const restored = tmEditor(data, saved).panel.detail();
  assert.match(restored, /regular.3" checked/);
  assert.doesNotMatch(restored, /regular.23" checked/);
  assert.equal(fields(data, { regular: Array(50).fill(3) }).changes, 0);
});

test('trainer learnsets and abilities follow the same field availability as game export', () => {
  const data = sample();
  data.later.abilityNames = { 124: 'Tangled Feet' };
  data.later.activeAbilities = [];
  const edit = { learnset: [[1,33],[5,358]], abilities: [28,124], hidden: 1 };
  const current = { species: { 197: edit } };
  const panel = () => tmEditor(data, current).panel;
  assert.deepEqual(panel().learnset(197), baseline.learnset);
  assert.deepEqual(Array.from(panel().abilityChoices(197), a => a.name), ['Synchronize', 'Stench', 'Stench']);
  assert.equal(fields(data, edit).changes, 1);
  data.later.hidden = { on: false };
  assert.equal(panel().abilityChoices(197), null);
  assert.equal(fields(data, edit).changes, 0);
  const enabled = sample();
  enabled.later = { ...data.later, activeAbilities: [124], moves: [{ id: 358, available: true }] };
  const active = tmEditor(enabled, current).panel;
  assert.deepEqual(active.learnset(197), edit.learnset);
  assert.deepEqual(Array.from(active.abilityChoices(197), a => a.name), ['Synchronize', 'Tangled Feet']);
  assert.equal(fields(enabled, edit).changes, 2);
  enabled.later.speciesEdits = false;
  assert.deepEqual(tmEditor(enabled, current).panel.learnset(197), baseline.learnset);
  assert.equal(tmEditor(enabled, current).panel.abilityChoices(197), null);
});

test('TM defaults track generation settings, run filters and the current move assignment', () => {
  const data = sample(), current = { species: {} };
  data.tms = [{ id: 17, move: 182 }];
  data.later.items = se.cornerItems(data, [], true);
  const html = run => tmEditor(data, current, run).panel.detail();
  assert.doesNotMatch(html(), /regular.16" checked|machines.7" checked/);
  data.later.species.push({ generation: 4, national: 388, available: true });
  assert.match(html(), /machines.7" checked/);
  assert.doesNotMatch(html({ generations: 4 }), /machines.7" checked/);
  data.later.historicalTms = true;
  assert.match(html(), /regular.16" checked/);
  current.tms = { 17: 33 };
  assert.doesNotMatch(html(), /regular.16" checked/);
  current.tms = { 17: 182 };
  data.species[1].pack = 'custom';
  assert.doesNotMatch(html(), /regular.16" checked/);
});

test('Ice Beam follows Alolan Vulpix’s form row in both games', () => {
  for (const game of ['colosseum', 'xd']) {
    const data = sample(game), id = game === 'xd' ? 781 : 779;
    data.species[1].national = 37;
    data.species.push({ id, national: 37, name: 'Alolan Vulpix', profile: baseline });
    data.tms = [{ id: 13, move: 58 }];
    data.later.historicalTms = true;
    const { panel } = tmEditor(data, { species: {} });
    panel.select(197);
    assert.doesNotMatch(panel.detail(), /regular.12" checked/);
    panel.select(id);
    assert.match(panel.detail(), /regular.12" checked/);
  }
});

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
  assert.match(text,/species 197 regular (?:02){23}01(?:02){26}\n/);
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

test('Pokédex follows only active, playable Story fields and keeps packs distinct from their base', () => {
  const d = sample('xd');
  d.later.hidden = { on: true };
  d.later.species = [{ id: 4002, pack: 'night/one', available: true }, { id: 415, available: true }];
  const list = { species: [{ id: 197, national: 197, types: ['Dark'] }], packs: [
    { key: 'pack:night/one', pack: {}, national: 197, speciesId: 4002, status: { kind: 'pack' } },
    { key: 'pack:generation:387', pack: {}, speciesId: 415, status: { kind: 'generation' } }
  ] };
  const versions = [
    { id: 'a', name: 'Night', species: { 197: { types: [17,7], hidden: 0, abilities: [28,0] },
      252: { pack: 'night/one', stats: baseline.stats }, 4002: { pack: 'missing/two', types: [3,3] },
      415: { types: [18,18], hidden: 2 } } },
    { id: 'b', name: 'Day', species: { 197: { types: [10,10] } } }
  ];
  const show = active => se.pokedexStory(list, se.normalizeStore({xd: { active, versions }}).xd, () => d);
  const a = show('a');
  assert.deepEqual(a.species[0].story, { types: ['Dark','Ghost'], hiddenAbility: null, abilities: ['Synchronize'] });
  assert.equal(a.species[0].storyName, 'Night');
  assert.deepEqual(a.packs[0].story, { stats: baseline.stats });
  assert.deepEqual(a.packs[1].story, { hiddenAbility: 'Drizzle' });
  assert.deepEqual(show('b').species[0].story, { types: ['Fire'] });
  assert.equal(show(null), list);
  assert.equal(list.species[0].story, undefined);
  d.later.hidden.on = false;
  assert.equal(show('a').packs[1].story, undefined);
  d.later.speciesEdits = false;
  assert.deepEqual(show('a'), list);
});
