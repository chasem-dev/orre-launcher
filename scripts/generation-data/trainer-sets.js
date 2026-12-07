'use strict';

// Makes src/generations/trainer-sets.json: the moves Pokémon Showdown's players give each species most, most used first,
// for the Story editor's "Use competitive moves" (src/story-editor-page.js competitiveMoves). They are the game's own
// Difficulty → Competitive movesets tables, as its host/trainer_sets.h has them (made by its tools/sets/
// make_trainer_sets.js from Smogon's usage statistics): XD's from singles use, Colosseum's with doubles use first; a
// table for each era of battle rules (3: the games' own, 4, 6 and 7 with the physical/special split).
//
// The file: { colosseum: { "3": { KEY: [move, level, move, level, …] }, … }, xd: { … } }. KEY is a species' National
// Pokédex number, or 1000 + the row of a form with stats of its own (Colosseum's numbers, src/form-rows.js); a move is
// its National number (Showdown's), with the level it is learned at (0: any, a TM, HM, tutor or egg move).
//
// usage: node trainer-sets.js GAME_DIR
//   GAME_DIR: a checkout of the game (https://git.softwareauralabs.com/chase/pokemon-colosseum)
const fs = require('node:fs');
const path = require('node:path');

function readTables(text) {
  const tables = {};
  for (const [, era, species] of text.matchAll(/static const TrainerSetSpecies ts_species_(\d+)\[\] = \{([\s\S]*?)\n\};/g)) {
    const moves = new RegExp(`static const TrainerSetMove ts_moves_${era}\\[\\] = \\{([\\s\\S]*?)\\n\\};`).exec(text.slice(text.indexOf(species)))?.[1];
    if (!moves) throw new Error(`ts_species_${era} has no ts_moves_${era} after it.`);
    const flat = [...moves.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\{ (\d+), (\d+), (\d+) \}/g)].map(([, move, level]) => [Number(move), Number(level)]);
    const table = {};
    for (const [, key, first, count] of species.matchAll(/\{ (\d+), (\d+), (\d+) \}/g)) {
      const list = flat.slice(Number(first), Number(first) + Number(count));
      if (list.length !== Number(count)) throw new Error(`ts_species_${era}: species ${key}'s moves run past the table.`);
      table[key] = list.flat();
    }
    tables[era] = table;
  }
  return tables;
}

function main() {
  const game = process.argv[2];
  if (!game) throw new Error('usage: node trainer-sets.js GAME_DIR');
  const text = fs.readFileSync(path.join(game, 'host', 'trainer_sets.h'), 'utf8');
  const xd = /#if COLO_XD[^\n]*\n([\s\S]*?)\n#else[^\n]*\n([\s\S]*?)\n#endif/.exec(text);
  if (!xd) throw new Error('host/trainer_sets.h has no XD and Colosseum parts.');
  const sets = { xd: readTables(xd[1]), colosseum: readTables(xd[2]) };
  for (const [name, tables] of Object.entries(sets)) {
    for (const era of ['3', '4', '6', '7']) if (!Object.keys(tables[era] || {}).length) throw new Error(`${name} has no era ${era} table.`);
    if (tables['3']['6'].length < 8) throw new Error(`${name}'s Charizard has too few moves.`);
  }
  const out = path.join(__dirname, '..', '..', 'src', 'generations', 'trainer-sets.json');
  fs.writeFileSync(out, `${JSON.stringify(sets)}\n`);
  console.log(`${out}: ${Object.entries(sets).map(([name, tables]) => `${name} ${Object.entries(tables).map(([era, table]) => `${era}:${Object.keys(table).length}`).join(' ')}`).join('; ')}`);
}

main();
