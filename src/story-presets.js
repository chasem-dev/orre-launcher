'use strict';

const { dolOffset } = require('./pokedex');

// Battle Now draws both teams from a rank's eight entries in the 100
// Mt. Battle trainers for that format. Use the disc's indirection, including
// the non-sequential order of the Colosseums. Shared teams stay shared.
function colosseum(dol, trainers) {
  const teams = dolOffset(dol, 0x802ee618), pool = dolOffset(dol, 0x80267c54);
  const valid = new Set(trainers.map(row => row.key));
  const key = slot => 't' + dol.readUInt16BE(teams + slot * 2);
  const courses = [];
  function add(name, count, at) {
    const slots = Array.from({ length: count }, (_, i) => key(at(i))).filter(k => valid.has(k));
    if (slots.length) courses.push({ name, slots });
  }
  for (const [type, format] of ['Singles', 'Doubles'].entries()) {
    const mountain = 96 + type * 100;
    for (let rank = 0; rank < 4; rank++)
      add(`Battle Now · ${format} · Rank ${rank + 1}`, 8, i => mountain + dol[pool + (type * 4 + rank) * 8 + i] - 1);
    for (let arena = 0; arena < 6; arena++)
      add(`Colosseum ${arena + 1} · ${format}`, 8, i => arena * 16 + type * 8 + i);
    add(`Mt. Battle · ${format}`, 100, i => mountain + i);
  }
  return courses;
}

function xd(trainers) {
  return [3, 6, 2].map(deck => {
    const list = trainers.filter(row => row.deck === deck);
    return { name: list[0]?.group, slots: list.map(row => row.key) };
  }).filter(course => course.slots.length);
}

function normalize(input, normalizeMember) {
  const rows = [];
  if (!Array.isArray(input)) return rows;
  for (const preset of input.slice(0, 64)) {
    if (!Array.isArray(preset?.team) || preset.team.length !== 6 || typeof preset.name !== 'string') continue;
    const name = preset.name.replace(/[\x00-\x1f]/g, '').trim().slice(0, 48);
    const team = preset.team.map(member => member && normalizeMember(member));
    if (name && team.some(Boolean)) rows.push({ name, team });
  }
  return rows;
}
module.exports = { colosseum, xd, normalize };
