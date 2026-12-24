'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { rulesSpecies } = require('../src/battle-data');

// A stand-in for battle-data's reading of a disc: Pelipper (310) and Breloom (307) as each generation's rules have them
const ability = (slot, name) => ({ slot, id: slot + 1, name });
const battle = {
  species: { 310: { abilities: [ability(0, 'Keen Eye')] }, 307: { abilities: [ability(0, 'Effect Spore')] } },
  generations: {
    4: { species: { 310: { abilities: [ability(0, 'Keen Eye')] }, 307: { abilities: [ability(0, 'Effect Spore'), ability(1, 'Poison Heal')] } } },
    6: { species: { 310: { abilities: [ability(0, 'Keen Eye'), ability(2, 'Rain Dish')] },
      307: { abilities: [ability(0, 'Effect Spore'), ability(1, 'Poison Heal'), ability(2, 'Technician')] } } },
    7: { species: { 310: { abilities: [ability(0, 'Keen Eye'), ability(1, 'Drizzle'), ability(2, 'Rain Dish')] },
      307: { abilities: [ability(0, 'Effect Spore'), ability(1, 'Poison Heal'), ability(2, 'Technician')] }, 800: { abilities: [ability(0, 'Prism Armor')] } } }
  }
};
const names = entry => entry.abilities.map(each => each.name);

test('a species as the battle rules play it: Gen 7 rules give Pelipper Drizzle, Gen 4 rules Breloom Poison Heal', () => {
  assert.deepEqual(names(rulesSpecies(battle, 7, {}, 310)), ['Keen Eye', 'Drizzle', 'Rain Dish']);
  assert.deepEqual(names(rulesSpecies(battle, 6, {}, 310)), ['Keen Eye', 'Rain Dish']);
  assert.deepEqual(names(rulesSpecies(battle, 4, {}, 307)), ['Effect Spore', 'Poison Heal']);
  assert.deepEqual(names(rulesSpecies(battle, 3, {}, 307)), ['Effect Spore'], 'Colosseum\'s own rules: the disc\'s');
});

test('the learnsets\' generation or Hidden abilities bring a later entry, as Edit Pokémon\'s screen has it', () => {
  assert.deepEqual(names(rulesSpecies(battle, 3, { hiddenAbilities: true }, 307)), ['Effect Spore', 'Poison Heal', 'Technician']);
  assert.deepEqual(names(rulesSpecies(battle, 4, { gen7Moves: true }, 310)), ['Keen Eye', 'Drizzle', 'Rain Dish']);
  assert.deepEqual(names(rulesSpecies(battle, 3, {}, 800)), ['Prism Armor'], 'a generation 7 Pokémon is always its own generation\'s');
  assert.equal(rulesSpecies(battle, 7, {}, 999), null);
});

test('US Colosseum\'s misnamed Solid Plant (move 338) displays as Frenzy Plant', () => {
  const pokedex = require('../src/pokedex');
  assert.equal(pokedex.moveDisplayName(338, 'SOLID PLANT'), 'Frenzy Plant');
  assert.equal(pokedex.moveDisplayName(338, 'FRENZY PLANT'), 'Frenzy Plant');
  assert.equal(pokedex.moveDisplayName(76, 'SOLARBEAM'), 'Solarbeam');
});
