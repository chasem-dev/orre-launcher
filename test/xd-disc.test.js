'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const xdDisc = require('../src/xd-disc');
const hsd = require('../src/hsd-model');

// An "I_SF" stream header: rate, samples, channels, block size, and each channel's coefficients (all zero here, so a
// frame's samples are its nibbles scaled)
function streamHead({ rate = 32000, samples, channels = 2, block, loop = null }) {
  const head = Buffer.alloc(0xc0);
  head.write('I_SF', 0, 'latin1');
  head.writeUInt32BE(rate, 8);
  head.writeUInt32BE(samples, 0x0c);
  head.writeUInt32BE(channels, 0x14);
  head.writeUInt32BE(block, 0x18);
  // the loop's start at 0x20 and its end at 0x24; the word at 0x28 is something else, short of the end, which the decoder must not take for it
  if (loop) { head.writeUInt32BE(1, 0x1c); head.writeUInt32BE(loop[0], 0x20); head.writeUInt32BE(loop[1], 0x24); head.writeUInt32BE(Math.max(0, loop[1] - 0x20), 0x28); }
  return head;
}
// A frame whose 14 samples are all `value` (scale 1, predictor 0: no history counts)
const frame = value => Buffer.from([0x00, ...Array(7).fill(((value & 15) << 4) | (value & 15))]);

test('a stream\'s channels are its blocks in turn, each decoded as DSP-ADPCM', () => {
  // two frames to a block: left, right, left, right
  const block = 16, data = Buffer.concat([frame(1), frame(1), frame(2), frame(2), frame(3), frame(3), frame(-4), frame(-4)]);
  const { rate, channels, loop } = xdDisc.decodeStream(streamHead({ samples: 56, block }), data);
  assert.equal(rate, 32000);
  assert.equal(loop, null);
  assert.deepEqual([...channels[0]], [...Array(28).fill(1), ...Array(28).fill(3)]);
  assert.deepEqual([...channels[1]], [...Array(28).fill(2), ...Array(28).fill(-4)]);
  assert.throws(() => xdDisc.decodeStream(Buffer.alloc(0xc0), data), /isn't on the disc/);
});

test('a stream\'s loop is in nibble addresses: 16 to a frame, the first two its header, from the word at 0x20 to the end word at 0x24', () => {
  const { loop } = xdDisc.decodeStream(streamHead({ samples: 56, block: 64, loop: [0x12, 0x3f] }), Buffer.alloc(64 * 2));
  assert.deepEqual(loop, { start: 14, end: 56 });
  assert.equal(xdDisc.sampleAt(2), 0);
  assert.equal(xdDisc.sampleAt(0x1f), 27);
});

test('an XD model is made Colosseum\'s: header, model, particles, motion slots and shiny filter where hsd-model.js reads them', () => {
  const count = 2, dat = Buffer.from('MODELDATA!'), gpt = Buffer.from('PARTICLES');
  const head = (0x84 + count * 0xd0 + 31) & ~31;
  const x = Buffer.alloc(head + ((gpt.length + 31) & ~31) + dat.length);
  x.writeUInt32BE(dat.length, 0);
  x.writeUInt32BE(gpt.length, 8);
  x.writeUInt32BE(count, 0x10);
  x.writeUInt32BE(0xfffffffe, 0x14);
  // sleep 8, wake 9, blink 7, and no fourth
  [[1, 8], [1, 9], [1, 7], [0, 0]].forEach(([on, animation], k) => { x[0x1c + k * 19] = on; x[0x1c + k * 19 + 18] = animation; });
  [0, 0, 2, 3].forEach((channel, i) => x.writeUInt32BE(channel, 0x70 + i * 4));
  x.set([0x82, 0x81, 0x80, 0x7f], 0x80);
  for (let i = 0; i < count; i++) {
    const at = 0x84 + i * 0xd0;
    x.writeUInt32BE(2, at + 4);   // two motions
    x.writeFloatBE(0.5, at + 0x10);
    x.writeUInt32BE(1, at + 0x8c);   // the first in use
    x.writeUInt32BE(i, at + 0x90);
    x.writeUInt32BE(0, at + 0x94);
  }
  gpt.copy(x, head);
  dat.copy(x, head + 32);
  const c = xdDisc.colosseumPkx(x);
  assert.deepEqual([c.readUInt32BE(0), c.readUInt32BE(4), c.readUInt32BE(8), c.readUInt32BE(0xc), c.readUInt32BE(0x10)], [dat.length, gpt.length, count, 0xfffffffe, 5]);
  assert.deepEqual([c.readInt32BE(0x18), c.readInt32BE(0x1c), c.readInt32BE(0x20)], [8, 9, 7]);
  assert.equal(c.toString('latin1', 0x40, 0x40 + dat.length), 'MODELDATA!');
  assert.equal(c.toString('latin1', 0x60, 0x60 + gpt.length), 'PARTICLES');
  const slots = 0x80;
  assert.equal(c.readUInt32BE(slots + 0x10), 30, 'half a second is 30 frames');
  assert.deepEqual([c.readUInt32BE(slots + 0x8c), c.readUInt32BE(slots + 0x94)], [0, 1], 'Colosseum marks a motion in use with 0');
  const shiny = slots + ((count * 0xd0 + 31) & ~31);
  assert.deepEqual([0, 1, 2, 3].map(i => c.readUInt32BE(shiny + i * 4)), [0, 0, 2, 3]);
  const word = c.readUInt32BE(shiny + 0x10);
  assert.deepEqual([word & 0xff, (word >> 8) & 0xff, (word >> 16) & 0xff], [0x80, 0x81, 0x82], 'red, green and blue as readHeader takes them');
});

test('song names: the ones known by name, the rest made readable', () => {
  // the title screen's music and the demo's opening are each other's names' songs, as the player corrected them
  assert.equal(xdDisc.songTitle('stm_bgm_title.fsys'), 'Demo Opening');
  assert.equal(xdDisc.songTitle('stm_bgm_open_roll.fsys'), 'Title Screen');
  assert.equal(xdDisc.songTitle('stm_bgm_darkside.fsys'), 'Pyrite Town');
  assert.equal(xdDisc.songTitle('stm_bgm_saint.fsys'), 'Relic Forest');
  assert.equal(xdDisc.songTitle('stm_bgm_ev_ore.fsys'), 'ONBS');
  assert.equal(xdDisc.songTitle('stm_bgm_tool_battle.fsys'), 'VS Selection Screen');
  assert.equal(xdDisc.songTitle('stm_bgm_chr_boss01.fsys'), 'Cipher Admin\'s Theme');
  assert.equal(xdDisc.songTitle('stm_bgm_chr_mecha2.fsys'), 'Master Greevil\'s Theme');
  assert.equal(xdDisc.songTitle('stm_bgm_chr_chiriru.fsys'), 'Kandee\'s Theme');
  assert.equal(xdDisc.songTitle('stm_me_me_win.fsys'), 'Win Battle');
  assert.equal(xdDisc.songTitle('stm_bgm_b_colosseum1.fsys'), 'Colosseum - 1st Round');
  assert.equal(xdDisc.songTitle('stm_bgm_b_paira.fsys'), 'Colosseum - 1st Round (Pyrite)');
  assert.equal(xdDisc.songTitle('stm_bgm_chr_mecha.fsys'), 'Mr. Verich\'s Theme');
  assert.equal(xdDisc.songTitle('stm_me_fanfare00.fsys'), 'VS Battle Fanfare 1');
});

test('a song\'s file name for the player\'s own music is the stream\'s, as the game reads it', () => {
  assert.equal(xdDisc.songFile('stm_bgm_pokecen.fsys'), 'pokecen');
  assert.equal(xdDisc.songFile('stm_bgm_open_roll.fsys'), 'open_roll');
  assert.equal(xdDisc.songFile('stm_bgm_B_colosseum1.fsys'), 'b_colosseum1');
  assert.equal(xdDisc.songFile('stm_me_me_win.fsys'), 'me_win');
  assert.equal(xdDisc.songFile('stm_me_fanfare00.fsys'), 'me_fanfare00');
  assert.equal(xdDisc.songFile('stm_me_agb_shinka.fsys'), 'me_agb_shinka');
});

// --- The real disc: XD_TEST_DISC=/path/to/GXXE01.iso npm test ---------------------------------------------------

const rom = process.env.XD_TEST_DISC;
const withDisc = { skip: rom && fs.existsSync(rom) ? false : 'set XD_TEST_DISC to your XD disc to run this' };

test('XD\'s Pokédex: every Pokémon, each with a model and a sprite, and how XD gives it', withDisc, () => {
  const pokedex = require('../src/pokedex');
  const shinies = new Map(), list = pokedex.readPokedex(rom, null, shinies), count = kind => list.filter(entry => entry.status.kind === kind).length;
  assert.deepEqual(list.map(entry => entry.national), Array.from({ length: 386 }, (_, i) => i + 1));
  assert.deepEqual(list.filter(entry => !entry.forms.length), []);
  assert.deepEqual(list.filter(entry => !entry.sprite), []);
  assert.deepEqual(list.filter(entry => !entry.spriteShiny || entry.spriteShiny === entry.sprite).map(entry => entry.national), []);   // body001_c
  assert.equal(shinies.size, 386);
  assert.equal(count('shadow'), 83);
  assert.equal(count('gift'), 8);
  assert.equal(count('wild'), 9);
  const find = national => list.find(entry => entry.national === national);
  assert.equal(find(133).status.note, 'Your partner from the very start of the game.');
  assert.deepEqual(find(133).evolutions, [135, 134, 136, 196, 197]);
  assert.deepEqual(find(133).evolutionWays.map(way => way.text).slice(3), ['High friendship, Sun Shard in the bag', 'High friendship, Moon Shard in the bag']);
  assert.equal(find(249).status.kind, 'shadow');
  assert.match(find(27).status.note, /Rock Poké Spot/);
  assert.equal(find(1).height, '2\'04"');
  assert.equal(find(1).weight, '15.2 lbs');
  assert.deepEqual(find(386).forms.map(form => form.label), ['Normal', 'Shiny', 'Attack', 'Defense', 'Speed', 'Shiny Attack', 'Shiny Defense', 'Shiny Speed']);
  // each form's shiny model (XD's rare Deoxys table has all four)
  assert.deepEqual(find(386).forms.map(form => form.id).slice(5), ['deoxys_atk_c', 'deoxys_def_c', 'deoxys_sp_c']);
  assert.equal(find(201).forms.length, 56);
  const eevee = pokedex.create().model(rom, 133, 'eievui');
  assert.ok(eevee.shapes.length > 0 && eevee.animations.length > 0);
  assert.deepEqual([eevee.sleep, eevee.wake, eevee.blink], [8, 9, 7]);
  assert.ok(eevee.motions.some(motion => motion.kind === 'idle'));
});

test('XD\'s cries stream from its disc, at 32 kHz', withDisc, () => {
  const cries = require('../src/pokemon-cries').create();
  const sound = cries.soundOf(rom, 133);
  assert.equal(sound, 595);
  assert.equal(cries.has(rom, sound), true);
  const wav = cries.wav(rom, sound), seconds = (wav.length - 44) / 2 / wav.readUInt32LE(24);
  assert.equal(wav.readUInt32LE(24), 32000);
  assert.ok(seconds > 0.5 && seconds < 3, `${seconds} s`);
  let loud = 0;
  for (let at = 44; at < wav.length; at += 2) loud = Math.max(loud, Math.abs(wav.readInt16LE(at)));
  assert.ok(loud > 4000, 'it makes a sound');
});

test('XD\'s Jukebox: its own sound test\'s songs, streamed', withDisc, () => {
  const { Disc } = require('../src/disc');
  const songs = require('../src/jukebox-songs'), render = require('../src/jukebox-render');
  const disc = new Disc(rom);
  try {
    const tracks = songs.read(disc);
    assert.ok(tracks.length > 80, `${tracks.length} songs`);
    assert.equal(new Set(tracks.map(track => track.id)).size, tracks.length);
    assert.ok(tracks.some(track => track.name === 'Title Screen'));
    const song = render.create(disc).render(1468);   // the Orre Colosseum, which loops
    assert.ok(song.rate > 31000 && song.rate <= 32000);
    assert.ok(song.loop && song.loop.start > 0 && song.loop.end > song.loop.start && song.loop.end <= song.left.length / song.rate);
    let smooth = 0, energy = 0;
    for (let i = 1; i < song.left.length; i++) { smooth += song.left[i] * song.left[i - 1]; energy += song.left[i] * song.left[i]; }
    assert.ok(smooth / energy > 0.9, 'music, not noise');
  } finally { disc.close(); }
});

test('a stream archive is found by the number gsfsys.toc gives it too: Agate Village\'s song is 0 in its own header', () => {
  // two archives' FSYS headers (their number at +8), and a toc naming them with its own numbers
  const fsysHead = number => { const head = Buffer.alloc(0x60); head.write('FSYS'); head.writeUInt32BE(number, 8); return head; };
  const names = ['stm_bgm_windycity', 'stm_bgm_saint'], strings = Buffer.from(`${names.join('\0')}\0`, 'latin1');
  const rows = Buffer.alloc(names.length * 16);
  rows.writeUInt32BE(0x925, 0); rows.writeUInt32BE(0x20, 4);
  rows.writeUInt32BE(0x926, 16); rows.writeUInt32BE(0x20 + names[0].length + 1, 20);
  const head = Buffer.alloc(0x20);
  head.write('GLLA'); head.writeUInt32BE(names.length, 8); head.writeUInt32BE(0x20 + strings.length, 0x10); head.writeUInt32BE(0x20, 0x14);
  const files = { 'stm_bgm_windycity.fsys': fsysHead(0), 'stm_bgm_saint.fsys': fsysHead(0x926), 'gsfsys.toc': Buffer.concat([head, strings, rows]) };
  const blob = Buffer.concat(Object.values(files)), places = new Map();
  let at = 0;
  for (const [name, data] of Object.entries(files)) { places.set(name, { offset: at, size: data.length }); at += data.length; }
  const disc = { files: places, read: (offset, size) => blob.subarray(offset, offset + size), file: name => files[name] };
  const found = xdDisc.archiveNames(disc, 'stm_');
  assert.equal(found.get(0x925), 'stm_bgm_windycity.fsys', 'by the toc\'s number, which the sound table\'s file row names');
  assert.equal(found.get(0x926), 'stm_bgm_saint.fsys');
  assert.equal(xdDisc.songTitle('stm_bgm_windycity.fsys'), 'Agate Village');
  assert.equal(xdDisc.songTitle('stm_bgm_country.fsys'), 'Realgam Tower');
  // a disc without a toc reads by the headers alone, as before
  const bare = { ...disc, files: new Map([...places].filter(([name]) => name !== 'gsfsys.toc')) };
  assert.deepEqual([...xdDisc.archiveNames(bare, 'stm_').keys()].sort(), [0, 0x926]);
});

test('XD\'s songs include Agate Village and Realgam Tower, whose archives only the toc numbers', { skip: process.env.COLO_TEST_XD_DISC && fs.existsSync(process.env.COLO_TEST_XD_DISC) ? false : 'set COLO_TEST_XD_DISC to your XD disc to run this' }, () => {
  const { Disc } = require('../src/disc');
  const disc = new Disc(process.env.COLO_TEST_XD_DISC);
  try {
    const songs = xdDisc.readSongs(disc);
    assert.deepEqual(songs.filter(song => ['windycity', 'country'].includes(song.file)).map(song => [song.sound, song.name]).sort(),
      [[1069, 'Agate Village'], [1073, 'Realgam Tower']]);
    const song = xdDisc.songRenderer(disc).render(1069, { most: 2 });
    assert.ok(song.left.some(value => Math.abs(value) > 0.01), 'Agate Village\'s song renders, not silence');
  } finally { disc.close?.(); }
});

test('XD pack rows keep the shared layout and leave the original data untouched', () => {
  const data = Buffer.alloc(0xa6400), at = xdDisc.TABLES.species.offset;
  data.writeUInt16BE(7, at + 8);
  data.writeUInt16BE(69, at + 10);
  data.writeUInt16BE(45, at + 0x8e);
  data.writeUInt16BE(33, at + 0xc6);
  data[at + 0xa6] = 16;
  data.writeUInt16BE(0x204, at + 0xa8);
  const row = xdDisc.packSpecies(data, 0);
  assert.equal(row.readUInt16BE(0x0a), 204);
  assert.equal(row.readUInt16BE(0x0c), 152);
  assert.equal(row.readUInt16BE(0x84), 45);
  assert.equal(row.readUInt16BE(0xbc), 33);
  assert.equal(row[0x9c], 2);
  assert.equal(row.readUInt16BE(0x9e), 0);
  assert.equal(data[at + 0xa6], 16);
  const move = xdDisc.TABLES.moves.offset + 357 * 0x38;
  data.writeUInt16BE(55, move + 0x18);
  assert.equal(xdDisc.packMove(data, 356).readUInt16BE(0x16), 55);
  assert.equal(data.readUInt16BE(move + 0x16), 0);
});

test('XD supplies team data and pack artwork without a Colosseum disc', withDisc, () => {
  const packs = require('../src/pokemon-packs'), tables = packs.readGameTables(rom);
  assert.equal(tables.species.length, 386);
  assert.equal(tables.tmMoves.get(264), 0);
  assert.equal(tables.tmMoves.size, 58);
  assert.equal(tables.moveNames.get(356), 'Shadow Rush');
  const battle = require('../src/battle-data').readBattleData(rom);
  assert.equal(battle.moves.length, 354);
  assert.ok(battle.items.some(item => item.id === 200 && item.name === 'Leftovers'));
  assert.equal(battle.species[1].abilities[0].name, 'Overgrow');
  const looks = require('../src/pokedex').discLooks(rom, 1);
  assert.ok(looks.model.length);
  assert.equal(packs.decodePng(looks.body).width, 64);
  assert.equal(packs.decodePng(looks.face).width, 42);
  assert.notDeepEqual(looks.face, looks.faceShiny);
  assert.equal(packs.spriteFile('face', tables.headers.face, looks.face, looks.faceShiny).readUInt16BE(2), 84);
});
