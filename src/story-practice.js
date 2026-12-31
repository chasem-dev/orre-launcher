'use strict';

// Both games' local battle lab consumes the same party lines as a versus
// battle, without a socket, a memory card, or access to a running story.
const online = require('./online');
const sets = require('./team-sets');
const party = require('./story-party');
const { training, mintedNature, mintWord } = require('./mint-nature');
const convert = require('./trade-convert');
const edits = require('./story-edits');

const safeName = value => String(value || '').replace(/[^a-z0-9 -]/gi, '').trim().slice(0, 12) || 'Trainer';

function practice(data, version, { opponent, player, save, seed = 1 }) {
  const species = new Map([...data.species, ...(data.later?.species || [])].filter(row => row.available !== false).map(row => [row.id, row]));
  const active = new Set([...species].map(([id, row]) => row.pack && data.game === 'xd' && id >= 415 ? id - 2 : convert.speciesToColosseum(data.game, id)));
  const moves = new Set([...data.moves, ...(data.later?.moves || [])].filter(row => row.available !== false).map(row => row.id));
  const items = new Set([...data.items, ...(data.later?.items || [])].filter(row => row.available !== false).map(row => row.id));
  const build = key => {
    const trainer = data.trainers.find(row => row.key === key);
    if (!trainer) throw new Error('Choose a trainer to test.');
    const team = trainer.team.map((base, i) => base?.shadow ? version.shadows[base.shadow] || data.shadows[base.shadow]?.member
      : version.trainers[key] ? version.trainers[key][i] : base);
    const members = [], levels = [], timings = [];
    for (const [k, input] of team.entries()) {
      if (!input) continue;
      const member = edits.normalizeMember(input, data), row = member && species.get(member.species);
      if (!row || (member.pack && member.pack !== row.pack)) throw new Error(`Enable the pack or generation used by ${trainer.name} in slot ${k + 1} before testing.`);
      const id = data.game === 'xd' && row.pack && row.id >= 415 ? row.id - 2 : convert.speciesToColosseum(data.game, row.id);
      const set = { ...member, species: id, nickname: '', friendship: 70, ball: 4, nature: member.nature ?? 0, ability: member.ability ?? 0,
        gender: ['M', 'F'][member.gender] || '', ivs: member.ivs || Array(6).fill(15),
        item: items.has(member.item) ? Math.max(0, convert.itemToColosseum(data.game, member.item)) : 0,
        moves: member.moves.map(move => moves.has(move) ? convert.moveToColosseum(data.game, move).id : 0) };
      members.push(sets.toWire(set, row.genderRatio ?? 127, k));
      levels.push(member.level);
      timings.push(member.megaWhen || 0);
    }
    if (!members.length) throw new Error('Both sides need at least one Pokémon.');
    return { name: safeName(version.names?.[trainer.nameId] || trainer.name), party: members.map(row => row[0]), members, levels, timings };
  };
  const foe = build(opponent);
  let hero;
  if (player === 'save') {
    const own = save?.members.filter(member => active.has(member.species)) || [];
    if (!own.length) throw new Error('Your party has no available Pokémon. Pick a trainer’s team or a mirror match.');
    hero = { name: safeName(save.trainer), party: own.map(row => row.species), members: own.map(party.wireMember), levels: own.map(row => row.level),
      training: own.map(row => mintWord(mintedNature(row.amari), training(row.amari))) };
  } else hero = player === 'mirror' ? { ...foe, name: 'Player' } : build(player);
  const players = [hero, foe], doubles = players.every(side => side.party.length >= 2);
  return [online.configLine({ side: 0, rules: { level: foe.levels[0], size: 6, stage: 0 } }), ...online.startLines({ seed: seed >>> 0, players }),
    ...players.flatMap((side, s) => side.levels.map((level, k) => {
      const extra = s && side.timings[k] ? ` ${side.timings[k]}` : side.training?.[k] ? ` 0 ${side.training[k]}` : '';
      return `level ${s} ${k} ${level}${extra}`;
    })),
    ...(doubles ? ['double'] : []), 'menu 0', 'cpu 1', ''].join('\n');
}
module.exports = { practice };
