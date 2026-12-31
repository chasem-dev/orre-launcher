'use strict';

// A profile is the effective species row before Story edits. Versions store only
// changed fields. References use the running game's IDs, including XD's shifts.
const trade = require('./trade-convert');
const vector = (n, at) => Array.from({ length: n }, (_, i) => at(i));
const pair = (b, at) => [b[at], b[at + 1]];
const word = (b, at) => b.readUInt16BE(at);
const readMoves = (b, at) => vector(20, i => [b[at + i * 4], word(b, at + i * 4 + 2)]).filter(([level, move]) => level && move);
function profile(row, at = 0, xd = false) {
  const start = at + (xd ? 0x8e : 0x84);
  return { stats: vector(6, i => word(row, start + 2 * i)), types: pair(row, at + 0x30),
    abilities: pair(row, at + 0x32), hidden: 0, machines: Array(134).fill(0), compat: vector(50, i => Number(Boolean(row[at + 0x34 + i]))),
    learnset: readMoves(row, start + 54) };
}

// Apply the active generation and pack settings, without mutating cached disc data.
function profiles(data, now, later, eggMoves = new Map()) {
  const xd = data.game === 'xd', sid = id => xd && id >= 413 ? id + 2 : id;
  const move = id => trade.moveFromColosseum(data.game, id);
  // Use the same family lists as the pack's EGGS chunk. Story edits store the
  // final list for one species in game IDs, including XD's shifted moves.
  const eggs = national => (eggMoves.get(national) || []).map(move);
  const out = Object.fromEntries(data.species.map(s => [s.id, { ...s.profile, eggs: eggs(s.national) }]));
  const learnset = (moves, more) => [...moves, ...(more?.moves || [])].map(([level, id]) => [level, move(id)]);
  for (const each of later) {
    const p = profile(each.row);
    p.eggs = eggs(word(each.row, 0x12));
    p.learnset = learnset(p.learnset, each.more);
    out[sid(each.id)] = p;
  }
  for (const each of now.ownRows) {
    const p = out[sid(each.id)];
    if (!p) continue;
    p.learnset = learnset(readMoves(each.moves, 0), each.more);
  }
  for (const [list, fields] of [[now.built.rules?.species, ['abilities']], [now.built.types?.species, ['types']],
    [now.built.speciesChanges, ['stats', 'hidden']]]) {
    for (const row of list || []) for (const field of fields)
      if (out[sid(row.id)] && row[field]) out[sid(row.id)][field] = row[field];
  }
  return out;
}

const range = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const list = (a, n, test) => Array.isArray(a) && a.length === n && a.every(test);
const type = id => range(id, 0, 18) && id !== 9;
const unique = rows => new Set(rows.map(row => JSON.stringify(row))).size === rows.length;

function valid(field, value, data, ids, playing) {
  const later = data?.later, pool = playing ? ids?.available : ids?.known;
  const move = n => range(n, 1, 65535) && (!data || (!playing && later?.partial) || pool.moves.has(n)) && !ids?.shadowMoves.has(n);
  const ability = n => range(n, 1, 255) && (!data || data.abilityNames?.[n] ||
    (playing ? later?.activeAbilities?.includes(n) : later?.abilityNames?.[n] || later?.partial));
  const typing = n => type(n) && (n !== 18 || !playing || later?.fairy);
  switch (field) {
    case 'stats': return list(value, 6, n => range(n, 1, 255));
    case 'types': return list(value, 2, typing);
    case 'abilities': return list(value, 2, (n, i) => (i === 1 && n === 0) || ability(n));
    case 'hidden': return (!playing || later?.hidden?.on !== false) && (value === 0 || ability(value));
    case 'machines': return list(value, 134, n => range(n, 0, 2));
    case 'regular': return list(value, 50, n => range(n, 0, 2));
    case 'eggs': return Array.isArray(value) && value.length <= 32 && value.every(move) && unique(value);
    case 'learnset': return Array.isArray(value) && value.length > 0 && value.length <= 60 &&
      value.every(e => Array.isArray(e) && e.length === 2 && range(e[0], 1, 100) && move(e[1])) && unique(value);
    default: return false;
  }
}

const sizes = { stats: 12, types: 2, abilities: 2, hidden: 1, regular: 50, machines: 134, learnset: 240, eggs: 64 };
function normalize(input, data, ids) {
  const out = {};
  for (const [key, edit] of Object.entries(input || {})) {
    if (!edit || typeof edit !== 'object') continue;
    // Older versions keyed pack edits by the then-current row. Store the stable
    // identity instead, even while a pack is missing or its old row is reused.
    const pack = edit.pack;
    if (pack !== undefined && (typeof pack !== 'string' || !pack || pack.length > 256)) continue;
    const numeric = range(Number(key), 1, 4095) && key === String(Number(key));
    if (!numeric && !(pack && key === 'pack:' + pack)) continue;
    if (!pack && data && !ids.known.species.has(Number(key)) && !data.later?.partial) continue;
    const fields = {};
    for (const f of Object.keys(sizes)) if (Object.hasOwn(edit, f) && valid(f, edit[f], data, ids, false))
      fields[f] = f === 'learnset' ? [...edit[f]].sort((a, b) => a[0] - b[0]) : edit[f];
    // Legacy versions stored an explicit yes/no for every TM01–50. There is
    // no record of which boxes were touched. Preserve that exact list.
    if (!fields.regular && list(edit.compat, 50, n => n === 0 || n === 1))
      fields.regular = edit.compat.map(flag => flag ? 1 : 2);
    if (Object.keys(fields).length) {
      if (pack) fields.pack = pack;
      out[pack ? 'pack:' + pack : key] = fields;
    }
  }
  return out;
}

function bytes(field, values) {
  const b = Buffer.alloc(sizes[field]);
  if (field === 'stats' || field === 'eggs') values.forEach((n, i) => b.writeUInt16BE(n, 2*i));
  else if (field === 'learnset') values.forEach(([level, move], i) => { b[4*i] = level; b.writeUInt16BE(move, 4*i+2); });
  else if (field === 'hidden') b[0] = values;
  else b.set(values);
  return b.toString('hex');
}
function forEachField(data, ids, edits, apply, skipped) {
  for (const [key, edit] of Object.entries(edits || {})) {
    const id = edit.pack ? ids.packs.get(edit.pack) : Number(key);
    const ready = data.later?.speciesEdits !== false && range(id, 1, 4095) &&
      ids.available.species.has(id) && ids.packOf.get(id) === edit.pack;
    for (const f of Object.keys(sizes)) if (Object.hasOwn(edit, f)) {
      if (ready && valid(f, edit[f], data, ids, true)) apply(id, f, edit[f], edit.pack);
      else skipped.species = (skipped.species || 0) + 1;
    }
  }
}

function compile(data, ids, edits, lines, skipped) {
  forEachField(data, ids, edits, (id, field, value) => {
    lines.push(`species ${id} ${field} ${bytes(field, value)}`);
  }, skipped);
}

// Only the Pokédex page receives these changes.
function pokedexFields(data, ids, edits) {
  const fields = new Map();
  const names = { ...data.later.abilityNames, ...data.abilityNames };
  const types = require('./pokedex').TYPE_NAMES;
  forEachField(data, ids, edits, (id, field, value, pack) => {
    const key = pack ? 'pack:' + pack : id;
    const row = fields.get(key) || {};
    if (field === 'stats') row.stats = value;
    else if (field === 'types') row.types = [...new Set(value.map(n => types[n]))];
    else if (field === 'abilities') row.abilities = [...new Set(value.filter(Boolean).map(n => names[n]))];
    else if (field === 'hidden' && data.later.hidden?.on) row.hiddenAbility = names[value] || null;
    else return;
    fields.set(key, row);
  }, {});
  return fields;
}

module.exports = { profile, profiles, normalize, compile, pokedexFields };
