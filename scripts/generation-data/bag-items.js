'use strict';

// Makes src/generations/bag-items.json from the game port's host/gen6_items.h: the items it adds to be used from the bag
// rather than held, under its Gen 6 items mechanic: the Ability Capsule, the Ability Patch (which also needs hidden
// abilities) and Sword and Shield's 21 nature mints, by the numbers the game gives them (Colosseum's, after generation
// 7's held items: host/gen7_items.h), with their names, descriptions, natures and prices. The story editor sells them in
// shops (main.js storyLaterLists); no Pokémon holds one, so they stay out of the held items' lists.
//   node scripts/generation-data/bag-items.js GAME_DIR
const fs = require('fs');
const path = require('path');
const { title } = require('./gen7-items');

// (as the other generators tidy the game's descriptions, and "POKéMON" as the later games write it)
const tidy = doc => doc.replace(/\{00\}/g, ' ').replace(/’/g, '\'').replace(/POKéMON/g, 'Pokémon').replace(/\s+/g, ' ').trim();

function read(game) {
  const gen7 = fs.readFileSync(path.join(game, 'host', 'gen7_items.h'), 'utf8');
  const header = fs.readFileSync(path.join(game, 'host', 'gen6_items.h'), 'utf8');
  const first = Number(/G7_FIRST_ITEM = (0x[0-9A-F]+)/.exec(gen7)?.[1]), held = Number(/G7_HELD_ITEMS = (\d+)/.exec(gen7)?.[1]);
  if (!first || !held) throw new Error('host/gen7_items.h doesn\'t say where its items end.');
  // the Ability Capsule and Patch: their rows (price, coupons) and texts
  const rows = /\{ G6_ABILITY_(?:CAPSULE|PATCH), G6_CAPSULE_ROW(?: \+ (\d))?,(?: -?\d+,){7} (\d+), (\d+) \},\s*\/\* (.*?) \*\//g;
  const texts = kind => new Map([...header.matchAll(new RegExp(`\\{ 0x${kind} \\+ G6_CAPSULE_ROW(?: \\+ (\\d))?, "([^"]+)" \\}`, 'g'))]
    .map(([, at, text]) => [Number(at || 0), text]));
  const names = texts(400), docs = texts(500);
  const items = [...header.matchAll(rows)].map(([, at, price, coupons, name]) => {
    const n = Number(at || 0), doc = docs.get(n);
    if (!names.has(n) || !doc) throw new Error(`${name} has no name or description in host/gen6_items.h.`);
    return { id: first + held + n, name: title(names.get(n)), doc: tidy(doc), price: Number(price), coupons: Number(coupons),
      ...(name === 'Ability Patch' ? { needs: 'hiddenAbilities' } : {}) };
  });
  if (items.length !== 2) throw new Error('host/gen6_items.h has no Ability Capsule and Patch.');
  // the mints: G6_MINT_LIST's entries, each one's row (its price) and texts made from its name
  const mintRow = /#define G6_MINT_ROW_OF\(i, name, nature\) \{ G6_FIRST_MINT \+ i, G6_MINT_ROW \+ i,(?: -?\d+,){7} (\d+), (\d+) \}/.exec(header);
  const mintDoc = /G6_ITEM_DOC\(G6_MINT_ROW \+ i\), "([^"]*)" name "([^"]*)" \}/.exec(header);
  const list = /#define G6_MINT_LIST\(X\)((?:\s*\\\s*X\(\s*\d+, "[A-Z]+",\s*\d+\))+)/.exec(header);
  if (!mintRow || !mintDoc || !list) throw new Error('host/gen6_items.h has no mints.');
  for (const [, at, name, nature] of list[1].matchAll(/X\(\s*(\d+), "([A-Z]+)",\s*(\d+)\)/g)) {
    items.push({ id: first + held + 2 + Number(at), name: `${title(name)} Mint`, doc: tidy(`${mintDoc[1]}${title(name)}${mintDoc[2]}`),
      price: Number(mintRow[1]), coupons: Number(mintRow[2]), nature: Number(nature) });
  }
  return items;
}

function main() {
  const game = process.argv[2];
  if (!game) throw new Error('usage: node bag-items.js GAME_DIR');
  const items = read(game);
  const file = path.join(__dirname, '..', '..', 'src', 'generations', 'bag-items.json');
  fs.writeFileSync(file, `${JSON.stringify({ source: 'the game port\'s host/gen6_items.h (its Ability Capsule, Ability Patch and nature mints)',
    items }, null, 2)}\n`);
  console.log(`${items.length} items`);
}

if (require.main === module) main();
module.exports = { read };
