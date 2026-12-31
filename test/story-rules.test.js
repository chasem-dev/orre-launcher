'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const policy = require('../src/story-rules');
const edits = require('../src/story-edits');
const port = require('../src/port');

const required = value => ({ mode: 'required', value });
const recommended = value => ({ mode: 'recommended', value });
const rules = {
  expAll: required(true), expAllShare: required(0.6), prizeMoney: recommended(3),
  randomizerSeed: required('face'), generation6Pokemon: required(true),
  'rule.megaEvolution': required(true), battleRules: required(4), moveRelearner: required(true)
};

test('only known gameplay rules with valid choices can travel with a story', () => {
  assert.deepEqual(policy.normalize({
    ...rules, ...{ randomizerSeed: required('../bad'), prizeMoney: required(4), generation4Pokemon: required(1),
      textures: required(true), language: required('en'), savePath: required(''), expAll: { mode: 'always', value: true } }
  }, 'xd'), { expAllShare: required(0.6), generation6Pokemon: required(true), 'rule.megaEvolution': required(true), battleRules: required(4) });
  for (const game of ['xd', 'colosseum']) {
    const fields = policy.catalog({}, game);
    assert.equal(new Set(fields.map(row => row.key)).size, fields.length);
    for (const { key, value, options } of fields) {
      if (options === 'seed') continue;
      assert.ok(options.some(([v]) => v === value), key);
    }
  }
});

test('story settings leave personal settings intact and respect the local recommendation switch', () => {
  const personal = port.normalizeSettings({ prizeMoney: 1, battleRules: 7, generationPokemon: [4] });
  const before = structuredClone(personal);
  const story = policy.effective(personal, { rules }, 'colosseum');
  assert.equal(story.expAll, true);
  assert.equal(story.expAllShare, 0.6);
  assert.equal(story.prizeMoney, 1);
  assert.equal(story.randomizerSeed, '0000FACE');
  assert.equal(story.battleRules, 4);
  assert.ok(story.mechanics.includes('megaEvolution'));
  assert.ok(!story.mechanics.includes('zMoves'));
  assert.deepEqual(story.generationPokemon, [4, 6]);
  assert.equal(policy.effective(personal, { rules, useRecommendations: true }, 'colosseum').prizeMoney, 3);
  assert.deepEqual(personal, before);
  assert.equal(policy.effective(personal, null, 'colosseum'), personal);
});

test('store keeps local consent, shared stories always start with recommendations off', () => {
  const version = edits.normalizeVersion({ rules, useRecommendations: true });
  const { versions } = edits.normalizeStore({ xd: { versions: [version] } }).xd;
  assert.equal(versions[0].useRecommendations, true);
  const shared = edits.exportVersion(version, 'xd');
  assert.ok(!Object.hasOwn(shared, 'useRecommendations'));
  assert.ok(!Object.hasOwn(shared.rules, 'moveRelearner'));
  const imported = edits.importVersion({ ...shared, useRecommendations: true },
    { game: 'xd', species: [], moves: [], items: [], trainers: [], shadows: {}, shops: [] });
  assert.equal(imported.useRecommendations, false);
  assert.deepEqual(imported.rules, shared.rules);
});

test('battle EXP can reduce every award without changing the separate bench share', () => {
  const data = { game: 'xd', species: [], moves: [], items: [], trainers: [], shadows: {}, shops: [], decks: {} };
  const compile = (battleExp, useRecommendations = false) => edits.compileEdits(data,
    edits.normalizeVersion({ rules: { battleExp }, useRecommendations }, data)).text;
  assert.doesNotMatch(compile(recommended(0.6)), /^exp /m);
  assert.match(compile(recommended(0.6), true), /^exp 60$/m);
  assert.match(compile(required(2)), /^exp 200$/m);
  assert.doesNotMatch(compile(required(1)), /^exp /m);
  assert.doesNotMatch(compile(required(500)), /^exp /m);
  assert.equal(policy.catalog({}, 'colosseum').find(row => row.key === 'battleExp').value, 1);
});
