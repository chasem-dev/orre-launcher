'use strict';

// The nature a mint gave a Pokémon (the game port's host/mints.c): 'M' then the nature in its spare word ("amari":
// Colosseum's 0xD4, XD's 0x0A), which both games read in place of its personality's. A mint leaves the personality as
// it was, so the Pokémon's size, gender and shininess stay; trade-convert.js copies the word with the rest.
const MINT_AT = { colosseum: 0xd4, xd: 0x0a }, MARK = 0x4d, NATURES = 25;

// Hyper Training uses the same spare word. The five high bits identify the
// extended layout, then six stat flags and a nature (31 for the original).
// Leave ordinary mint words in their original layout for older builds.
const TRAINED = 0xd000;
const training = amari => (amari & 0xf800) === TRAINED && ((amari & 31) < NATURES || (amari & 31) === 31) ? (amari >>> 5) & 63 : 0;
const effectiveIvs = (ivs, mask) => ivs.map((iv, i) => mask & (1 << i) ? 31 : iv);
const mintedNature = amari => {
  if (training(amari)) return (amari & 31) === 31 ? null : amari & 31;
  return ((amari >>> 8) & 0xff) === MARK && (amari & 0xff) < NATURES ? amari & 0xff : null;
};
// its nature as the game reads it: the mint's, else its personality's
const natureOf = (rnd, amari) => mintedNature(amari) ?? (rnd >>> 0) % NATURES;
// the spare word for a mint's nature
const mintWord = (nature, mask = 0) => mask ? TRAINED | ((mask & 63) << 5) | (nature ?? 31) : nature == null ? 0 : (MARK << 8) | nature;

module.exports = { MINT_AT, NATURES, mintedNature, natureOf, mintWord, training, effectiveIvs };
