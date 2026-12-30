'use strict';

// Battle mechanics, each a choice of its own: what a later generation changed about how a battle plays, by name. A
// generation's battle rules (Settings → Later generations → Battle rules, a room's Rules) are a preset of them, and a player can
// turn any of them on or off on top (Mechanics). Shared by the main process, the settings page, the Online page and the
// room server (which keeps a copy of src/formats.js and this file), so it needs nothing but itself.
//
// Each mechanic is one of:
//   - the game's: a bit of the features the expansion file's MECH chunk gives the game (host/mechanics.c, FEATURE_*),
//     which its battle code tests; a generation's own engine (Pokémon Platinum's battle code, host/gen4.c) plays them,
//     so they need rules of generation 4 or later (`engine`);
//   - the launcher's: what the launcher writes into the game's tables (src/generations.js): base stats, types.
// A mechanic later generations changed again is the generation that changed it last before the preset's (generation 6
// is the latest the presets go to).
(function (root) {
  const MECHANICS = [
    { id: 'physicalSpecialSplit', bit: 0, generation: 4, engine: false, name: 'Physical/special split',
      note: 'Each move is physical or special by itself, not by its type.' },
    { id: 'sandstormRockSpecialDefense', bit: 1, generation: 4, engine: false, name: 'Sandstorm boosts Rock types',
      note: 'A sandstorm raises Rock types\' Sp. Def by half.' },
    { id: 'gen6Types', generation: 6, engine: false, name: 'Gen 6 types',
      note: 'The Fairy type and generation 6\'s type chart, the Pokémon and moves it made Fairy types, and the Fairy moves.' },
    { id: 'gen6Stats', generation: 6, engine: false, name: 'Gen 6 base stats',
      note: 'Generation 6\'s higher base stats for Pikachu, Butterfree, Beedrill, Clefable and the others it changed.' },
    { id: 'criticalHits', bit: 2, generation: 6, engine: true, name: 'Gen 6 critical hits',
      note: 'A critical hit does 1.5 times the damage, not twice, and a raised critical-hit ratio rises faster.' },
    { id: 'sleep', bit: 3, generation: 5, engine: true, name: 'Shorter sleep',
      note: 'Sleep lasts 1 to 3 turns, not 1 to 4.' },
    { id: 'electricParalysis', bit: 4, generation: 6, engine: true, name: 'Electric types can\'t be paralyzed',
      note: 'Electric-type Pokémon can\'t be paralyzed.' },
    { id: 'powder', bit: 5, generation: 6, engine: true, name: 'Powder immunity',
      note: 'Grass types aren\'t affected by powder and spore moves: Spore, Sleep Powder, Stun Spore, Poison Powder and Cotton Spore.' },
    { id: 'ghostTrapping', bit: 6, generation: 6, engine: true, name: 'Ghost types escape traps',
      note: 'Ghost-type Pokémon can always switch out: Mean Look, Block, Shadow Tag, Arena Trap and binding moves don\'t hold them.' },
    { id: 'weatherTurns', bit: 7, generation: 6, engine: true, name: 'Weather abilities last 5 turns',
      note: 'Drizzle, Drought, Sand Stream and Snow Warning\'s weather lasts 5 turns (8 with its rock), not until it\'s replaced.' },
    { id: 'protect', bit: 8, generation: 6, engine: true, name: 'Gen 6 Protect',
      note: 'Each Protect, Detect or Endure in a row is a third as likely to work, not half.' },
    { id: 'multiHit', bit: 9, generation: 5, engine: true, name: 'Gen 5 multi-hit moves',
      note: 'Moves that hit 2 to 5 times hit 2 or 3 times more often (35% each) and 4 or 5 times less (15% each).' },
    { id: 'damage', bit: 10, generation: 5, engine: true, name: 'Gen 5 damage',
      note: 'Damage is worked out as generations 5 and 6 do it: its boosts in 4096ths, in their order, rounded as they round.' },
    { id: 'soundSubstitute', bit: 11, generation: 6, engine: true, name: 'Sound moves pass substitutes',
      note: 'Sound moves such as Hyper Voice hit through a substitute.' },
    { id: 'moves', bit: 12, generation: 6, engine: true, name: 'Gen 6 move effects',
      note: 'X and Y battle rules bring every move of generations 5 and 6, from Hone Claws to Hyperspace Fury. With this on, old moves work as they do there too: Knock Off does half again to a Pokémon holding an item, Hidden Power is always 60, Toxic never misses when a Poison type uses it, Defog clears hazards from both sides, Wring Out and Crush Grip go by the HP as generation 5 works it, Disable, Encore and Taunt last generation 6\'s turns, and binding moves last 4 or 5 turns (7 with Grip Claw) and hurt an eighth.' },
    { id: 'abilities', bit: 13, generation: 6, engine: true, name: 'Gen 6 abilities',
      note: 'X and Y battle rules bring every ability of generations 5 and 6, from Pickpocket to Delta Stream. With this on, old abilities work as they do there too: Sturdy survives a hit from full HP with 1 HP left, Lightning Rod and Storm Drain take their type\'s moves and raise Sp. Atk, Effect Spore doesn\'t affect Grass types, Keen Eye ignores the target\'s raised evasion, Frisk shows every foe\'s item, Oblivious stops Taunt, and Stench may make the target flinch.' },
    { id: 'items', bit: 14, generation: 6, engine: true, name: 'Gen 6 items',
      note: 'The held items of generations 5 and 6 can be held, in the team builder and online: Assault Vest, Eviolite, Rocky Helmet, Weakness Policy, Air Balloon, Red Card, Eject Button, Safety Goggles, the Roseli, Kee and Maranga Berries and the rest. Mental Herb also cures Taunt, Encore, Torment and Disable.' },
    { id: 'hiddenAbilities', bit: 15, generation: 5, engine: true, name: 'Hidden abilities',
      note: 'A Pokémon can have its hidden ability, where it\'s one the game has (Ninetales\' Drought), in the team builder and online.' },
    { id: 'megaEvolution', bit: 16, generation: 6, engine: true, name: 'Mega Evolution',
      note: 'A Pokémon holding its Mega Stone can Mega Evolve once a battle, as it uses a move: in the move window, press Up to the MEGA EVOLUTION tab beside its name and A to switch it on (or press R). Groudon holding the Red Orb and Kyogre holding the Blue Orb undergo Primal Reversion as they come out, and Rayquaza knowing Dragon Ascent Mega Evolves too. The Mega Stones and orbs can be held in the team builder and online.' },
    { id: 'zMoves', bit: 17, generation: 7, engine: true, name: 'Z-Moves',
      note: 'Generation 7\'s Z-Moves: a Pokémon holding a Z-Crystal can turn a move of its type into a Z-Move once a battle (in the move window, press Up to the Z-MOVE tab beside its name and A, or press R), a status move gaining its Z-Power. Pikachu, Eevee, Snorlax and Mew have their own: Catastropika, Extreme Evoboost, Pulverizing Pancake and Genesis Supernova. On under Sun and Moon battle rules.' },
    { id: 'gen7Stats', generation: 7, engine: false, name: 'Gen 7 base stats',
      note: 'Generation 7\'s base stats and abilities for the Pokémon it changed: Arbok, Dugtrio, Noctowl, Corsola and the others it raised, Gengar without Levitate, Pelipper\'s Drizzle, Torkoal\'s Drought.' },
    { id: 'burn', bit: 18, generation: 7, engine: true, name: 'Gen 7 burn',
      note: 'A burn hurts a sixteenth of the Pokémon\'s HP each turn, not an eighth.' },
    { id: 'paralysis', bit: 19, generation: 7, engine: true, name: 'Gen 7 paralysis',
      note: 'Paralysis halves the Pokémon\'s Speed, not quarters it.' },
    { id: 'confusion', bit: 20, generation: 7, engine: true, name: 'Gen 7 confusion',
      note: 'A confused Pokémon hurts itself a third of the time, not half.' },
    { id: 'gen7Moves', bit: 21, generation: 7, engine: true, name: 'Gen 7 move effects',
      note: 'Sun and Moon battle rules bring every move of generation 7, from Shore Up to Photon Geyser. With this on, old moves work as they do there too: Leech Life is 80 power, Sucker Punch 70, Thunder Wave and Dark Void miss more, Fell Stinger raises Attack by three, Parting Shot fails against a Pokémon that can\'t lose stats, and the moves that call others can\'t call the new ones that shouldn\'t be called.' },
    { id: 'gen7Abilities', bit: 22, generation: 7, engine: true, name: 'Gen 7 abilities',
      note: 'Sun and Moon battle rules bring every ability of generation 7, from Stamina to Neuroforce. With this on, old abilities work as they do there too: Prankster\'s raised moves fail against Dark types, Gale Wings works only at full HP, Aerilate, Pixilate and Refrigerate boost by 1.2 times, Parental Bond\'s second hit does a quarter, and Stance Change, Weak Armor and Magic Guard work as generation 7 has them.' },
    { id: 'gen7Items', bit: 23, generation: 7, engine: true, name: 'Gen 7 items',
      note: 'The held items of generation 7 can be held, in the team builder and online: the Terrain Seeds, Terrain Extender, Protective Pads, Adrenaline Orb and Silvally\'s Memories. Figy, Wiki, Mago, Aguav and Iapapa Berries restore half the HP at a quarter, and Soul Dew boosts Latias and Latios\' Psychic and Dragon moves.' },
    { id: 'megaSpeed', bit: 24, generation: 7, engine: true, name: 'Mega Evolution speed at once',
      note: 'A Pokémon that Mega Evolves moves at its new Speed in the same turn, as in generation 7.' },
    // Leave 25 and 26 for the separate Gen 8/9 move and TM options.
    { id: 'dynamicSpeed', bit: 27, generation: 8, engine: true, name: 'Dynamic Speed',
      note: 'Includes immediate Mega Evolution Speed. Tailwind can let your partner move sooner on the same turn. Move priority still comes first.' }
  ];
  const byId = new Map(MECHANICS.map(each => [each.id, each]));
  // The generations whose battle rules there are: Colosseum's own (3), Pokémon Platinum's (4), X and Y's (6), Sun and Moon's (7)
  const GENERATIONS = [3, 4, 6, 7];

  // The mechanics a generation's rules have, by id
  const preset = generation => MECHANICS.filter(each => each.generation <= generation && generation >= 4).map(each => each.id);

  // A choice of mechanics as kept: the preset of `generation` with `changes` ({ id: true or false }) on top, sorted as
  // MECHANICS lists them; a mechanic of the engine needs rules of generation 4 or later.
  function choose(generation, changes = {}) {
    const on = new Set(preset(generation));
    for (const [id, value] of Object.entries(changes && typeof changes === 'object' ? changes : {})) {
      if (!byId.has(id) || typeof value !== 'boolean') continue;
      if (value) on.add(id); else on.delete(id);
    }
    if (on.has('dynamicSpeed')) on.add('megaSpeed');
    return MECHANICS.filter(each => on.has(each.id) && (!each.engine || generation >= 4)).map(each => each.id);
  }

  // The changes a choice makes to its generation's preset: { id: true or false }, for the settings to keep
  function changesFrom(generation, chosen, saved) {
    const base = new Set(preset(generation)), have = new Set(chosen), out = {};
    // The disabled Mega Speed switch shows the effective rule. Keep the player's own
    // choice across saves and when they turn Dynamic Speed off. Room rules omit saved.
    if (saved?.dynamicSpeed === true && generation >= 4) {
      const mega = typeof saved.megaSpeed === 'boolean' ? saved.megaSpeed : base.has('megaSpeed');
      if (mega) have.add('megaSpeed'); else have.delete('megaSpeed');
    }
    for (const each of MECHANICS) if (base.has(each.id) !== have.has(each.id)) out[each.id] = have.has(each.id);
    return out;
  }

  // The bits of the game's features for a choice (the MECH chunk's u32)
  const features = chosen => chosen.reduce((bits, id) => byId.get(id)?.bit === undefined ? bits : bits | (1 << byId.get(id).bit), 0) >>> 0;
  const has = (chosen, id) => Array.isArray(chosen) && chosen.includes(id);

  const api = { MECHANICS, GENERATIONS, preset, choose, changesFrom, features, has, get: id => byId.get(id) };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.coloMechanics = api;
})(typeof self !== 'undefined' ? self : this);
