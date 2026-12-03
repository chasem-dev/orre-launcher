'use strict';

// Online battle formats: a room's rules, how the Online page names them, and which parties they allow.
//
// A room plays one format: Casual (the default: a level and how many each, no clauses), or one of the competitive
// formats players already know from Pokémon Showdown and OrreLink, each of which a host can change. A room's rules are
// its format's settings with the host's changes; a room whose rules are a named variant (Orre Limited) shows that
// name, and any other change shows as "Orre Colosseum* (custom)" with what changed.
//
// What the battle itself checks (the sleep, freeze and self-KO clauses, a last Pokémon's Perish Song and Destiny Bond,
// the other player's HP as a bar, and the timers: seconds for each choice, minutes for the battle) the game does, as
// its own Battle Mode rules (the game's host/online.c, rulesLine here). Any format, Casual too, can have timers. What a party may hold (which Pokémon, items, moves and abilities) is checked here, by the launcher before it
// makes or joins a room, and by the room server (colosseum-server-api keeps a copy of this file) before a battle.
//
// The competitive formats take only legal Pokémon ("Only legal Pokémon", which a host can turn off): each move one
// the Pokémon could know in the third generation (src/gen3-learnsets.js, from Pokémon Showdown's data), or under
// Pokémon Platinum's battle rules in the fourth (src/gen4-learnsets.js, which has the third's too, as Pal Park
// brought them over), its held item one a Pokémon can hold, and its EVs, IVs, PP Ups, friendship and ball in range.
// A party of species alone battles with the moves they learn by level, which are legal already.
//
// The fourth generation's Pokémon and moves play only under Platinum's rules, in any format but Gen 3 OU.
//
// A room may play by X and Y's battle rules (6): generation 6's mechanics (src/mechanics.js), each of which a host can
// turn on or off on top of a room's rules (`mechanics`, the changes to its rules' preset, as the Settings page keeps
// them), with generations 5 and 6's Pokémon and moves (only there), generation 6's learnsets (src/gen6-learnsets.js:
// its own and the fourth's), hidden abilities (a member's ability 2, where the room has them) and the held items
// generations 5 and 6 brought (Assault Vest to Sachet, where the room has Gen 6 items).
//
// A room can have the Fairy type too, under either battle rules (`fairy`, the launcher's src/generations.js): both games
// then have generation 6's type chart and Fairy types, and its Fairy-type moves, which a party can know only there; each
// one the Pokémon could know in generation 6 (src/fairy-learnsets.js).
//
// Species, moves, items and abilities are the game's numbers: the third generation's, with the Hoenn Pokémon at
// 277 to 411, the fourth's Pokémon at 413 to 519 and moves at 358 to 470, and the fifth and sixth's Pokémon at 520 to
// 747 and moves at 471 to 624, and the seventh's Pokémon at 792 to 887 and moves at 625 to 745 (src/generations.js). Shared
// by the main process, the Online page and the room server, so it needs nothing but itself, src/gen3-learnsets.js,
// src/gen4-learnsets.js, src/gen6-learnsets.js, src/gen7-learnsets.js, src/fairy-learnsets.js and src/mechanics.js
// (loaded before it on the page).
(function (root) {
  const node = typeof module === 'object' && module.exports;
  const learnsets = { 3: node ? require('./gen3-learnsets') : root.coloGen3Learnsets, 4: node ? require('./gen4-learnsets') : root.coloGen4Learnsets,
    6: node ? require('./gen6-learnsets') : root.coloGen6Learnsets, 7: node ? require('./gen7-learnsets') : root.coloGen7Learnsets };
  const mechanics = node ? require('./mechanics') : root.coloMechanics;
  const fairyLearnsets = node ? require('./fairy-learnsets') : root.coloFairyLearnsets;
  const LEVELS = [50, 100];
  const BEST_OF = [1, 3, 5];
  const SIZES = { single: [3, 6], double: [4, 6] };
  const POOLS = ['any', 'restricted', 'legends', 'ou'];
  const SLEEP = ['off', 'stadium', 'smogon'];
  // The timers, as the Online page offers them: seconds for each choice (the game's Choice Time), minutes for the
  // whole battle (its Battle Time); 0 for none. A room may have any whole number up to the game's 99 of either.
  const TURN_TIMES = [0, 15, 30, 45, 60, 75, 90, 99];
  const BATTLE_TIMES = [0, 5, 10, 15, 20, 30, 45, 60];
  // and seconds to choose with team preview (the game's choosing screen, or the launcher's): 90 unless the host
  // changes it, 0 for no limit
  const PICK_TIMES = [0, 30, 45, 60, 90, 120, 180, 300];
  const TIMER_RANGE = { turnTime: [10, 99], battleTime: [1, 99], pickTime: [10, 600] };
  const PICK_SECONDS = 90;
  const TIMERS = Object.keys(TIMER_RANGE);
  // Whose battle rules both games play by, whatever the format: Colosseum's own (3), Pokémon Platinum's (4), or X and
  // Y's (6; the launcher's src/generations.js). Not a change to a format: any format plays by any of them.
  const BATTLE_RULES = [3, 4, 6, 7];
  const PLATINUM_RULES = 'Diamond and Pearl battle rules';
  const RULES_NAMES = { 4: PLATINUM_RULES, 6: 'X and Y battle rules', 7: 'Sun and Moon battle rules' };
  // Generations 5 and 6's held items, by the game's numbers (host/gen6_items.h): Assault Vest to Sachet
  const GEN6_ITEMS = [0x28A, 0x2EB];
  const gen6Item = id => id >= GEN6_ITEMS[0] && id <= GEN6_ITEMS[1];
  // Among them the Mega Stones with the Red and Blue Orbs, and the Z-Crystals: the game has those with Mega Evolution
  // or Z-Moves on too, without Gen 6 items (the game's g6_item_on).
  // (generation 7's Pokémon's own Z-Crystals, 0x2EC to 0x2F7, are among the Z-Crystals: GEN7_ITEMS)
  const MEGA_ITEMS = [0x2A5, 0x2D5], Z_ITEMS = [0x2D6, 0x2F7];
  const megaItem = id => id >= MEGA_ITEMS[0] && id <= MEGA_ITEMS[1], zItem = id => id >= Z_ITEMS[0] && id <= Z_ITEMS[1];
  const gen6ItemPlays = (id, chosen) => chosen.includes('items') || (megaItem(id) && chosen.includes('megaEvolution')) || (zItem(id) && chosen.includes('zMoves'));
  const FAIRY_RULES = 'Gen 6 types';
  // The Fairy type's moves, by the game's numbers (3 past theirs: src/generations.js): Disarming Voice, Draining Kiss,
  // Play Rough, Fairy Wind, Moonblast, Dazzling Gleam, Baby-Doll Eyes
  const FAIRY_MOVES = [577, 580, 586, 587, 588, 608, 611];
  const fairyMove = id => FAIRY_MOVES.includes(id);
  // Generations 5 and 6's Pokémon (Victini to Volcanion, 26 past their National Pokédex numbers) and moves (Hone Claws
  // to Hyperspace Fury, 3 past theirs), which play only under X and Y's rules; the Fairy moves among them play wherever
  // the room has Gen 6 types. Victini to Genesect are the fifth's.
  // (and past Volcanion, 748 to 791, the forms with stats of their own: Deoxys's to Hoopa Unbound, and the Alola forms, generations.js)
  const GEN6_SPECIES = [520, 791], GEN6_MOVES = [471, 624], LAST_GEN5_SPECIES = 675;
  const gen6Species = id => id >= GEN6_SPECIES[0] && id <= GEN6_SPECIES[1];
  const gen6Move = id => id >= GEN6_MOVES[0] && id <= GEN6_MOVES[1] && !fairyMove(id);
  // Generation 7's Pokémon (Rowlet to Zeraora, 70 past their National Pokédex numbers, then its forms with stats of their
  // own, 878 to 887) and moves (Shore Up to Light That Burns the Sky, 3 past theirs), which play only under Sun and Moon's
  // rules; and its items (its Pokémon's Z-Crystals, then the Terrain Seeds to the Memories, host/gen7_items.h), the
  // Z-Crystals in a room with Z-Moves, the rest in one with Gen 7 items
  const GEN7_SPECIES = [792, 887], GEN7_MOVES = [625, 745], GEN7_ITEMS = [0x2EC, 0x30F], GEN7_HELD_ITEMS = [0x2F8, 0x30F];
  const gen7Species = id => id >= GEN7_SPECIES[0] && id <= GEN7_SPECIES[1];
  const gen7Move = id => id >= GEN7_MOVES[0] && id <= GEN7_MOVES[1];
  const gen7Item = id => id >= GEN7_ITEMS[0] && id <= GEN7_ITEMS[1];
  const gen7ItemPlays = (id, chosen) => (zItem(id) ? chosen.includes('zMoves') : chosen.includes('gen7Items'));

  // Box legendaries, mythical Pokémon, and the other legendaries (the game's numbers, which are the National Pokédex's
  // up to Celebi, and 26 past it from Turtwig on).
  // Mewtwo, Lugia, Ho-Oh, Kyogre, Groudon, Rayquaza; Dialga, Palkia, Giratina; Reshiram, Zekrom, Kyurem; Xerneas,
  // Yveltal, Zygarde
  // ; Cosmog, Cosmoem, Solgaleo, Lunala, Necrozma (and its Dusk Mane and Dawn Wings, Zygarde's 10% Forme)
  const RESTRICTED = [150, 249, 250, 404, 405, 406, 509, 510, 513, 669, 670, 672, 742, 743, 744, 758, 764, 765,   /* (Giratina-Origin, Kyurem-Black, -White) */
    859, 860, 861, 862, 870, 884, 885, 886];
  // Mew, Celebi, Jirachi, Deoxys; Phione, Manaphy, Darkrai, Shaymin, Arceus; Victini, Keldeo, Meloetta, Genesect;
  // Diancie, Hoopa, Volcanion
  // ; Magearna, Marshadow, Zeraora
  const MYTHICAL = [151, 251, 409, 410, 515, 516, 517, 518, 519, 520, 673, 674, 675, 745, 746, 747, 748, 749, 750, 759, 773,   /* (Deoxys's forms, Shaymin-Sky, Hoopa-Unbound) */
    871, 872, 877];
  // birds, beasts, Regis, Latias, Latios; the lake trio, Heatran, Regigigas, Cresselia; Cobalion, Terrakion, Virizion,
  // Tornadus, Thundurus, Landorus
  // ; Type: Null, Silvally, the Tapus, the Ultra Beasts (Nihilego to Guzzlord, Poipole to Blacephalon)
  const LEGENDARY = [144, 145, 146, 243, 244, 245, 401, 402, 403, 407, 408, 506, 507, 508, 511, 512, 514, 664, 665, 666, 667, 668, 671, 761, 762, 763,   /* (the Therian Formes) */
    842, 843, 855, 856, 857, 858, 863, 864, 865, 866, 867, 868, 869, 873, 874, 875, 876];
  // The fourth generation's Pokémon, moves and held items, by the game's numbers (Colosseum's own moves 355 to 357 come
  // before; its items past the game's own, and the Enigma Berry, whose row Colosseum leaves blank).
  const LATER_SPECIES = [413, 519], LATER_MOVES = [358, 470], LATER_ITEMS = [0x224, 0x289], ENIGMA_BERRY = 175;
  const laterSpecies = id => id >= LATER_SPECIES[0] && id <= LATER_SPECIES[1];
  const laterMove = id => id >= LATER_MOVES[0] && id <= LATER_MOVES[1];
  const laterItem = id => id === ENIGMA_BERRY || (id >= LATER_ITEMS[0] && id <= LATER_ITEMS[1]) || gen6Item(id) || gen7Item(id);
  // Smogon's third-generation Ubers (Showdown's data/mods/gen3/formats-data.ts)
  const UBERS = [150, 151, 249, 250, 404, 405, 406, 407, 408, 410, 202, 360, 748, 749, 750];   // ... Latias, Latios, Deoxys, Wobbuffet, Wynaut
  const POOL_BANS = { any: [], restricted: [...RESTRICTED, ...MYTHICAL], legends: [...RESTRICTED, ...MYTHICAL, ...LEGENDARY], ou: UBERS };

  const MOVE = { fissure: 90, guillotine: 12, hornDrill: 32, sheerCold: 329, doubleTeam: 104, minimize: 107, assist: 274,
    swagger: 207, ingrain: 275, batonPass: 226, block: 335, meanLook: 212, spiderWeb: 169 };
  const ITEM = { soulDew: 191, brightPowder: 179, laxIncense: 221, quickClaw: 183 };
  const ABILITY = { sandVeil: 8, soundproof: 43, speedBoost: 3, arenaTrap: 71, magnetPull: 42, shadowTag: 23 };
  const SMEARGLE = 235;
  const OHKO = [MOVE.fissure, MOVE.guillotine, MOVE.hornDrill, MOVE.sheerCold];
  const EVASION_MOVES = [MOVE.doubleTeam, MOVE.minimize];
  const EVASION_ITEMS = [ITEM.brightPowder, ITEM.laxIncense];
  // Showdown's rules for Baton Pass and trapping in [Gen 3] OU (data/rulesets.ts), as far as the third generation has
  // them. Moves, then items, then abilities, by the game's numbers.
  const TRAPPING_MOVES = [MOVE.block, MOVE.meanLook, MOVE.spiderWeb];
  const TRAPPING_ABILITIES = [ABILITY.arenaTrap, ABILITY.magnetPull, ABILITY.shadowTag];
  const ACCURACY_DROPS = [28, 108, 134, 148, 189];   // Sand-Attack, Smokescreen, Kinesis, Flash, Mud-Slap
  const SPEED_BOOSTS = { moves: [97, 349, 246, 318], items: [170, 174], abilities: [ABILITY.speedBoost] };   // Agility, Dragon Dance, AncientPower, Silver Wind; Salac, Starf
  const STAT_BOOSTS = {
    // Acid Armor, Agility, Amnesia, Barrier, Belly Drum, Bulk Up, Calm Mind, Cosmic Power, Curse, Defense Curl,
    // Dragon Dance, Growth, Harden, Howl, Iron Defense, Meditate, Sharpen, Swords Dance, Tail Glow, Withdraw
    moves: [151, 97, 133, 112, 187, 339, 347, 322, 174, 111, 349, 74, 106, 336, 334, 96, 159, 14, 294, 110],
    items: [172, 169, 168, 171, 170, 174],   // Apicot, Ganlon, Liechi, Petaya, Salac, Starf
    abilities: [ABILITY.speedBoost]
  };
  // The abilities those rules ask about, for the species that can have them: [first, second].
  const ABILITIES = { 27: [8], 28: [8], 50: [8, 71], 51: [8, 71], 81: [42, 5], 82: [42, 5], 100: [43, 9], 101: [43, 9], 122: [43],
    193: [3, 14], 202: [23], 207: [52, 8], 302: [3], 320: [5, 42], 332: [52, 71], 344: [8], 345: [8], 360: [23], 370: [43],
    371: [43], 372: [43] };

  const OFF = { preview: false, pool: 'any', soulDew: true, speciesClause: false, itemClause: false, sleep: 'off', freeze: false,
    selfKO: false, lastMon: false, hideHp: false, ohko: false, evasion: false, smogonBans: false, legal: false, turnTime: 0, battleTime: 0,
    pickTime: PICK_SECONDS };
  // Each format's settings. Casual is the rooms from before formats: the host picks its level and how many each, and
  // has no timers unless it sets them. The competitive formats have a minute for each choice, and a battle timer of
  // 20 minutes (30 for six on six).
  const FORMATS = {
    casual: { name: 'Casual', ...OFF, level: 50, battle: 'single', size: 6 },
    orre: { name: 'Orre Colosseum', ...OFF, level: 100, battle: 'double', size: 4, preview: true, pool: 'restricted', soulDew: false,
      speciesClause: true, itemClause: true, sleep: 'stadium', freeze: true, selfKO: true, lastMon: true, legal: true, turnTime: 60, battleTime: 20 },
    hoenn: { name: 'Hoenn Stadium', ...OFF, level: 100, battle: 'single', size: 3, preview: true, pool: 'restricted', soulDew: false,
      speciesClause: true, itemClause: true, sleep: 'stadium', freeze: true, selfKO: true, lastMon: true, legal: true, turnTime: 60, battleTime: 20 },
    gen3ou: { name: 'Gen 3 OU', ...OFF, level: 100, battle: 'single', size: 6, pool: 'ou', speciesClause: true, sleep: 'smogon',
      freeze: true, hideHp: true, ohko: true, evasion: true, smogonBans: true, legal: true, turnTime: 60, battleTime: 30 }
  };
  const FORMAT_IDS = Object.keys(FORMATS);
  const SETTINGS = ['level', 'battle', 'size', 'preview', 'pool', 'soulDew', 'speciesClause', 'itemClause', 'sleep', 'freeze',
    'selfKO', 'lastMon', 'hideHp', 'ohko', 'evasion', 'smogonBans', 'legal', 'turnTime', 'battleTime', 'pickTime'];
  // Changes with names of their own, as players have called them for years.
  const VARIANTS = [
    { name: 'Orre Unlimited', format: 'orre', changes: { pool: 'any', soulDew: true } },
    { name: 'Orre Limited', format: 'orre', changes: { level: 50, pool: 'legends' } },
    { name: 'Hoenn Unlimited', format: 'hoenn', changes: { pool: 'any', soulDew: true } },
    { name: 'Hoenn Limited', format: 'hoenn', changes: { level: 50, pool: 'legends' } }
  ];

  const POOL_TEXT = { any: 'all Pokémon allowed', restricted: 'no box legendaries or mythical Pokémon',
    legends: 'no legendary or mythical Pokémon', ou: 'no Ubers' };
  const SLEEP_TEXT = { off: 'no sleep clause', stadium: 'sleep clause', smogon: 'sleep clause (Smogon\'s: Rest doesn\'t count)' };
  const on = (value, text, offText) => value ? text : offText;
  // One setting as the room list says it.
  const DESCRIBE = {
    level: value => `Level ${value}`,
    battle: value => value === 'double' ? 'double battles' : 'single battles',
    size: (value, rules) => rules.preview ? `bring 6, pick ${value}` : `${value} each`,
    preview: value => on(value, 'team preview', 'no team preview'),
    pool: value => POOL_TEXT[value],
    soulDew: value => on(value, 'Soul Dew allowed', 'no Soul Dew'),
    speciesClause: value => on(value, 'species clause', 'no species clause'),
    itemClause: value => on(value, 'item clause', 'no item clause'),
    sleep: value => SLEEP_TEXT[value],
    freeze: value => on(value, 'freeze clause', 'no freeze clause'),
    selfKO: value => on(value, 'self-KO clause', 'no self-KO clause'),
    lastMon: value => on(value, 'no Perish Song or Destiny Bond from a last Pokémon', 'Perish Song and Destiny Bond allowed on a last Pokémon'),
    hideHp: value => on(value, 'opponent\'s HP as a bar', 'opponent\'s exact HP shown'),
    ohko: value => on(value, 'no one-hit KO moves', 'one-hit KO moves allowed'),
    evasion: value => on(value, 'no evasion moves or items', 'evasion moves and items allowed'),
    smogonBans: value => on(value, 'Smogon\'s OU bans', 'none of Smogon\'s OU bans'),
    legal: value => on(value, 'only legal Pokémon', 'moves and items a Pokémon couldn\'t have allowed'),
    turnTime: value => value ? `${value}-second turn timer` : 'no turn timer',
    battleTime: value => value ? `${value}-minute battle timer` : 'no battle timer',
    pickTime: value => value ? `${value} seconds to choose` : 'no time limit to choose'
  };

  const has = (list, value) => list.includes(value);
  const bool = (value, fallback) => typeof value === 'boolean' ? value : fallback;
  // A timer: 0 for none, or a whole number in its range.
  const timer = (key, value, fallback) => value === 0 || (Number.isInteger(value) && value >= TIMER_RANGE[key][0] && value <= TIMER_RANGE[key][1])
    ? value : fallback;

  // A room's rules from what a host sent (or a launcher saved): its format's settings, with each change the format
  // allows. Anything else is the format's own. Without a format, Casual (as rooms from before formats are).
  function normalize(input) {
    const format = FORMAT_IDS.includes(input?.format) ? input.format : 'casual';
    const base = FORMATS[format], rules = { format };
    for (const key of SETTINGS) rules[key] = base[key];
    rules.level = has(LEVELS, input?.level) ? input.level : base.level;
    if (format === 'casual') {
      // Casual is a level and how many each, as rooms always were
      rules.size = has(SIZES.single, input?.size) ? input.size : base.size;
    } else {
      rules.battle = input?.battle === 'double' || input?.battle === 'single' ? input.battle : base.battle;
      rules.size = has(SIZES[rules.battle], input?.size) ? input.size : has(SIZES[rules.battle], base.size) ? base.size : SIZES[rules.battle][0];
      rules.preview = bool(input?.preview, base.preview);
      rules.pool = has(POOLS, input?.pool) ? input.pool : base.pool;
      rules.sleep = has(SLEEP, input?.sleep) ? input.sleep : base.sleep;
      for (const key of ['soulDew', 'speciesClause', 'itemClause', 'freeze', 'selfKO', 'lastMon', 'hideHp', 'ohko', 'evasion', 'smogonBans', 'legal'])
        rules[key] = bool(input?.[key], base[key]);
    }
    for (const key of TIMERS) rules[key] = timer(key, input?.[key], base[key]);
    rules.battleRules = has(BATTLE_RULES, input?.battleRules) ? input.battleRules : BATTLE_RULES[0];
    // Gen 6 types: with X and Y's rules unless turned off
    rules.fairy = input?.fairy === true || (rules.battleRules >= 6 && input?.fairy !== false);
    // the mechanics changed from the rules' preset (Gen 6 types are `fairy`'s), only when there are any
    const changed = mechanics.changesFrom(rules.battleRules, mechanics.choose(rules.battleRules, input?.mechanics));
    delete changed.gen6Types;
    if (Object.keys(changed).length) rules.mechanics = changed;
    rules.stage = Number.isInteger(input?.stage) && input.stage >= 0 ? input.stage : 0;
    return rules;
  }

  // The rules with no timers: for a game from before them, which would play without them.
  const withoutTimers = input => normalize({ ...normalize(input), turnTime: 0, battleTime: 0 });
  // The rules with the usual time to choose: for a game from before the room could change it, which gives 90 seconds.
  const usualPickTime = input => normalize({ ...normalize(input), pickTime: PICK_SECONDS });

  // The timers as the room list says them: [text], none for no timers.
  // (the time to choose only with team preview, and only when it isn't the usual 90 seconds)
  const timersText = rules => TIMERS.filter(key => key === 'pickTime' ? rules.preview && rules.pickTime !== PICK_SECONDS : rules[key])
    .map(key => DESCRIBE[key](rules[key]));

  const bestOf = value => has(BEST_OF, value) ? value : 1;

  // What the rules change from their format's settings: [key, ...].
  function changes(rules) {
    const base = FORMATS[rules.format] || FORMATS.casual;
    return SETTINGS.filter(key => rules[key] !== base[key]);
  }

  // How the room list names the rules: { name, custom, changes: [text], summary }. A Casual room is its level and
  // size. Pokémon Platinum's battle rules follow the summary, as they aren't a change to the format.
  function describe(input) {
    const rules = normalize(input), described = describeFormat(rules);
    const after = [...(RULES_NAMES[rules.battleRules] ? [RULES_NAMES[rules.battleRules]] : []), ...mechanicsText(rules),
      ...(rules.fairy !== (rules.battleRules >= 6) ? [rules.fairy ? FAIRY_RULES : `no ${FAIRY_RULES}`] : [])];
    return after.length ? { ...described, summary: [described.summary, ...after].join(' · ') } : described;
  }

  // The mechanics a room's rules change, as the room list says them: [text]
  const mechanicsText = rules => Object.entries(rules.mechanics || {}).map(([id, on]) => `${on ? '' : 'no '}${mechanics.get(id)?.name || id}`);
  // The mechanics a room plays (src/mechanics.js ids): its rules' preset, its changes, and Gen 6 types by `fairy`
  function chosenMechanics(input) {
    const rules = normalize(input), chosen = mechanics.choose(rules.battleRules, { ...(rules.mechanics || {}), gen6Types: rules.fairy });
    return chosen;
  }

  function describeFormat(rules) {
    const base = FORMATS[rules.format];
    if (rules.format === 'casual') return { name: base.name, custom: false, changes: [],
      summary: [`Level ${rules.level}`, `${rules.size} Pokémon each`, ...timersText(rules)].join(', ') };
    const changed = changes(rules);
    const variant = VARIANTS.find(each => each.format === rules.format
      && changed.length === Object.keys(each.changes).length && changed.every(key => each.changes[key] === rules[key]));
    if (!changed.length || variant) return { name: variant ? variant.name : base.name, custom: false, changes: [], summary: variant ? variant.name : base.name };
    const text = changed.map(key => DESCRIBE[key](rules[key], rules));
    return { name: `${base.name}*`, custom: true, changes: text, summary: `${base.name}* (custom): ${text.join(', ')}` };
  }

  // A format's rules, for the page to list: what it plays and the rules that apply, [text].
  function rulesText(input) {
    const rules = normalize(input);
    const out = rules.format === 'casual' ? [`Level ${rules.level}`, `${rules.size} Pokémon each`, 'no clauses']
      : ['level', 'battle', 'size'].map(key => DESCRIBE[key](rules[key], rules));
    if (RULES_NAMES[rules.battleRules]) out.push(RULES_NAMES[rules.battleRules]);
    out.push(...mechanicsText(rules));
    if (rules.fairy) out.push(FAIRY_RULES);
    out.push(...timersText(rules));
    if (rules.format === 'casual') return out;
    if (!rules.preview && rules.size === 6) out.push(DESCRIBE.preview(false));
    if (rules.pool !== 'any') out.push(DESCRIBE.pool(rules.pool));
    if (!rules.soulDew) out.push(DESCRIBE.soulDew(false));
    for (const key of ['speciesClause', 'itemClause']) if (rules[key]) out.push(DESCRIBE[key](true));
    if (rules.sleep !== 'off') out.push(DESCRIBE.sleep(rules.sleep));
    for (const key of ['freeze', 'selfKO', 'lastMon', 'hideHp', 'ohko', 'evasion', 'smogonBans', 'legal']) if (rules[key]) out.push(DESCRIBE[key](true));
    return out;
  }

  // The game's rules line for these rules (host/online.c take_rules), or null when there's nothing for it to check.
  // A game from before timers passes over turn= and battle=.
  function rulesLine(input) {
    const rules = normalize(input);
    const values = { double: rules.battle === 'double' ? 1 : 0, sleep: SLEEP.indexOf(rules.sleep), freeze: +rules.freeze,
      selfko: +rules.selfKO, lastmon: +rules.lastMon, hp: +rules.hideHp, turn: rules.turnTime, battle: rules.battleTime };
    if (!Object.values(values).some(Boolean)) return null;
    // with team preview, the seconds to choose (0: no limit; a game from before it gives 90)
    if (rules.preview) values.picktime = rules.pickTime;
    return `rules ${Object.entries(values).map(([key, value]) => `${key}=${value}`).join(' ')}`;
  }

  // A party member as these rules look at it: { species, item, ability (the game's number, or 0), moves }.
  // From a member as the room sends it (src/story-party.js wireMember: species, personality, trainer, ball, ability
  // slot, item, friendship, (move, PP Ups) x4, ...) or from the species alone (its level-up moves, no item).
  function member(species, wire) {
    if (!Array.isArray(wire) || wire[0] !== species) return { species, item: 0, ability: 0, moves: [] };
    const abilities = ABILITIES[species] || [];
    return { species, item: wire[5] || 0, ability: abilities[wire[4] === 1 && abilities[1] ? 1 : 0] || 0,
      moves: [wire[7], wire[9], wire[11], wire[13]].filter(move => Number.isInteger(move) && move > 0), wire };
  }

  // Why a party can't play under these rules: [text], empty when it can. party: species; members: their wire members,
  // when it has them; name(species), item(id) and move(id) give names for the messages.
  function problems(input, party, members = null, names = {}) {
    const rules = normalize(input);
    const species = id => names.species?.(id) || `Pokémon #${id}`;
    const itemName = id => names.item?.(id) || `item #${id}`;
    const moveName = id => names.move?.(id) || `move #${id}`;
    const out = [];
    const list = (Array.isArray(party) ? party : []).filter(Boolean);
    if (list.length < rules.size) out.push(`This room plays ${rules.size} Pokémon each: your party has ${list.length}.`);
    const team = list.map((id, slot) => member(id, Array.isArray(members) ? members[slot] : null));
    out.push(...generationProblems(rules, team, species, moveName, itemName));
    if (rules.format === 'casual') return out;
    const banned = POOL_BANS[rules.pool];
    for (const each of team) if (has(banned, each.species)) out.push(`${species(each.species)} isn't allowed (${POOL_TEXT[rules.pool]}).`);
    if (rules.speciesClause) {
      const seen = new Set();
      for (const each of team) {
        if (seen.has(each.species)) out.push(`Two ${species(each.species)}: species clause allows one of each.`);
        seen.add(each.species);
      }
    }
    if (rules.itemClause) {
      const seen = new Set();
      for (const each of team.filter(each => each.item)) {
        if (seen.has(each.item)) out.push(`Two Pokémon hold ${itemName(each.item)}: item clause allows one of each.`);
        seen.add(each.item);
      }
    }
    if (!rules.soulDew) for (const each of team) if (each.item === ITEM.soulDew) out.push(`${species(each.species)} holds Soul Dew, which isn't allowed.`);
    for (const each of team) {
      const bad = [];
      if (rules.ohko) bad.push(...each.moves.filter(move => has(OHKO, move)));
      if (rules.evasion) bad.push(...each.moves.filter(move => has(EVASION_MOVES, move)));
      if (rules.smogonBans) bad.push(...each.moves.filter(move => move === MOVE.assist || move === MOVE.swagger));
      for (const move of bad) out.push(`${species(each.species)} knows ${moveName(move)}, which isn't allowed.`);
      if (rules.evasion && has(EVASION_ITEMS, each.item)) out.push(`${species(each.species)} holds ${itemName(each.item)}, which isn't allowed (no evasion items).`);
    }
    if (rules.smogonBans) out.push(...smogonProblems(team, species, itemName, moveName));
    if (rules.legal) out.push(...legalityProblems(team, species, itemName, moveName, rules.battleRules >= 7 ? 7 : rules.battleRules >= 6 ? 6 : rules.battleRules >= 4 ? 4 : 3, rules.fairy));
    return [...new Set(out)];
  }

  // The items a Pokémon can hold: the third generation's balls, items and berries, as the game's item table has them
  // (not its TMs or key items, nor the empty rows between), [first, last] by the game's numbers; and the fourth
  // generation's (laterItem), which generationProblems refuses where the rules don't have them.
  const HOLDABLE = [[1, 51], [63, 71], [73, 81], [83, 86], [93, 98], [103, 104], [106, 111], [133, 174], [179, 225], [254, 258]];
  const holdable = item => HOLDABLE.some(([first, last]) => item >= first && item <= last) || laterItem(item);
  // (generation 6 caps a stat's EVs at 252; the third and fourth at 255)
  const LAST_MOVE = 0x162, BALLS = 12, EV_MOST = 255, EV_MOST_GEN6 = 252, EV_TOTAL = 510, IV_MOST = 31, PP_UPS = 3;
  const GENERATION_WORDS = { 3: 'third', 4: 'fourth', 6: 'sixth', 7: 'seventh' };

  // What makes a Pokémon one it couldn't be, from the member the room sends (src/story-party.js wireMember): its moves
  // (each one it could know, and each once), held item, EVs, IVs, PP Ups, friendship and ball. Under Platinum's battle
  // rules, what it could know in the fourth generation (the generation's own moves are generationProblems's to refuse
  // under Colosseum's).
  function legalityProblems(team, species, itemName, moveName, generation = 3, fairy = false) {
    const out = [], generationLearnset = learnsets[generation] || learnsets[3];
    // with the Fairy type, its moves as generation 6 teaches them
    const learnset = { learns: (id, move) => fairy && fairyMove(move) && generation < 6 ? fairyLearnsets.learns(id, move) : generationLearnset.learns(id, move) };
    const known = move => Number.isInteger(move) && move >= 1 && (move <= LAST_MOVE || (generation >= 4 && laterMove(move))
      || (generation >= 6 && gen6Move(move)) || (generation >= 7 && gen7Move(move)) || (fairy && fairyMove(move)));
    for (const each of team) {
      const wire = each.wire;
      if (!wire) continue;   // its species alone: the moves it learns by level
      const name = species(each.species);
      const moves = [wire[7], wire[9], wire[11], wire[13]].filter(move => move);
      const seen = new Set();
      for (const move of moves) {
        if (!known(move)) { if (!laterMove(move) && !fairyMove(move) && !gen6Move(move) && !gen7Move(move)) out.push(`${name} knows a move this game doesn't have as a Pokémon's own (#${move}).`); }
        else if (seen.has(move)) out.push(`${name} knows ${moveName(move)} twice.`);
        else if (!learnset.learns(each.species, move))
          out.push(fairyMove(move) ? `${name} can't learn ${moveName(move)} in generation 6.` : `${name} can't learn ${moveName(move)} in the ${GENERATION_WORDS[generation]} generation.`);
        seen.add(move);
      }
      if (each.item && !holdable(each.item)) out.push(`${name} holds ${itemName(each.item)}, which a Pokémon can't hold.`);
      const evs = wire.slice(21, 27), ivs = wire.slice(15, 21), evMost = generation >= 6 ? EV_MOST_GEN6 : EV_MOST;
      if (evs.some(ev => !(ev >= 0 && ev <= evMost)) || evs.reduce((sum, ev) => sum + ev, 0) > EV_TOTAL)
        out.push(`${name} has more EVs than a Pokémon can have (${evMost} in a stat, ${EV_TOTAL} in all).`);
      if (ivs.some(iv => !(iv >= 0 && iv <= IV_MOST))) out.push(`${name} has an IV above ${IV_MOST}.`);
      if ([wire[8], wire[10], wire[12], wire[14]].some(ups => !(ups >= 0 && ups <= PP_UPS))) out.push(`${name} has more than ${PP_UPS} PP Ups on a move.`);
      if (!(wire[6] >= 0 && wire[6] <= 255)) out.push(`${name}'s friendship is more than 255.`);
      if (!(wire[3] >= 1 && wire[3] <= BALLS)) out.push(`${name} is in a ball the game doesn't have.`);
    }
    return out;
  }

  // The fourth generation's Pokémon, moves and held items where the rules can't have them: under Colosseum's battle
  // rules (the game has them only under Platinum's), and in Gen 3 OU.
  function generationProblems(rules, team, species, moveName, itemName = id => `item #${id}`) {
    const out = [], why = rules.battleRules < 4 ? 'which play only under Diamond and Pearl battle rules' : rules.format === 'gen3ou' ? 'which Gen 3 OU doesn\'t have' : null;
    // generation 6's items and hidden abilities, where the room's mechanics have them
    const chosen = chosenMechanics(rules);
    for (const each of team) {
      if (gen6Item(each.item) && !gen6ItemPlays(each.item, chosen))
        out.push(`${species(each.species)} holds ${itemName(each.item)}, a Generation 6 item, which plays only in a room with Gen 6 items.`);
      if (gen7Item(each.item) && !gen7ItemPlays(each.item, chosen))
        out.push(`${species(each.species)} holds ${itemName(each.item)}, a Generation 7 item, which plays only in a room with ${zItem(each.item) ? 'Z-Moves' : 'Gen 7 items'}.`);
      if (each.wire?.[4] === 2 && !(chosen.includes('hiddenAbilities') && learnsets[rules.battleRules >= 7 ? 7 : 6].hasHidden(each.species)))
        out.push(chosen.includes('hiddenAbilities') ? `${species(each.species)} has no hidden ability the game has.`
          : `${species(each.species)} has its hidden ability, which plays only in a room with hidden abilities.`);
    }
    if (!rules.fairy) for (const each of team) for (const move of each.moves.filter(fairyMove))
      out.push(`${species(each.species)} knows ${moveName(move)}, a Fairy-type move, which plays only in a room with Gen 6 types.`);
    // generations 5 and 6's Pokémon and moves: only under X and Y's rules
    const sixthWhy = rules.battleRules < 6 ? 'which play only under X and Y battle rules' : rules.format === 'gen3ou' ? 'which Gen 3 OU doesn\'t have' : null;
    if (sixthWhy) for (const each of team) {
      if (gen6Species(each.species)) out.push(`${species(each.species)} is a Generation ${each.species <= LAST_GEN5_SPECIES ? 5 : 6} Pokémon, ${sixthWhy}.`);
      for (const move of each.moves.filter(gen6Move)) out.push(`${species(each.species)} knows ${moveName(move)}, a Generation 5 or 6 move, ${sixthWhy}.`);
    }
    // generation 7's: only under Sun and Moon's rules
    const seventhWhy = rules.battleRules < 7 ? 'which play only under Sun and Moon battle rules' : rules.format === 'gen3ou' ? 'which Gen 3 OU doesn\'t have' : null;
    if (seventhWhy) for (const each of team) {
      if (gen7Species(each.species)) out.push(`${species(each.species)} is a Generation 7 Pokémon, ${seventhWhy}.`);
      for (const move of each.moves.filter(gen7Move)) out.push(`${species(each.species)} knows ${moveName(move)}, a Generation 7 move, ${seventhWhy}.`);
    }
    if (!why) return out;
    for (const each of team) {
      if (laterSpecies(each.species)) out.push(`${species(each.species)} is a Generation 4 Pokémon, ${why}.`);
      for (const move of each.moves.filter(laterMove)) out.push(`${species(each.species)} knows ${moveName(move)}, a Generation 4 move, ${why}.`);
      if (laterItem(each.item) && !gen6Item(each.item) && !gen7Item(each.item)) out.push(`${species(each.species)} holds ${itemName(each.item)}, a Generation 4 item, ${why}.`);
    }
    return out;
  }

  // Smogon's other [Gen 3] OU bans: Sand Veil, Soundproof, Quick Claw, Smeargle with Ingrain, Baton Pass with a
  // trapping move, a Baton Passer that boosts its Speed or more than one way, more than one Baton Passer that boosts,
  // and a trapping move or ability with a sure accuracy drop.
  function smogonProblems(team, species, itemName, moveName) {
    const out = [];
    const knows = (each, list) => each.moves.filter(move => has(list, move));
    let passers = 0;
    for (const each of team) {
      const name = species(each.species);
      if (each.ability === ABILITY.sandVeil) out.push(`${name} has Sand Veil, which isn't allowed.`);
      if (each.ability === ABILITY.soundproof) out.push(`${name} has Soundproof, which isn't allowed.`);
      if (each.item === ITEM.quickClaw) out.push(`${name} holds ${itemName(ITEM.quickClaw)}, which isn't allowed.`);
      if (each.species === SMEARGLE && has(each.moves, MOVE.ingrain)) out.push(`Smeargle can't have ${moveName(MOVE.ingrain)}.`);
      const accuracy = knows(each, ACCURACY_DROPS);
      if (accuracy.length && (knows(each, TRAPPING_MOVES).length || has(TRAPPING_ABILITIES, each.ability)))
        out.push(`${name} can trap and has ${moveName(accuracy[0])}: a trapping move or ability with a sure accuracy drop isn't allowed.`);
      if (!has(each.moves, MOVE.batonPass)) continue;
      const trap = knows(each, TRAPPING_MOVES);
      if (trap.length) out.push(`${name} has Baton Pass with ${moveName(trap[0])}, which isn't allowed.`);
      const speed = knows(each, SPEED_BOOSTS.moves).length + has(SPEED_BOOSTS.items, each.item) + has(SPEED_BOOSTS.abilities, each.ability);
      if (speed) out.push(`${name} has Baton Pass and a way to boost its Speed, which isn't allowed.`);
      const boosts = knows(each, STAT_BOOSTS.moves).length + has(STAT_BOOSTS.items, each.item) + has(STAT_BOOSTS.abilities, each.ability);
      if (boosts > 1) out.push(`${name} has Baton Pass and more than one way to boost its stats, which isn't allowed.`);
      if (boosts === 1 && ++passers > 1) out.push('More than one Pokémon has Baton Pass and a way to boost its stats, which isn\'t allowed.');
    }
    return out;
  }

  // A player's picks: `size` different slots of their party, each with a Pokémon. null when they aren't.
  function validPick(order, party, size) {
    if (!Array.isArray(order) || order.length !== size) return null;
    const slots = order.filter(slot => Number.isInteger(slot) && slot >= 0 && slot < party.length && party[slot]);
    return new Set(slots).size === size ? slots : null;
  }

  // How many games win a best-of set.
  const toWin = games => Math.floor(bestOf(games) / 2) + 1;

  const api = { LEVELS, BEST_OF, SIZES, POOLS, SLEEP, TURN_TIMES, BATTLE_TIMES, PICK_TIMES, PICK_SECONDS, TIMER_RANGE, TIMERS, BATTLE_RULES, FORMATS, FORMAT_IDS, SETTINGS,
    VARIANTS, RESTRICTED, MYTHICAL, LEGENDARY, UBERS, LATER_SPECIES, LATER_MOVES, LATER_ITEMS, laterSpecies, laterMove, laterItem, gen6Item, GEN6_ITEMS, MEGA_ITEMS, Z_ITEMS, megaItem, zItem, gen6ItemPlays,
    GEN6_SPECIES, GEN6_MOVES, gen6Species, gen6Move, GEN7_SPECIES, GEN7_MOVES, GEN7_ITEMS, GEN7_HELD_ITEMS, gen7Species, gen7Move, gen7Item, gen7ItemPlays, RULES_NAMES, chosenMechanics, normalize, withoutTimers, usualPickTime, bestOf, changes, describe, rulesText, rulesLine, member,
    problems, validPick, toWin };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.coloFormats = api;
})(typeof self !== 'undefined' ? self : this);
