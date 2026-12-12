'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { items } = require('../src/generations/bag-items.json');
const held = ['gen4', 'gen6', 'gen7'].flatMap(generation => require(`../src/generations/${generation}-items.json`).items);

// The game's numbers (host/gen6_items.h): the Ability Capsule and Patch after generation 7's held items, then the 21 mints
test('the bag items follow the held items, the Capsule, the Patch, then the mints', () => {
  assert.equal(items.length, 23);
  assert.deepEqual(items.map(item => item.id), items.map((_, i) => 0x310 + i));
  assert.deepEqual(items.slice(0, 2).map(item => [item.name, item.coupons]), [['Ability Capsule', 3000], ['Ability Patch', 6000]]);
  assert.equal(items[1].needs, 'hiddenAbilities');
  const heldIds = new Set(held.map(item => item.id));
  assert.ok(items.every(item => !heldIds.has(item.id)), 'no bag item is in a held items list');
});

test('each mint gives a different nature, at a vitamin\'s price; only the Serious Mint a neutral one', () => {
  const mints = items.slice(2);
  assert.equal(new Set(mints.map(mint => mint.nature)).size, 21);
  for (const mint of mints) {
    assert.match(mint.name, /^[A-Z][a-z]+ Mint$/);
    assert.equal(mint.doc, `Gives a Pokémon the ${mint.name.replace(' Mint', '')} nature.`);
    assert.equal(mint.price, 9800);
  }
  const neutral = mints.filter(mint => Math.floor(mint.nature / 5) === mint.nature % 5).map(mint => mint.name);
  assert.deepEqual(neutral, ['Serious Mint']);   // (Sword and Shield's one neutral mint)
});
