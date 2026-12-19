'use strict';

// A minted Pokémon's personality for an online battle. A mint keeps its nature apart from the personality
// (src/mint-nature.js), but a room only passes on the personality, which the games take the nature from. So the battle
// gets another personality, one that gives the mint's nature and keeps what else shows: shininess, gender, Unown's
// letter and size. The save keeps its own. Spinda's spots, drawn from the whole personality, can't be kept.

const { NATURES } = require('./mint-nature');
const { genderOf, GENDER } = require('./team-sets');
const { defaultSpeciesInfo, isShiny } = require('./save-pokemon-edit');
const { nationalOf, unownLetter } = require('./save-import');

const UNOWN = 201;
// The looks the games take from the personality by its remainder (host/pokemonlook.c natural_form): Vivillon's pattern,
// the Flabébé line's color, and Shellos and Gastrodon's sea. A remainder can clash with the nature's (the colors' 5
// divides its 25), so these are sent as a forced look.
const LOOKS = { 666: 18, 669: 5, 670: 5, 671: 5, 422: 2, 423: 2 };

// How the game picks a size (host/pokemonsize.c size_from): the personality's bits mixed, out of 1000, split between
// seven sizes by these odds, then made finer by its next three digits. Within CLOSE the scale is the same, give or
// take a hundredth.
const SIZE_ODDS = [10, 30, 110, 700, 110, 30, 10], CLOSE = 0.05;
function sizeRoll(personality) {
  let h = personality >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  h >>>= 0;
  return h % 1000 + Math.floor(h / 1000) % 1000 / 1000;
}
function sizeOf(roll) {
  let size = 0;
  while (roll >= SIZE_ODDS[size]) roll -= SIZE_ODDS[size++];
  return size;
}

// The personalities with that nature and shininess to try, always in the same order, so a Pokémon gets the same one in
// every battle: all the shiny ones for its trainer (of 2^19), or up to TRIES others.
const TRIES = 1 << 20;
function* candidates(rnd, trainer, nature, shiny) {
  if (shiny) {
    const ids = (trainer >>> 16) ^ (trainer & 0xffff);
    for (let i = 0; i < 1 << 19; i++) {
      const low = (rnd + i) & 0xffff;
      const personality = (((low ^ ids ^ (i >>> 16)) << 16) | low) >>> 0;
      if (personality % NATURES === nature) yield personality;
    }
    return;
  }
  const count = Math.floor(0x100000000 / NATURES);
  for (let i = 1; i <= TRIES; i++) {
    const personality = ((Math.floor(rnd / NATURES) + i * 2654435) % count) * NATURES + nature;
    if (!isShiny(trainer, personality)) yield personality;
  }
}

// The personality a battle gets for `member` with `nature`: the closest in size of those that keep the rest
function personalityWith({ species, rnd, trainer }, nature) {
  const shiny = isShiny(trainer, rnd), unown = nationalOf(species) === UNOWN;
  const ratio = defaultSpeciesInfo(species)?.gender ?? GENDER.none;
  const gender = genderOf(rnd, ratio), letter = unownLetter(rnd), roll = sizeRoll(rnd), size = sizeOf(roll);
  let best = null, off = Infinity;
  for (const personality of candidates(rnd, trainer, nature, shiny)) {
    if (genderOf(personality, ratio) !== gender || (unown && unownLetter(personality) !== letter)) continue;
    const other = sizeRoll(personality), away = Math.abs(other - roll) + (sizeOf(other) === size ? 0 : 1000);
    if (away < off) { best = personality; off = away; }
    if (off < CLOSE) break;
  }
  return best;
}

// A Story party's member (src/story-party.js) as a battle gets it: itself, or with a mint's nature in its personality
function battleMember(member) {
  if (member.nature === member.rnd % NATURES) return member;
  const rnd = personalityWith(member, member.nature), looks = LOOKS[nationalOf(member.species)];
  return { ...member, rnd, variant: member.variant ?? (looks ? member.rnd % looks : null) };
}

module.exports = { battleMember, sizeRoll, sizeOf };
