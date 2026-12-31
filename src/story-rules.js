'use strict';

// A shared story can describe gameplay only. Do not serialize preferences, paths,
// keys, save slots or online options, even when the player copies their settings.
const mechanics = require('./mechanics');
const port = require('./port');

const toggle = [[false, 'Off'], [true, 'On']];
const choices = (values, label = String) => values.map(value => [value, label(value)]);
const generations = [[3, 'Original'], [4, 'Generation 4'], [6, 'Generation 6'], [7, 'Generation 7']];
const rewards = choices([1, 1.5, 2, 3, 5], n => n + '×');
const sections = [
  ['Adventure', [
    ['chooseStarters', 'Choose starters'],
    ['battleExp', 'Battle EXP', choices([0.1, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 1, 1.25, 1.5, 2, 3, 5], n => n + '×')],
    ['expAll', 'Exp All'],
    ['expAllShare', 'Exp All share', choices(Array.from({ length: 20 }, (_, i) => (i + 1) / 20), n => Math.round(n * 100) + '%')],
    ['prizeMoney', 'Prize money', rewards], ['pokeCoupons', 'Poké Coupons', rewards],
    ['healAfterBattle', 'Heal after battles'], ['infiniteTms', 'Infinite TMs'], ['historicalTms', 'Historical TM compatibility'],
    ['noTradeEvolutions', 'Evolve without trading'], ['mints', 'Nature mints'], ['premierBalls', 'Bonus Premier Balls'],
    ['moveRelearner', 'Move Relearner', toggle, 'colosseum'], ['pokeSpotPool', 'Expanded Poké Spots', toggle, 'xd']
  ]],
  ['Trainers', [
    ['difficultyLevels', 'Level increase', choices([0, 10, 20, 30, 50], n => n ? '+' + n + '%' : 'None')],
    ['difficultyLevelsFrom', 'Scale levels from', [['game', 'Original levels'], ['party', 'Strongest party member']]],
    ['difficultyEvolve', 'Evolve teams'], ['difficultyTeam', 'Minimum team size', choices([0, 3, 4, 5, 6], n => n || 'Original')],
    ['difficultyShadows', 'Extra Shadow Pokémon', choices([0, 12, 24, 48])],
    ['difficultySets', 'Competitive movesets'], ['smartTrainers', 'Smarter trainers']
  ]],
  ['Pokémon', [
    ['generation4Pokemon', 'Generation 4'], ['generation6Pokemon', 'Generations 5 and 6'], ['generation7Pokemon', 'Generation 7'],
    ['learnsets', 'Level-up moves', [['auto', 'Automatic'], ...generations]], ['abilityFree', 'Ability-free mode'],
    ['shinyOdds', 'Shiny odds', choices([8192, 4096, 1365, 512, 128, 32], n => '1 in ' + n)],
    ['shinyStarters', 'Shiny starters'], ['shinyShadow', 'Show shiny Shadows'], ['pokemonSizes', 'Pokémon sizes'],
    ['xdShadowMoves', 'XD Shadow moves', toggle, 'colosseum'], ['xdShadowDamage', 'XD Shadow damage', toggle, 'colosseum']
  ]],
  ['Battle rules', [['battleRules', 'Rule preset', generations], ...mechanics.MECHANICS.map(m => ['rule.' + m.id, m.name])]],
  ['Randomizer', [
    ['randomizer', 'Randomize new games'], ['randomizerSeed', 'Seed', 'seed'],
    ['randomizerStarters', 'Starters'], ['randomizerShadow', 'Shadow Pokémon'], ['randomizerTrainers', 'Trainers'],
    ['randomizerGifts', 'Gifts'], ['randomizerPacks', 'Pokémon packs'], ['randomizerSimilar', 'Similar strength'],
    ['randomizerBaseForms', 'Base forms only'], ['randomizerNoRepeats', 'No repeats'], ['randomizerNoLegendaries', 'No legendaries'],
    ['randomizerItemGeneration', 'Item boxes', [[0, 'Off'], ...generations.slice(0, 3).map(([n]) => [n, 'Generation ' + n])]],
    ...Array.from({ length: 7 }, (_, i) => ['randomizerGen' + (i + 1), 'Generation ' + (i + 1)])
  ]]
];

function definitions(game) {
  return sections.flatMap(([group, rows]) => rows.filter(([, , , only]) => !only || !game || game === only)
    .map(([key, label, options = toggle]) => ({ group, key, label, options })));
}
function catalog(settings, game) {
  const own = { ...port.normalizeSettings(settings), battleExp: 1 };
  return definitions(game).map(field => ({ ...field, value: field.key.startsWith('rule.')
    ? own.mechanics.includes(field.key.slice(5)) : own[field.key] }));
}

function normalize(input, game) {
  const clean = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return clean;
  for (const { key, options } of definitions(game)) {
    const rule = input[key];
    if (!rule || !['required', 'recommended'].includes(rule.mode)) continue;
    let value = rule.value;
    if (options === 'seed') {
      if (typeof value !== 'string' || !/^[0-9a-f]{1,8}$/i.test(value)) continue;
      value = value.toUpperCase().padStart(8, '0');
    } else if (!options.some(([choice]) => choice === value)) continue;
    clean[key] = { mode: rule.mode, value };
  }
  return clean;
}

function effective(settings, version, game) {
  if (!version?.rules) return settings;
  const rules = normalize(version.rules, game);
  const changes = {}, overrides = {};
  for (const [key, { mode, value }] of Object.entries(rules)) {
    if (mode === 'recommended' && !version.useRecommendations) continue;
    if (key === 'battleExp') continue; // compiled into the story file, outside the global preferences
    if (key.startsWith('rule.')) overrides[key.slice(5)] = value;
    else changes[key] = value;
  }
  if (!Object.keys(changes).length && !Object.keys(overrides).length) return settings;
  // A preset starts from its own mechanics. Individual choices always win.
  const base = port.normalizeSettings(settings);
  const mechanicChanges = { ...(!Object.hasOwn(changes, 'battleRules') && base.mechanicChanges), ...overrides };
  return port.normalizeSettings({ ...base, ...changes, mechanicChanges, fairyType: false });
}

module.exports = { catalog, normalize, effective };
