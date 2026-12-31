// Pure transformations used by the Story editor. Never carry a disc row or
// Shadow id to another slot. The destination owns its snag state and Shadow moves.
export function ordinary(member) {
  if (!member) return null;
  const { row, shadow, addShadow, shadowMoves, replacement, catchRate, heart, ...rest } = member;
  return structuredClone(rest);
}

export function transplant(member, destination, fixed = false) {
  const copy = ordinary(member);
  if (!copy) return destination?.shadow || destination?.addShadow ? structuredClone(destination) : null;
  if (fixed) {
    copy.species = destination.species;
    delete copy.pack;
  }
  if (destination?.shadow || destination?.addShadow) {
    delete copy.shiny;
    if (destination.shadow) copy.shadow = destination.shadow;
    if (destination.addShadow) copy.addShadow = true;
    if (destination.heart) copy.heart = destination.heart;
    if (destination.catchRate) copy.catchRate = destination.catchRate;
    if (destination.shadowMoves) copy.shadowMoves = [...destination.shadowMoves];
    if (destination.replacement) copy.replacement = structuredClone(destination.replacement);
  }
  return copy;
}

export function evolve(id, level, species, choose = () => 0) {
  const seen = new Set([id]);
  for (let i = 0; i < 3; i++) {
    const choices = (species.get(id)?.evolutions || []).filter(row => row.level <= level && !seen.has(row.to)
      && species.has(row.to) && species.get(row.to).available !== false);
    if (!choices.length) break;
    id = choices[choose(choices.length)].to;
    seen.add(id);
  }
  return id;
}

export function levelFor(source, slot, original, increase) {
  const base = original[slot]?.level || Math.max(0, ...original.map(row => row?.level || 0)) || source.level;
  return Math.min(100, Math.max(1, Math.round(base * (1 + increase / 100))));
}

export function drawFor(seed) {
  let n = 2166136261;
  for (const letter of String(seed)) n = Math.imul(n ^ letter.charCodeAt(0), 16777619);
  return size => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return Math.floor(n / 4294967296 * size);
  };
}

export function pickSpecies(pool, original, used, similar, draw) {
  const unused = pool.filter(row => row.id !== original?.id && !used.has(row.id));
  const choices = unused.length ? unused : pool;
  if (!choices.length) return null;
  if (!similar || !original?.strength) return choices[draw(choices.length)];
  const distance = row => Math.abs(row.strength - original.strength);
  const matches = choices.filter(row => distance(row) <= original.strength * 0.15);
  return matches.length ? matches[draw(matches.length)] : choices.reduce((a, b) => distance(b) < distance(a) ? b : a);
}

// Eligibility is by game id for forms, and by National number for the other
// species. Match Z-Crystals to actual moves, including signature crystals.
export function heldOptions(member, species, moves, later) {
  const own = species.get(member.species);
  if (!own) return { megas: [], crystals: [] };
  const megas = (later.megas || []).filter(row => row.species ? row.species === member.species : !own.pack && own.national === row.national);
  const types = member.moves.map(id => moves.get(id)).filter(move => move && !move.shadow).map(move => move.type);
  const crystals = (later.crystals || []).filter(row => row.type ? types.includes(row.type)
    : !own.pack && member.moves.includes(row.move) && row.national.some((national, i) => national === own.national && (!row.forms?.[i] || row.forms[i] === member.species)));
  crystals.sort((a, b) => Number(!!b.move) - Number(!!a.move) || types.indexOf(a.type) - types.indexOf(b.type));
  return { megas, crystals };
}

// Count a before/after snag pair as one battle. A Shadow met a second time is
// still a single snag, even if its species occurs in several battles.
export function appearances(cards, read, trainers) {
  const bySpecies = new Map(), shadows = new Set();
  let battles = 0;
  for (const entry of cards) {
    for (const stage of entry.card.stages) {
      const seen = new Set();
      for (const key of stage.keys) {
        const trainer = trainers.get(key);
        if (!trainer) continue;
        for (let k = 0; k < trainer.team.length; k++) {
          const member = read(trainer, k);
          if (!member) continue;
          const id = member.species;
          if (!bySpecies.has(id)) bySpecies.set(id, { battles: 0, shadows: new Set(), places: new Set() });
          const row = bySpecies.get(id);
          row.places.add(entry);
          const shadow = member.shadow || trainer.team[k]?.shadow || (member.addShadow && key + '/' + k);
          if (shadow) { row.shadows.add(shadow); shadows.add(shadow); }
          if (!seen.has(id)) row.battles++;
          seen.add(id);
        }
      }
      if (seen.size) battles++;
    }
  }
  return { bySpecies, battles, shadows: shadows.size };
}

// Take only the decks the game actually dumped. The original and every other
// version remain editable independently of the copy.
export function copyRun(data, teams, same, limit) {
  const trainers = {}, shadows = {};
  let added = 0, skipped = 0;
  for (const trainer of data.trainers) {
    const slots = teams.trainers[trainer.key];
    if (!slots?.some(Boolean)) continue;
    const team = trainer.team.map((base, k) => {
      if (base?.shadow) {
        const own = teams.shadows[base.shadow] || slots[k];
        if (own && !same(own, base)) shadows[base.shadow] = structuredClone(own);
        return { shadow: base.shadow };
      }
      const input = slots[k], member = ordinary(input);
      if (input?.shadow) {
        if (trainer.group === 'Story' && (data.game !== 'xd' || trainer.deck === 1) && added < limit) {
          member.addShadow = true;
          if (input.shadowMoves) member.shadowMoves = [...input.shadowMoves];
          added++;
        } else skipped++;
      }
      return member;
    });
    if (team.some((member, k) => !trainer.team[k]?.shadow && !same(member, trainer.team[k]))) trainers[trainer.key] = team;
  }
  return { trainers, shadows, skipped };
}

// Roll a count for a before/after snag pair together. Never introduce a gap
// before a Shadow slot (some battles stop reading at the first empty slot).
export function randomSize(team, partner, draw) {
  let min = 1;
  for (const group of [team, partner || []]) group.forEach((m, k) => {
    if (m?.shadow || m?.addShadow) min = Math.max(min, k + 1);
  });
  return min + draw(team.length - min + 1);
}

export function sizedTeam(team, size) {
  const example = team.find(Boolean);
  return team.map((member, k) => {
    if (k >= size) return null;
    if (member || !example) return member;
    const fill = ordinary(example);
    delete fill.shiny;
    delete fill.megaWhen;
    fill.item = 0;
    return fill;
  });
}

const keyOf = name => name.toLowerCase().replace(/[^a-z]/g, '');
const signatures = new Map([[25, 'Light Ball'], [83, 'Stick'], [104, 'Thick Club'], [105, 'Thick Club'],
  [132, 'Metal Powder'], [380, 'Soul Dew'], [381, 'Soul Dew']]);

// Use item names for cross-game matches since XD shifts later item numbers.
// Only currently playable items are eligible. Weights are relative, not odds.
export function heldRoller({ species, moves, items }, later, draw) {
  const active = [...items.values()].filter(row => row.available !== false && !row.bagOnly);
  const ids = new Map(active.map(row => [keyOf(row.name), row.id]));
  const allowed = new Set(active.map(row => row.id));
  return (member, shadow = false) => {
    const chance = 5 * Math.floor(member.level / 10) + (shadow ? 15 : 0);
    if (draw(100) >= chance) return 0;
    const own = species.get(member.species);
    if (!own) return 0;
    const bag = [];
    const add = (item, weight = 1) => {
      const id = typeof item === 'string' ? ids.get(keyOf(item)) : item;
      if (id && allowed.has(id)) for (let n = 0; n < weight; n++) bag.push(id);
    };
    for (const name of ['Quick Claw', 'Bright Powder', "King's Rock", 'Shell Bell', 'Sitrus Berry', 'Lum Berry']) add(name);
    for (const name of ['Leftovers', 'Life Orb', 'Focus Band', 'Focus Sash', 'Choice Band', 'Choice Scarf', 'Choice Specs']) add(name, 3);
    if (own.evolutions?.length) add('Eviolite', 7);
    if (!own.pack) add(signatures.get(own.national), shadow ? 35 : 18);
    const slot = member.ability ?? 0;
    const ability = later.abilities?.[member.species]?.find(a => a.slot === slot && !a.off)?.name || own.abilities?.[slot];
    if (ability) {
      const key = keyOf(ability);
      if (['guts', 'quickfeet', 'poisonheal', 'toxicboost'].includes(key)) add('Toxic Orb', 14);
      if (['guts', 'flareboost'].includes(key) && !own.types?.includes('Fire')) add('Flame Orb', 14);
      if (key === 'magicguard' || key === 'sheerforce') add('Life Orb', 12);
    }
    const { megas, crystals } = heldOptions(member, species, moves, later);
    if (later.mechanics?.includes('megaEvolution'))
      for (const option of megas) add(option.item, shadow ? 38 : 20);
    if (later.mechanics?.includes('zMoves')) {
      for (const option of crystals) {
        const stab = option.move || own.types?.includes(option.type);
        add(option.item, stab ? 9 : 2);
      }
    }
    return bag.length ? bag[draw(bag.length)] : 0;
  };
}

// Connected components keep branching evolutions, regional forms and pack
// evolutions together, including branches the author has added or removed.
export function families(species, growth = {}) {
  const parent = new Map(), nationals = new Map();
  function root(id) {
    let first = id;
    while (parent.has(first)) first = parent.get(first);
    if (first !== id) parent.set(id, first);
    return first;
  }
  function join(a, b) {
    if (!b || !species.has(b)) return;
    const x = root(a), y = root(b);
    if (x !== y) parent.set(Math.max(x, y), Math.min(x, y));
  }
  for (const [id, row] of species) {
    if (row.national && !row.pack) {
      join(id, nationals.get(row.national));
      nationals.set(row.national, id);
    }
    const edits = growth[id]?.slots || {};
    const branches = new Map((row.branches || row.evolutions || []).map((e, i) => [e.slot ?? i, e.to]));
    for (const [slot, edit] of Object.entries(edits)) branches.set(Number(slot), edit?.to);
    for (const to of branches.values()) join(id, to);
  }
  return root;
}

export function extraPlan({ candidates, species, growth, reserved, count, seed, avoid }) {
  const family = avoid === 'family' ? families(species, growth) : id => id;
  const used = new Set(reserved.map(family)), draw = drawFor(seed);
  const planned = [];
  // One existing ordinary member per eligible opponent. The encounter
  // order, moves, levels, and every other slot are left alone.
  for (const { trainer, team, area } of candidates) {
    if (team.some(m => m?.shadow || m?.addShadow)) continue;
    const possible = [];
    for (let k = 0; k < team.length && team[k]; k++) {
      const id = team[k].species, row = species.get(id);
      if (!row || row.available === false || (team[k].pack && team[k].pack !== row.pack)) continue;
      if (avoid !== 'none' && used.has(family(id))) continue;
      possible.push(k);
    }
    if (!possible.length) continue;
    const k = possible[draw(possible.length)];
    planned.push({ trainer, k, member: team[k], area });
    used.add(family(team[k].species));
  }
  // Spread over the story, including its later areas even with small counts.
  const n = Math.min(count, planned.length);
  return Array.from({ length: n }, (_, i) => {
    const at = Math.floor(i * planned.length / n), end = Math.floor((i + 1) * planned.length / n);
    return planned[at + draw(end - at)];
  });
}

// Give every interchangeable field model a different role. One cycle per
// motion table keeps all of the outfits in use, including two-way swaps.
export function shufflePeople(people, seed) {
  const groups = new Map(), result = {}, draw = drawFor(seed);
  for (const { id, motions, slots } of [...people].sort((a, b) => a.id - b.id)) {
    const table = motions + '/' + (slots || []).join(',');
    if (!groups.has(table)) groups.set(table, []);
    groups.get(table).push(id);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    for (let i = group.length - 1; i > 0; i--) {
      const j = draw(i + 1);
      [group[i], group[j]] = [group[j], group[i]];
    }
    group.forEach((id, i) => { result[id] = group[(i + 1) % group.length]; });
  }
  return result;
}
