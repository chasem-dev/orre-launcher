'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ordinary, transplant, copyRun, levelFor, drawFor, pickSpecies, evolve, heldOptions, appearances, heldRoller, randomSize, sizedTeam, extraPlan, families } = require('../src/story-teams.mjs');

const member = (species, level = 32) => ({ species, level, moves: [1, 2, 3, 4] });

test('copying a member carries its moves but leaves both Shadow identities and rematches in place', () => {
  const source = { ...member(1), shiny: true, row: 9, addShadow: true, heart: 2000, catchRate: 120, replacement: member(4) };
  const dest = { ...member(2), shadow: 3, shadowMoves: [100, 101], heart: 3000, catchRate: 80 };
  const pasted = transplant(source, dest);
  assert.deepEqual(pasted, { ...dest, species: 1 });
  assert.equal(transplant(source, dest, true).species, 2);
  pasted.shadowMoves[0] = 5;
  pasted.moves[0] = 6;
  assert.equal(dest.shadowMoves[0], 100);
  assert.equal(source.moves[0], 1);
  assert.deepEqual(ordinary(source), { ...member(1), shiny: true });
  assert.deepEqual(transplant(null, dest), dest);
  assert.deepEqual(transplant(member(3), source).replacement, member(4));
});

test('rematches scale from destination levels, cap at 100 and never follow a cycle or disabled evolution', () => {
  assert.equal(levelFor(member(1), 0, [member(2, 15)], 20), 18);
  assert.equal(levelFor(member(1), 2, [member(2, 95), null], 20), 100);
  assert.equal(levelFor(member(1), 2, [null], 0), 32);
  const species = new Map([
    [1, { evolutions: [{ to: 2, level: 12 }, { to: 4, level: 10 }] }],
    [2, { evolutions: [{ to: 3, level: 32 }] }],
    [3, { evolutions: [{ to: 1, level: 3 }] }], [4, { available: false }]
  ]);
  assert.equal(evolve(1, 11, species), 1);
  assert.equal(evolve(1, 12, species), 2);
  assert.equal(evolve(1, 45, species), 3);
});

test('seeded area draws avoid repeats while alternatives remain and honor the strength filter', () => {
  const draw = drawFor('Pyrite'), repeat = drawFor('Pyrite');
  assert.deepEqual(Array.from({ length: 8 }, () => draw(17)), Array.from({ length: 8 }, () => repeat(17)));
  const pool = [300, 320, 350, 580].map((strength, id) => ({ id, strength }));
  assert.equal(pickSpecies(pool, pool[0], new Set([1]), true, draw).id, 2);
  assert.equal(pickSpecies([], pool[0], new Set(), true, draw), null);
});

test('held item shortcuts match a signature crystal by form and move, and omit unrelated items', () => {
  const species = new Map([[21, { national: 5 }], [22, { national: 5, pack: 'local/clone' }]]);
  const moves = new Map([[1, { type: 'Fire' }], [2, { type: 'Poison', shadow: true }]]);
  const later = { megas: [{ item: 5, national: 5 }, { item: 6, national: 10 }], crystals: [
    { item: 1, type: 'Fire' }, { item: 2, type: 'Poison' }, { item: 3, national: [5], forms: [21], move: 1 },
    { item: 4, national: [5], forms: [17], move: 1 }
  ] };
  const items = heldOptions(member(21), species, moves, later);
  assert.deepEqual(items.megas.map(row => row.item), [5]);
  assert.deepEqual(items.crystals.map(row => row.item), [3, 1]);
  assert.deepEqual(heldOptions(member(22), species, moves, later), { megas: [], crystals: [later.crystals[0]] });
});

test('counts include both teams of a pair without double counting a single battle or a repeat Shadow encounter', () => {
  const trainers = new Map([['t1', { team: [{ ...member(5), shadow: 10 }, member(5)] }], ['t2', { team: [member(6)] }]]);
  const cards = [{ card: { stages: [{ keys: ['t1', 't2'] }, { keys: ['t1'] }] } }];
  const result = appearances(cards, (tr, i) => tr.team[i], trainers);
  assert.equal(result.battles, 2);
  assert.equal(result.shadows, 1);
  assert.equal(result.bySpecies.get(5).battles, 2);
  assert.equal(result.bySpecies.get(6).battles, 1);
  assert.equal(result.bySpecies.get(6).places.size, 1);
});

test('converting a run copies only present decks, keeps the disc’s Shadow slots and respects the extra pool', () => {
  const data = { game: 'xd', trainers: [
    { key: '1:7', deck: 1, group: 'Story', team: [{ ...member(1), shadow: 1 }, null, null] },
    { key: '2:8', deck: 2, team: [member(5)] }
  ] };
  const teams = { trainers: { '1:7': [member(2), { ...member(3), shadow: 84, shadowMoves: [222] }, { ...member(4), shadow: 85 }] },
    shadows: { 1: { ...member(2), shadow: 1 } } };
  const result = copyRun(data, teams, (a, b) => a?.species === b?.species, 1);
  assert.deepEqual(result.trainers['1:7'][0], { shadow: 1 });
  assert.deepEqual(result.shadows[1], teams.shadows[1]);
  assert.equal(result.trainers['1:7'][1].addShadow, true);
  assert.deepEqual(result.trainers['1:7'][1].shadowMoves, [222]);
  assert.equal(result.trainers['1:7'][2].addShadow, undefined);
  assert.equal(result.skipped, 1);
  assert.equal(result.trainers['2:8'], undefined);
  result.trainers['1:7'][1].moves[0] = 10;
  assert.equal(teams.trainers['1:7'][1].moves[0], 1);
});

test('variable teams protect the last Shadow slot on either side of a snag', () => {
  const shadow = { ...member(25), shadow: 2, heart: 4000 };
  const team = [shadow, null, null, null, null, null];
  const pair = [null, null, null, { ...member(1), addShadow: true }, null, null];
  assert.equal(randomSize(team, pair, () => 0), 4);
  assert.equal(randomSize(team, null, n => n - 1), 6);
  assert.equal(randomSize(team, null, () => 0), 1);
  const filled = sizedTeam(team, 4);
  assert.equal(filled[0], shadow);
  assert.equal(filled.filter(Boolean).length, 4);
  assert.equal(filled[2].shadow, undefined);
  assert.equal(filled[2].heart, undefined);
  assert.equal(team[2], null);
});

test('item rolls are seeded, prefer synergy and exclude unavailable and Bag-only items', () => {
  const pokemon = { ...member(25, 100), ability: 0 };
  const lookup = {
    species: new Map([[25, { national: 25, types: ['Electric'], evolutions: [{ to: 26 }], abilities: ['Guts'] }]]),
    moves: new Map([[1, { type: 'Electric' }]]),
    items: new Map(['Quick Claw', 'Light Ball', 'Leftovers', 'Eviolite', 'Flame Orb', 'Sash', 'Stone', 'Crystal', 'Choice Scarf']
      .map((name, i) => [i + 1, { name, id: i + 1, available: i !== 2, bagOnly: i === 8 }]))
  };
  const later = { megas: [{ item: 7, national: 25 }], crystals: [{ item: 8, type: 'Electric' }] };
  const roll = (shadow, mechanics = []) => {
    const pick = heldRoller(lookup, { ...later, mechanics }, drawFor('ORRE'));
    return Array.from({ length: 1000 }, () => pick(pokemon, shadow));
  };
  const first = roll(false), active = roll(true, ['megaEvolution', 'zMoves']);
  assert.deepEqual(first, roll(false));
  assert.ok(first.includes(1) && first.includes(4) && first.includes(5));
  assert.ok(!first.includes(3) && !first.includes(9) && !first.includes(7) && !first.includes(8));
  assert.ok(active.includes(7) && active.includes(8));
  assert.ok(active.filter(Boolean).length > first.filter(Boolean).length);
  assert.ok(first.filter(i => i === 2).length > first.filter(i => i === 1).length);
});

test('extra Shadow plans avoid existing families, forms, seeded duplicates and parties already holding a Shadow', () => {
  const species = new Map([[1, { national: 10, branches: [{ slot: 0, to: 2 }] }], [2, { national: 11 }], [3, { national: 11 }],
    [4, { national: 14 }], [5, { national: 15 }], [6, { national: 16 }], [7, { national: 17, available: false }]]);
  const family = families(species);
  assert.equal(family(1), family(3));
  const edited = families(species, { 1: { slots: { 0: { to: 4 } } } });
  assert.equal(edited(1), edited(4));
  assert.notEqual(edited(2), edited(1));
  const candidates = [1, 2, 3, 4, 4, 5, 6, 7].map((id, i) => ({ trainer: { index: i }, team: [member(id)] }));
  candidates[6].team.push({ ...member(8), shadow: 1 });
  const args = { species, candidates, reserved: [1], count: 6, avoid: 'family', seed: '1234' };
  assert.deepEqual(extraPlan(args).map(row => row.member.species), [4, 5]);
  assert.deepEqual(extraPlan({ ...args, avoid: 'species' }).map(row => row.member.species), [2, 3, 4, 5]);
  assert.deepEqual(extraPlan({ ...args, avoid: 'none' }).map(row => row.member.species), [1, 2, 3, 4, 4, 5]);
  assert.deepEqual(extraPlan({ ...args, count: 0 }), []);
  assert.equal(candidates[3].team[0].addShadow, undefined);
});
