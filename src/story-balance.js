'use strict';

// Only user-facing fields can be set. Never accept script pointers, raw
// effects, message ids or animation ids from a version. For an effect, the
// game reads the chosen template's own effect number from its move table.
const ranges = {
  priority: [-7, 5], pp: [1, 64], typeId: [0, 18], target: [0, 7],
  accuracy: [0, 100], chance: [0, 100], contact: [0, 1], protect: [0, 1],
  power: [0, 500], effectOf: [1, 354], category: [1, 2]
};
const curves = ['Medium Fast', 'Erratic', 'Fluctuating', 'Medium Slow', 'Fast', 'Slow'];
const methods = {
  1: ['Friendship'], 4: ['Level', 'level'], 5: ['Trade'], 6: ['Trade holding', 'item'],
  7: ['Use stone', 'stone'], 8: ['Attack > Defense', 'level'], 9: ['Attack = Defense', 'level'],
  10: ['Attack < Defense', 'level'], 11: ['Personality A', 'level'], 12: ['Personality B', 'level'],
  15: ['Beauty', 'beauty'], 16: ['Knows move', 'move'], 17: ['In party with', 'species'],
  18: ['Male at level', 'level'], 19: ['Female at level', 'level'], 20: ['Level up holding', 'item'],
  23: ['Trade for', 'species']
};
const stones = [93, 94, 95, 96, 97, 98];
const megas = require('./generations/megas.json').forms.map(({ name, national, item, types }) =>
  ({ name, national, item: item || 0, types }));
const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
const identity = key => typeof key === 'string' && key.length <= 200 && key;

function moveInfo(bytes, at = 0, xd = false) {
  return { priority: bytes.readInt8(at), pp: bytes[at + 1], typeId: bytes[at + 2], target: bytes[at + 3],
    accuracy: bytes[at + 4], chance: bytes[at + 5], contact: bytes[at + 6], protect: bytes[at + 7],
    power: bytes.readInt16BE(at + (xd ? 0x18 : 0x16)), recoil: bytes.readUInt16BE(at + (xd ? 0x1c : 0x1a)) === 48 };
}

function normalizeAttack(edit) {
  const out = {};
  for (const [key, [min, max]] of Object.entries(ranges)) {
    const value = edit?.[key];
    if (integer(value, min, max) && !(key === 'typeId' && value === 9)) out[key] = value;
  }
  return out;
}

function resolve(ref, pack, ids) {
  const key = identity(pack) || ids?.packOf.get(ref);
  const id = ids?.packs.get(key) || ref;
  if (!integer(id, 1, 4095) || (ids && !key && !ids.known.species.has(id))) return null;
  return { id, ...(key && { pack: key }) };
}

function normalizeBranch(entry, from, ids) {
  if (entry === null) return null; // explicitly remove this slot
  const kind = entry?.kind;
  if (!Number.isInteger(kind) || !Object.hasOwn(methods, kind)) return;
  const target = resolve(entry.to, entry.pack, ids);
  if (!target || (target.pack ? target.pack === from.pack : target.id === from.id)) return;
  const row = { kind, to: target.id, ...(target.pack && { pack: target.pack }) };
  const [, type] = methods[kind], value = entry.value;
  if (type) {
    if (!integer(value, type === 'beauty' ? 0 : 1, type === 'level' ? 100 : type === 'beauty' ? 255 : 65535)) return;
    if (type === 'stone' && !stones.includes(value)) return;
    if (ids && type === 'item' && !ids.known.items.has(value)) return;
    if (ids && type === 'move' && (!ids.known.moves.has(value) || ids.shadowMoves.has(value))) return;
    if (type === 'species') {
      const other = resolve(value, entry.withPack, ids);
      if (!other) return;
      if (other.pack) row.withPack = other.pack;
      row.value = other.id;
    } else row.value = value;
  }
  if (kind === 20 && integer(entry.min, 1, 100)) row.min = entry.min;
  return row;
}

function normalize(version, input, ids) {
  for (const [key, edit] of Object.entries(input?.attacks || {})) {
    const id = Number(key);
    if (!integer(id, 1, 4095) || (ids && !ids.known.moves.has(id))) continue;
    const clean = normalizeAttack(edit);
    if (Object.keys(clean).length) (version.attacks ||= {})[id] = clean;
  }
  for (const [key, entry] of Object.entries(input?.growth || {})) {
    const from = resolve(Number(key), entry?.pack, ids);
    if (!from) continue;
    const out = {};
    if (integer(entry?.curve, 0, 5)) out.curve = entry.curve;
    for (const [item, types] of Object.entries(entry?.megaTypes || {})) {
      if (from.pack || !Array.isArray(types) || types.length !== 2 || !types.every(t => integer(t, 0, 18) && t !== 9)) continue;
      if (!megas.some(m => String(m.item) === item && (!ids || ids.nationals.get(from.id) === m.national))) continue;
      (out.megaTypes ||= {})[item] = types;
    }
    for (const [slot, edit] of Object.entries(entry?.slots || {})) {
      if (!/^[0-4]$/.test(slot)) continue;
      const branch = normalizeBranch(edit, from, ids);
      if (branch !== undefined) (out.slots ||= {})[slot] = branch;
    }
    if (Object.keys(out).length) (version.growth ||= {})[from.id] = { ...out, ...(from.pack && { pack: from.pack }) };
  }
}

function compile(lines, data, version, ids, skipped) {
  const valid = (id, key) => ids.available.species.has(id) && (!key || ids.packs.get(key) === id);
  for (const [id, edit] of Object.entries(version.attacks || {})) {
    if (!ids.available.moves.has(Number(id))) { skipped.moves++; continue; }
    const values = Object.keys(ranges).map(key => edit[key] ?? -100);
    lines.push(`attack ${id} ${values.join(' ')}`);
  }
  for (const [key, edit] of Object.entries(version.growth || {})) {
    const id = Number(key);
    if (!valid(id, edit.pack)) { skipped.pokemon++; continue; }
    for (const [item, types] of Object.entries(edit.megaTypes || {})) {
      lines.push(`mega ${ids.nationals.get(id)} ${item} ${types.join(' ')}`);
    }
    if (edit.curve != null) lines.push(`curve ${id} ${edit.curve}`);
    for (const [slot, branch] of Object.entries(edit.slots || {})) {
      if (!branch) { lines.push(`evolve ${id} ${slot} 0 0 0 0`); continue; }
      const { kind, to, value = 0, min = 0 } = branch;
      const [, type] = methods[kind];
      if (!valid(to, branch.pack) || (type === 'species' && !valid(value, branch.withPack))) { skipped.pokemon++; continue; }
      if (type === 'move' && !ids.available.moves.has(value)) { skipped.moves++; continue; }
      if (type === 'item' && !ids.available.items.has(value)) { skipped.items++; continue; }
      lines.push(`evolve ${id} ${slot} ${kind + Number(data.game === 'xd' && kind >= 16)} ${min} ${value} ${to}`);
    }
  }
}

module.exports = { catalog: { ranges, methods, curves, stones, megas }, moveInfo, normalizeAttack, normalize, compile };
