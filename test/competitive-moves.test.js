'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { pick } = require('../src/competitive-moves');

// moves 1-9 do damage, 50+ don't; 89 hits everyone around
const attack = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 89]), partner = new Set([89]);

test('competitive moves: the four most used it can know at its level, in order of use', () => {
  const list = [50, 0, 1, 30, 51, 0, 52, 20, 2, 0, 53, 0];
  assert.deepEqual(pick({ list, level: 25, attack }), [50, 51, 52, 2], 'Lv 30 move left out at 25');
  assert.deepEqual(pick({ list, level: 30, attack }), [50, 1, 51, 52]);
  assert.deepEqual(pick({ list, level: 25, attack, known: move => move !== 51 }), [50, 52, 2, 53], 'a move the game lacks is left out');
});

test('competitive moves: fewer than four, the rest its latest level-up moves', () => {
  assert.deepEqual(pick({ list: [1, 0, 50, 0], level: 10, own: [3, 4, 50, 5], attack }), [1, 50, 5, 4]);
  assert.deepEqual(pick({ list: [1, 0], level: 10, own: [0, 0, 0, 2], attack }), [1, 2, 0, 0]);
});

test('competitive moves: at least one that does damage', () => {
  // the most used one that does, past the first four, takes the fourth place
  assert.deepEqual(pick({ list: [50, 0, 51, 0, 52, 0, 53, 0, 54, 0, 3, 0, 4, 0], level: 10, attack }), [50, 51, 52, 3]);
  // none in the list: its latest level-up move that does
  assert.deepEqual(pick({ list: [50, 0, 51, 0, 52, 0, 53, 0], level: 10, own: [6, 7, 55, 56], attack }), [50, 51, 52, 7]);
  // fewer than four and none that does: it goes in the next free place
  assert.deepEqual(pick({ list: [50, 0], level: 10, own: [0, 0, 8, 51], attack }), [50, 51, 8, 0]);
});

test('competitive moves: a team with a Shadow Pokémon goes without moves that hit its partner', () => {
  const list = [89, 0, 50, 0, 1, 0, 51, 0];
  assert.deepEqual(pick({ list, level: 10, attack, partner }), [89, 50, 1, 51]);
  assert.deepEqual(pick({ list, level: 10, own: [89, 0, 0, 2], attack, partner, careful: true }), [50, 1, 51, 2]);
});

test('competitive moves: none it can know', () => {
  assert.equal(pick({ list: [1, 40], level: 10, attack }), null);
  assert.equal(pick({ list: [], level: 10 }), null);
  assert.equal(pick({ list: undefined, level: 10 }), null);
});
