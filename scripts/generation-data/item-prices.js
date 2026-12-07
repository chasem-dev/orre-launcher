'use strict';

// Makes src/generations/item-prices.json: what the game's shops charge for the later games' items (FIRST_NEW_ITEM on),
// as the game's item rows have them: Diamond and Pearl's (host/gen4_items.h), generation 6's held items, Mega Stones and
// Z-Crystals (gen6_items.h, gen6_megas.h, gen6_zmoves.h) and generation 7's (gen7_items.h). A shop sells an item at its
// row's price (host/gen4.c colo_gen4_item_row), so the Story editor shows it, and sells none whose price is 0 (the
// Z-Crystals). By Colosseum's numbers: { "593": 200, … }.
//
// usage: node item-prices.js GAME_DIR
//   GAME_DIR: a checkout of the game (https://git.softwareauralabs.com/chase/pokemon-colosseum)
const fs = require('node:fs');
const path = require('node:path');

const FIRST_NEW_ITEM = 0x224;
const HEADERS = ['gen4_items.h', 'gen6_items.h', 'gen6_megas.h', 'gen6_zmoves.h', 'gen7_items.h'];

function main() {
  const game = process.argv[2];
  if (!game) throw new Error('usage: node item-prices.js GAME_DIR');
  const prices = {};
  for (const header of HEADERS) {
    const text = fs.readFileSync(path.join(game, 'host', header), 'utf8');
    // an item row (G4Item): { item, row, hold effect, parameter, Fling power, Fling effect, Natural Gift's power and type, Pluck, price }
    for (const [, id, price] of text.matchAll(/\{ (0x[0-9A-Fa-f]+), [^,{}"]+, \w+, \d+, \d+, \d+, \d+, \d+, \d+, (\d+) \}/g)) {
      if (Number(id) >= FIRST_NEW_ITEM) prices[Number(id)] = Number(price);
    }
  }
  const count = Object.keys(prices).length;
  if (count < 200 || prices[0x251] !== 200 || prices[0x2a5] !== 1000) throw new Error(`The game's item rows weren't all found (${count}; Life Orb ${prices[0x251]}, Venusaurite ${prices[0x2a5]}).`);
  const out = path.join(__dirname, '..', '..', 'src', 'generations', 'item-prices.json');
  fs.writeFileSync(out, `${JSON.stringify(prices)}\n`);
  console.log(`${out}: ${count} items, ${Object.values(prices).filter(price => !price).length} with no price`);
}

main();
