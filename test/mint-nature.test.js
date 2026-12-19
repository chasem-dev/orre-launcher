'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mints = require('../src/mint-nature');
const storyParty = require('../src/story-party');
const { battleMember, sizeRoll, sizeOf } = require('../src/battle-personality');
const { defaultSpeciesInfo, isShiny } = require('../src/save-pokemon-edit');
const { genderOf } = require('../src/team-sets');
const { speciesFromNational, unownLetter } = require('../src/save-import');

// The game port's review example: personality 0x1237003B is Brave (2); an Adamant Mint (3) leaves it as it is.
const RND = 0x1237003b, BRAVE = 2, ADAMANT = 3;

test('a mint\'s nature is its spare word\'s, read in place of its personality\'s', () => {
  assert.equal(RND % 25, BRAVE);
  assert.equal(mints.mintWord(ADAMANT), 0x4d03);
  assert.equal(mints.mintedNature(0x4d03), ADAMANT);
  assert.equal(mints.natureOf(RND, 0x4d03), ADAMANT);
  // anything else in the word (a GBA Pokémon's, say) is no mint's
  for (const other of [0, 0x1234, 0x4d19, 0x4dff, 0x4c03]) {
    assert.equal(mints.mintedNature(other), null, other.toString(16));
    assert.equal(mints.natureOf(RND, other), BRAVE);
  }
});

// A Pokémon of Colosseum's save (0x138 bytes): species, personality, and the spare word a mint writes
function pokemon(amari) {
  const b = Buffer.alloc(0x138);
  b.writeUInt16BE(25, 0);
  b.writeUInt32BE(RND, 0x04);
  b.writeUInt16BE(amari, 0xd4);
  return b;
}

test('a Story party member\'s minted nature goes to a battle as its personality\'s', () => {
  const trainer = 0x12345678, minted = { ...storyParty.readMember(pokemon(0x4d03), 0), trainer, nature: ADAMANT };
  assert.equal(minted.amari, 0x4d03);
  const sent = battleMember(minted);
  assert.equal(minted.rnd, RND, 'the save\'s member is left as it was');
  assert.equal(sent.rnd % 25, ADAMANT);
  assert.equal(storyParty.wireMember(sent)[1], sent.rnd);
  assert.equal(battleMember(minted).rnd, sent.rnd, 'the same one in every battle');
  // one without a mint, or with the mint of its own nature, goes as it is
  const plain = { ...minted, nature: BRAVE };
  assert.equal(battleMember(plain), plain);
});

test('its battle personality keeps its shininess, gender, Unown letter and size', () => {
  const PIKACHU = 25, SNORLAX = 143, UNOWN = 201, trainer = 0x12345678;
  const shinyOf = low => (((low ^ 0x1234 ^ 0x5678) << 16) | low) >>> 0;
  for (const species of [PIKACHU, SNORLAX, UNOWN]) for (const rnd of [RND, 0xdeadbe07, 0x00c0ffee, shinyOf(0x3b07), shinyOf(0xfff0)])
    for (let nature = 0; nature < 25; nature++) {
      const sent = battleMember({ species, rnd, trainer, nature, variant: null }).rnd, ratio = defaultSpeciesInfo(species).gender;
      const why = `${species} ${rnd.toString(16)} to ${nature}`;
      assert.equal(sent % 25, nature, why);
      assert.equal(isShiny(trainer, sent), isShiny(trainer, rnd), why);
      assert.equal(genderOf(sent, ratio), genderOf(rnd, ratio), why);
      assert.equal(sizeOf(sizeRoll(sent)), sizeOf(sizeRoll(rnd)), why);
      if (species === UNOWN) assert.equal(unownLetter(sent), unownLetter(rnd), why);
    }
});

test('a look the games take from the personality is sent as a forced one', () => {
  const [VIVILLON, FLABEBE, SHELLOS] = [666, 669, 422].map(speciesFromNational);
  const look = (species, variant = null) => battleMember({ species, rnd: RND, trainer: 1, nature: ADAMANT, variant }).variant;
  assert.equal(look(VIVILLON), RND % 18);
  assert.equal(look(FLABEBE), RND % 5);
  assert.equal(look(SHELLOS), RND % 2);
  assert.equal(look(VIVILLON, 7), 7, 'the editor\'s own look stays');
  assert.equal(look(25), null);
});

test('a personality\'s size is the game\'s', () => {
  // [personality, size, roll] from the game's own code (host/pokemonsize.c size_from), one for each size
  for (const [personality, size, roll] of [[0x1237003b, 6, 999.737], [0xac1f7392, 3, 761.398], [0x344eb64c, 4, 933.378], [0x8bd726cf, 5, 970.800],
    [0x921522a3, 2, 64.719], [0xf16b47a1, 1, 13.432], [0x5f1ae59e, 0, 1.861]]) {
    assert.equal(sizeOf(sizeRoll(personality)), size, personality.toString(16));
    assert.ok(Math.abs(sizeRoll(personality) - roll) < 0.002, personality.toString(16));
  }
});
