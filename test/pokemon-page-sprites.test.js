'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'pokemon-page.js'), 'utf8');

// The Pokémon page's script with a page that only keeps what's set on its elements, and a Pokédex of two Pokémon:
// Umbreon with a shiny sprite, and a pack Pokémon without one.
async function page() {
  const element = () => {
    const node = { children: [], dataset: {}, style: { setProperty() {} }, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      addEventListener() {}, setAttribute() {}, removeAttribute() {}, append(...items) { node.children.push(...items); }, replaceChildren(...items) { node.children = items; },
      querySelector: () => element(), querySelectorAll: () => [], showModal() {}, close() {} };
    return node;
  };
  const elements = new Map();
  const document = { getElementById: id => elements.get(id) || elements.set(id, element()).get(id), createElement: tag => Object.assign(element(), { tag }),
    addEventListener() {}, querySelector: () => element(), querySelectorAll: () => [] };
  const window = { colo: new Proxy({
    pokemonSpecies: async () => [{ id: 197, name: 'Umbreon', sprite: 'data:umbreon', spriteShiny: 'data:umbreon-shiny' },
      { id: 500, name: 'Packmon', sprite: 'data:packmon', spriteShiny: null }],
  }, { get: (target, name) => target[name] || (() => () => {}) }), addEventListener() {} };
  const context = vm.createContext({ document, window, console, setTimeout, clearTimeout, setInterval, clearInterval, Promise, Map, Set });
  vm.runInContext(source, context);
  await context.species('colosseum');
  return context;
}

test('a shiny Pokémon shows its shiny sprite in the boxes, the party and its details; others, and eggs, the usual one', async () => {
  const { sprite } = await page();
  assert.equal(sprite({ species: 197, shiny: true }, 44).src, 'data:umbreon-shiny');
  assert.equal(sprite({ species: 197, shiny: false }, 44).src, 'data:umbreon');
  assert.equal(sprite({ species: 197, shiny: true, egg: true }, 44).src, 'data:umbreon');
  assert.equal(sprite({ species: 500, shiny: true }, 44).src, 'data:packmon');   // no shiny sprite of its own
  assert.equal(sprite({ species: 999 }, 44).className, 'pokedex-no-sprite');
});
