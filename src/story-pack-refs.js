'use strict';

const { FIRST_MOVE, LAST_MOVE, FIRST_STONE, LAST_STONE } = require('./pack-effects');

// Save directories assign their own IDs. A version shares only the pack keys
// actually used in it. Reserve editor-only numbers for missing definitions so
// a different pack with the same number can never take their place in play.
function visit(version, move, item) {
  const member = row => {
    if (row?.item) row.item = item(row.item);
    for (const key of ['moves', 'shadowMoves']) {
      if (Array.isArray(row?.[key])) row[key] = row[key].map(move);
    }
  };
  for (const team of Object.values(version.trainers || {})) {
    if (Array.isArray(team)) for (const row of team) { member(row); member(row?.replacement); }
  }
  if (Array.isArray(version.presets)) for (const row of version.presets) if (Array.isArray(row?.team)) row.team.forEach(member);
  for (const group of ['shadows', 'gifts']) for (const row of Object.values(version[group] || {})) member(row);
  if (version.tms && typeof version.tms === 'object') for (const [key, id] of Object.entries(version.tms)) version.tms[key] = move(id);
  const mapKeys = (object, remap) => Object.fromEntries(Object.entries(object).map(([key, value]) => [remap(Number(key)), value]));
  if (version.attacks) version.attacks = mapKeys(version.attacks, move);
  if (version.prices) version.prices = mapKeys(version.prices, item);
  for (const [key, list] of Object.entries(version.shops || {})) if (Array.isArray(list)) version.shops[key] = list.map(item);
  for (const chest of Object.values(version.chests || {})) if (chest?.item) chest.item = item(chest.item);
  for (const edit of Object.values(version.growth || {})) for (const slot of Object.values(edit?.slots || {})) {
    if (slot?.kind === 16) slot.value = move(slot.value);
    if (slot?.kind === 6 || slot?.kind === 20) slot.value = item(slot.value);
  }
}

function resolve(input, data) {
  if (!(input?.packMoves || input?.packItems) || !data?.later || data.later.partial) return { input, data };
  const later = { ...data.later };
  function map(rows, entries, low, high, shift) {
    const refs = new Map(), missing = [];
    const byKey = new Map(later[rows].filter(row => row.pack).map(row => [row.pack, row.id]));
    const offset = data.game === 'xd' ? shift : 0;
    for (const [key, ref] of Object.entries(entries || {})) {
      const id = Number(key);
      if (!Number.isInteger(id) || typeof ref !== 'string' || !ref.includes('/') || ref.length > 200) continue;
      if (!(id >= low + offset && id <= high + offset) && !(id >= 0xd00 && id < 0xe00)) continue;
      if (!byKey.has(ref)) {
        if (missing.length >= 256) continue;
        const placeholder = 0xd00 + missing.length;
        byKey.set(ref, placeholder);
        missing.push({ id: placeholder, pack: ref, available: false, group: 'mega' });
      }
      refs.set(id, byKey.get(ref));
    }
    if (missing.length) later[rows] = later[rows].concat(missing);
    return id => refs.get(Number(id)) || id;
  }
  const copy = structuredClone(input);
  visit(copy, map('moves', input.packMoves, FIRST_MOVE, LAST_MOVE, 17), map('items', input.packItems, FIRST_STONE, LAST_STONE, 46));
  return { input: copy, data: { ...data, later } };
}

function remember(version, input, data) {
  if (!data?.later || data.later.partial) {
    for (const field of ['packMoves', 'packItems']) if (input?.[field]) version[field] = input[field];
    return;
  }
  const rememberId = (rows, field) => {
    const refs = new Map(rows.filter(row => row.pack).map(row => [row.id, row.pack]));
    return id => {
      if (refs.has(id)) (version[field] ||= {})[id] = refs.get(id);
      return id;
    };
  };
  if (data.later.moves.some(row => row.pack) || data.later.items.some(row => row.pack))
    visit(version, rememberId(data.later.moves, 'packMoves'), rememberId(data.later.items, 'packItems'));
}
module.exports = { resolve, remember };
