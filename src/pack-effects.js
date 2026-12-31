'use strict';

// A move must keep its number if a pack is temporarily disabled: saves
// contain the number. An ability is stored as a slot in a species' row, so
// its number can be assigned afresh for this launch. 235..254 follow Gen 7
// and fit in a byte. 255 means "random" in some of the game's tables.
const { catalog, normalizeAttack, moveInfo } = require('./story-balance');
const FIRST_MOVE = 1000, LAST_MOVE = 1255, FIRST_ABILITY = 235, LAST_ABILITY = 254;
const effects = ['Boost attacks of a type', 'Resist attacks of a type', 'Boost physical moves',
  'Boost special moves', 'Resist physical moves', 'Resist special moves'];
const key = s => s.toLowerCase().replace(/[\s_]+/g, ' ').replace(/é/g, 'e').trim();
const between = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

function moveRegistry(input) {
  const seen = new Set(), entries = [];
  for (const [name, id] of Object.entries(input || {})) {
    if (!between(id, FIRST_MOVE, LAST_MOVE) || seen.has(id) || !name.includes('/')) continue;
    seen.add(id);
    entries.push([name, id]);
  }
  return Object.fromEntries(entries);
}

function templates(tables) {
  return [...tables.moveNames].filter(([id]) => between(id, 1, 354) && tables.moveRows?.[id])
    .map(([id, name]) => ({ id, name, ...moveInfo(tables.moveRows[id]) })).sort((a, b) => a.name.localeCompare(b.name));
}

function attack(def, tables) {
  if (!between(def.base, 1, 354) || !tables.moveRows?.[def.base]) throw new Error('choose a base move from the game');
  const row = Buffer.from(tables.moveRows[def.base]), changes = normalizeAttack(def);
  for (const key of Object.keys(catalog.ranges)) {
    if (def[key] !== undefined && changes[key] === undefined) throw new Error(`check ${key} for ${def.name}`);
  }
  if (changes.typeId === 18 && !tables.types?.[18]) throw new Error(`turn on Fairy type for ${def.name}`);
  ['priority', 'pp', 'typeId', 'target', 'accuracy', 'chance', 'contact', 'protect'].forEach((key, i) => {
    if (changes[key] !== undefined) row[i] = changes[key];
  });
  if (changes.power !== undefined) row.writeUInt16BE(changes.power, 0x16);
  if (changes.effectOf) row.writeUInt16BE(tables.moveRows[changes.effectOf].readUInt16BE(0x1a), 0x1a);
  return { row, ai: changes.effectOf || def.base, category: changes.category };
}

function passive(def) {
  const { effect, amount, typeId } = def;
  if (!between(effect, 0, effects.length - 1)) throw new Error(`choose a battle effect for ${def.name}`);
  if (effect < 2 && (!between(typeId, 0, 18) || typeId === 9)) throw new Error(`choose a type for ${def.name}`);
  if (!between(amount, 1, effect === 1 || effect >= 4 ? 90 : 200)) throw new Error(`check the percentage for ${def.name}`);
  return { effect, amount, typeId: effect < 2 ? typeId : 0 };
}

function load(pack, about, tables, result) {
  const moves = [], abilities = [], taken = new Set(Object.values(result.registry)), reserved = {};
  const read = (list, kind, limit, into, parse) => {
    if (list === undefined) return;
    if (!Array.isArray(list) || list.length > limit) throw new Error(`use up to ${limit} custom ${kind} entries`);
    const names = new Set(), keys = new Set();
    for (const def of list) {
      const name = typeof def?.name === 'string' ? def.name.trim() : '';
      const description = def?.description ?? '';
      if (!/^[A-Za-z0-9][A-Za-z0-9 .!'-]{0,14}$/.test(name)) throw new Error(`give each custom ${kind} a name of 1–15 letters, digits or spaces`);
      if (typeof description !== 'string' || /[^\x20-\x7e]/.test(description) || description.length > (kind === 'ability' ? 32 : 120))
        throw new Error(`use one short line of plain text for ${name}`);
      if (def.key !== undefined && (typeof def.key !== 'string' || !/^[\w-]{1,48}$/.test(def.key))) throw new Error(`check the key for ${name}`);
      const ref = pack + '/' + (def.key || key(name));
      if (names.has(key(name)) || keys.has(ref) || tables[kind === 'move' ? 'moves' : 'abilities'].has(key(name)) || tables.later?.[kind]?.(name))
        throw new Error(`each ${kind} needs its own name and key. Check “${name}”`);
      names.add(key(name));
      keys.add(ref);
      into.push({ name, description: description || name, pack, ref, ...parse(def, tables) });
    }
  };
  read(about.customMoves, 'move', LAST_MOVE - FIRST_MOVE + 1, moves, attack);
  read(about.customAbilities, 'ability', LAST_ABILITY - FIRST_ABILITY + 1, abilities, passive);
  for (const move of moves) {
    let id = result.registry[move.ref];
    if (!id) {
      id = FIRST_MOVE;
      while (taken.has(id)) id++;
      if (id > LAST_MOVE) throw new Error('all 256 custom move numbers for these saves are in use');
      reserved[move.ref] = id;
      taken.add(id);
    }
    move.id = id;
  }
  for (const [i, ability] of abilities.entries()) {
    ability.id = FIRST_ABILITY + result.abilities.length + i;
    if (ability.id > LAST_ABILITY) throw new Error('enable at most 20 custom abilities at a time');
  }
  Object.assign(result.registry, reserved);
  result.moves.push(...moves);
  result.abilities.push(...abilities);
  return !!(moves.length || abilities.length);
}

// Bare names are local to the defining pack. Other packs can refer to a
// definition as "folder/Name". Never override a disc or generation entry.
function extend(tables, effects, pack) {
  if (!effects.moves.length && !effects.abilities.length) return tables;
  const out = { ...tables };
  for (const [field, labels] of [['moves', 'moveNames'], ['abilities', 'abilityNames']]) {
    const ids = out[field] = new Map(tables[field]), names = out[labels] = new Map(tables[labels]);
    for (const row of effects[field]) {
      ids.set(key(row.pack + '/' + row.name), row.id);
      if (row.pack === pack) ids.set(key(row.name), row.id);
      names.set(row.id, row.name);
    }
  }
  return out;
}

function merge(built, custom) {
  if (!custom || (!custom.moves.length && !custom.abilities.length)) return built;
  const out = { ...built, moves: built.moves.concat(custom.moves),
    abilities: built.abilities.concat(custom.abilities.map(a => [a.name, a.id])) };
  if (built.rules && custom.moves.length) {
    const categories = Buffer.alloc(Math.max(built.rules.categories.length, ...custom.moves.map(m => m.id + 1)));
    built.rules.categories.copy(categories);
    for (const m of custom.moves) categories[m.id] = m.category || categories[m.ai] || 0;
    out.rules = { ...built.rules, categories };
  }
  return out;
}

// Fixed-size, bounded records. The native code supplies the message keys,
// encodes the text and implements all six effects. Packs cannot run code.
function encode(abilities) {
  const bytes = Buffer.alloc(abilities.length * 56);
  abilities.forEach(({ id, effect, typeId, amount, name, description }, i) => {
    const at = i * 56;
    bytes.set([id, effect, typeId, amount], at);
    bytes.write(name, at + 4, 15, 'ascii');
    bytes.write(description, at + 20, 32, 'ascii');
  });
  return bytes;
}

// The IDs between the extra balls (900..903) and the added TMs (1200+)
// are free in both games, including XD's +46 shift. Held items persist in
// saves, so each custom stone stays with its form even when the pack is off.
const FIRST_STONE = 912, LAST_STONE = 959;
function stones(input) {
  const seen = new Set(), entries = [];
  for (const [name, id] of Object.entries(input || {})) {
    if (!between(id, FIRST_STONE, LAST_STONE) || seen.has(id) || !name.includes('/')) continue;
    seen.add(id);
    entries.push([name, id]);
  }
  return Object.fromEntries(entries);
}
function mega(spec, source, form, registry) {
  const { stone, price = 10000 } = spec;
  if (typeof stone !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 .'-]{0,14}$/.test(stone.trim()))
    throw new Error('give the Mega Stone a name of 1–15 letters, digits or spaces');
  if (!between(price, 0, 65535)) throw new Error('give the Mega Stone a price from 0 to 65535');
  const made = registry.stones ||= {};
  let item = made[form.key];
  if (!item) {
    item = FIRST_STONE;
    const taken = new Set(Object.values(made));
    while (taken.has(item)) item++;
    if (item > LAST_STONE) throw new Error('all 48 custom Mega Stone numbers for these saves are in use');
    made[form.key] = item;
  }
  return { from: source.id, national: source.national, item, stone: stone.trim(), price };
}

function megaRecord({ row, name, id, mega }) {
  const bytes = Buffer.alloc(64);
  const weight = Math.max(1, Math.round(row.readUInt16BE(0x0c) / 2.20462)); // tenths of pounds to hectograms
  [mega.from, id, mega.item, mega.price, mega.national, weight].forEach((value, i) => bytes.writeUInt16BE(value, i * 2));
  for (let i = 0; i < 6; i++) bytes[12 + i] = row.readUInt16BE(0x84 + i * 2);
  row.copy(bytes, 18, 0x30, 0x33);
  bytes.write(mega.stone, 24, 15, 'ascii');
  bytes.write('Mega ' + name.replaceAll('é', 'e').replaceAll('♀', 'F').replaceAll('♂', 'M'), 40, 23, 'ascii');
  return bytes;
}

module.exports = { FIRST_MOVE, LAST_MOVE, FIRST_STONE, LAST_STONE, stones, mega, megaRecord, moveRegistry, templates, load, merge, extend, encode, effects };
