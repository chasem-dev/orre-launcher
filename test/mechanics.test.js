'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mechanics = require('../src/mechanics');

test('each generation\'s rules are a preset of the mechanics up to it; Colosseum\'s have none', () => {
  assert.deepEqual(mechanics.preset(3), []);
  assert.deepEqual(mechanics.preset(4), ['physicalSpecialSplit', 'sandstormRockSpecialDefense']);
  const six = mechanics.preset(6);
  assert.equal(six.length, mechanics.MECHANICS.filter(each => each.generation <= 6).length);
  assert.ok(!six.includes('zMoves') && six.includes('megaEvolution'));
  // Sun and Moon includes mechanics through generation 7.
  assert.equal(mechanics.preset(7).length, mechanics.MECHANICS.filter(each => each.generation <= 7).length);
  assert.ok(mechanics.preset(7).includes('zMoves') && mechanics.preset(7).includes('burn'));
  assert.ok(six.includes('gen6Types') && six.includes('damage') && six.includes('hiddenAbilities'));
});

test('a player\'s changes go on top of the preset, and come back as the same changes', () => {
  const chosen = mechanics.choose(6, { criticalHits: false, bogus: true, sleep: 'no' });
  assert.ok(!chosen.includes('criticalHits') && chosen.includes('sleep'));
  assert.deepEqual(mechanics.changesFrom(6, chosen), { criticalHits: false });
  // the engine's need rules of generation 4 or later; the launcher's don't
  assert.deepEqual(mechanics.choose(3, { criticalHits: true, gen6Types: true, physicalSpecialSplit: true }), ['physicalSpecialSplit', 'gen6Types']);
  assert.deepEqual(mechanics.choose(4, { damage: true }), ['physicalSpecialSplit', 'sandstormRockSpecialDefense', 'damage']);
});

test('the game\'s features are a bit for each of its mechanics, as host/mechanics.h numbers them', () => {
  assert.equal(mechanics.features(mechanics.preset(6)), 0x1FFFF);   /* (Z-Moves, generation 7's, in no preset) */
  assert.equal(mechanics.features(['zMoves']), 1 << 17);
  assert.equal(mechanics.features(['physicalSpecialSplit', 'gen6Types', 'gen6Stats']), 1);
  const bits = mechanics.MECHANICS.filter(each => each.bit !== undefined).map(each => each.bit);
  assert.equal(new Set(bits).size, bits.length);
});

test('Gen 8/9 is opt-in and requires Gen 7 battle rules', () => {
  const settings = require('../src/port').normalizeSettings;
  const bits = mechanics.MECHANICS.filter(each => each.bit !== undefined).map(each => each.bit);
  assert.deepEqual(bits, [...Array(26).keys()]);
  assert.equal(mechanics.features(['gen89']), 1 << 25);
  for (const battleRules of mechanics.GENERATIONS) {
    assert.ok(!mechanics.preset(battleRules).includes('gen89'));
    const chosen = settings({ battleRules, mechanicChanges: { gen89: true } });
    assert.equal(chosen.mechanics.includes('gen89'), battleRules === 7);
    assert.deepEqual(settings(JSON.parse(JSON.stringify(chosen))).mechanicChanges, chosen.mechanicChanges);
    assert.equal(settings({ ...chosen, battleRules: 6, generation7Pokemon: true }).mechanics.includes('gen89'), false);
  }
  assert.ok(mechanics.choose(7, { gen89: true, gen6Types: false }).includes('gen6Types'));
  assert.deepEqual(mechanics.choose(7, { modernBattle: true, gen8Moves: true, gen9CompetitiveItems: true }), mechanics.preset(7));
});

test('Gen 8/9 temporarily enables Fairy types and restores the previous preference on disable', () => {
  const settings = require('../src/port').normalizeSettings;
  for (const gen6Types of [false, true]) {
    const start = settings({ battleRules: 7, mechanicChanges: { gen6Types } });
    const on = settings({ ...start, mechanicChanges: { ...start.mechanicChanges, gen89: true } });
    assert.equal(on.fairyType, true);
    const reloaded = settings(JSON.parse(JSON.stringify(on)));
    const off = settings({ ...reloaded, mechanicChanges: { ...reloaded.mechanicChanges, gen89: false } });
    assert.equal(off.fairyType, gen6Types);
    assert.deepEqual(off.mechanicChanges, start.mechanicChanges);
  }
});

test('one switch gates all eight held items', () => {
  const items = require('../src/save-items');
  for (let id = 0x327; id <= 0x32e; id++) {
    assert.match(items.problem(id, { gen7Items: true }), /Gen 8.9 moves/);
    assert.equal(items.problem(id, { gen89: true }), null);
  }
});
