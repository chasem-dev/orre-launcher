'use strict';
// Custom soundtrack: the player's own music files, each played by the game in place of one of its songs (the port's host/music.c).
// Each game has its folder, <userData>/mods/music/<game>, which the game is given as COLO_SOUNDTRACK. A file there is named for
// the song it replaces, as the disc names it (a track's `file`, jukebox-songs.js and xd-disc.js): Colosseum's song file without
// "_song" (battle2_song is battle2.ogg), XD's stream without "stm_bgm_" or its jingles' doubled "me_" (stm_me_me_win.fsys is
// me_win.mp3). The game reads Ogg Vorbis, MP3, FLAC and WAV, and a name in any case.
const fs = require('node:fs');
const path = require('node:path');

const EXTENSIONS = ['.ogg', '.mp3', '.flac', '.wav'];

function directory(userData, game) { return path.join(userData, 'mods', 'music', game); }

// A file's song: its name, lowered, without its extension; null for a file the game doesn't read.
function stemOf(name) {
  const extension = path.extname(String(name)).toLowerCase();
  if (!EXTENSIONS.includes(extension) || String(name).startsWith('.')) return null;
  return path.basename(String(name), path.extname(String(name))).toLowerCase();
}

// The songs replaced in a folder: song -> its file's name. The game takes the first of two files for one song by name, so this does too.
function list(folder) {
  let names = [];
  try { names = fs.readdirSync(folder, { withFileTypes: true }).filter(entry => entry.isFile()).map(entry => entry.name); } catch (_) { /* none yet */ }
  const songs = new Map();
  for (const name of names.sort()) {
    const stem = stemOf(name);
    if (stem && !songs.has(stem)) songs.set(stem, name);
  }
  return songs;
}

// A song's name as a file's stem, checked: the disc's own names are letters, digits and underscores.
function checkStem(stem) {
  if (typeof stem !== 'string' || !/^[a-z0-9_]+$/i.test(stem)) throw new Error('That song cannot be replaced.');
  return stem.toLowerCase();
}

// The files that play for a song (any of its spellings and extensions).
function filesFor(folder, stem) {
  let names = [];
  try { names = fs.readdirSync(folder); } catch (_) { /* none yet */ }
  return names.filter(name => stemOf(name) === stem);
}

// Copy `source` to play in place of `stem`: the song's file, with the source's extension, in place of any it had.
// removeOld(file) takes an old one away (the launcher's: to the trash). The file's new name.
async function install(folder, stem, source, removeOld = file => fs.promises.rm(file, { force: true })) {
  stem = checkStem(stem);
  const extension = path.extname(String(source)).toLowerCase();
  if (!EXTENSIONS.includes(extension)) throw new Error('The game plays Ogg Vorbis (.ogg), MP3, FLAC and WAV files.');
  const stat = fs.statSync(source);
  if (!stat.isFile()) throw new Error('That is not a file.');
  fs.mkdirSync(folder, { recursive: true });
  const name = `${stem}${extension}`, target = path.join(folder, name), temporary = `${target}.tmp`;
  // copied beside it first, so that a copy that fails leaves the song as it was
  await fs.promises.copyFile(source, temporary);
  try {
    for (const old of filesFor(folder, stem)) await removeOld(path.join(folder, old));
    await fs.promises.rename(temporary, target);
  } catch (error) {
    await fs.promises.rm(temporary, { force: true });
    throw error;
  }
  return name;
}

// Have the game play its own song for `stem` again; how many files were taken away.
async function remove(folder, stem, removeOld = file => fs.promises.rm(file, { force: true })) {
  stem = checkStem(stem);
  const old = filesFor(folder, stem);
  for (const name of old) await removeOld(path.join(folder, name));
  return old.length;
}

// What a file says about playing it, as the game reads it (the port's host/musicdecode.c), for the Jukebox to play it the same way:
// { rate, loop: { start, end } | null (samples at that rate; end null: the file's end), gain (ReplayGain in dB) | null }. A loop is
// an Ogg or FLAC comment LOOPSTART with LOOPLENGTH or LOOPEND, or a WAV's smpl chunk (its first loop); ReplayGain is
// REPLAYGAIN_TRACK_GAIN, in an Ogg or FLAC comment or an MP3's ID3v2 TXXX frame. Whatever can't be read is left out.
function tags(data, name) {
  const found = { rate: 0, start: null, length: null, end: null, gain: null };
  try {
    const extension = path.extname(String(name)).toLowerCase();
    if (extension === '.ogg') oggTags(data, found);
    else if (extension === '.flac') flacTags(data, found);
    else if (extension === '.wav') wavTags(data, found);
    else if (extension === '.mp3') mp3Tags(data, found);
  } catch (_) { /* a file cut short: what was read */ }
  const { rate, start, length, end, gain } = found;
  const stop = start === null ? null : length !== null ? start + length : end;
  const loop = start !== null && (stop === null || stop > start) ? { start, end: stop } : null;
  return { rate, loop, gain };
}

// Why the game can't play a file (host/musicdecode.c, host/music.c), or null if it can. The game goes by a file's name: an .ogg must be Ogg Vorbis
// (stb_vorbis; Opus isn't), a .flac FLAC, a .wav RIFF WAVE, and an .mp3 an MP3 rather than one of the others renamed. Under 8 kHz, it plays its own song.
// The Jukebox would play more of them (Chromium goes by what a file holds), so it asks this first, to play only what the game would.
const LOWEST_RATE = 8000;
function unplayable(data, name, rate) {
  const extension = path.extname(String(name)).toLowerCase(), starts = text => data.toString('latin1', 0, text.length) === text;
  const other = starts('OggS') || starts('fLaC') || (starts('RIFF') && data.toString('latin1', 8, 12) === 'WAVE');
  if (extension === '.ogg' && !(starts('OggS') && rate > 0)) return 'it isn\'t Ogg Vorbis';
  if (extension === '.flac' && !starts('fLaC')) return 'it isn\'t FLAC';
  if (extension === '.wav' && !(starts('RIFF') && data.toString('latin1', 8, 12) === 'WAVE')) return 'it isn\'t a WAV file';
  if (extension === '.mp3' && other) return 'it isn\'t an MP3';
  if (rate > 0 && rate < LOWEST_RATE) return `its rate (${rate} Hz) is under ${LOWEST_RATE} Hz`;
  return null;
}

// "-7.23 dB", as the game takes it: a number from -60 to 30
function gainOf(text) {
  const value = parseFloat(String(text).trim());
  return Number.isFinite(value) && value > -60 && value < 30 ? value : null;
}
// One comment, NAME=value, any case
function comment(text, found) {
  const at = text.indexOf('='), key = text.slice(0, at).toLowerCase(), value = text.slice(at + 1);
  if (at < 0) return;
  if (key === 'replaygain_track_gain') { const gain = gainOf(value); if (gain !== null) found.gain = gain; return; }
  const field = { loopstart: 'start', looplength: 'length', loopend: 'end' }[key], digits = /^\d+/.exec(value);
  if (field && digits) found[field] = Number(digits[0]);
}
// A Vorbis comment block (Ogg's, after its "\x03vorbis", and FLAC's): vendor, then count comments, each with its length first
function comments(data, at, found) {
  at += 4 + data.readUInt32LE(at);
  const count = data.readUInt32LE(at);
  at += 4;
  for (let i = 0; i < count && at + 4 <= data.length; i++) {
    const length = data.readUInt32LE(at);
    comment(data.toString('utf8', at + 4, Math.min(data.length, at + 4 + length)), found);
    at += 4 + length;
  }
}
// An Ogg Vorbis file's first two packets, put together from its pages: the identification header (its rate) and the comments
function oggTags(data, found) {
  const packets = [];
  let packet = [];
  for (let at = 0; packets.length < 2 && at + 27 <= data.length && data.toString('latin1', at, at + 4) === 'OggS';) {
    const segments = data[at + 26], table = at + 27;
    let body = table + segments;
    for (let i = 0; i < segments && packets.length < 2; i++) {
      const size = data[table + i];
      packet.push(data.subarray(body, body + size));
      body += size;
      if (size < 255) { packets.push(Buffer.concat(packet)); packet = []; }
    }
    at = table + segments + Array.from(data.subarray(table, table + segments)).reduce((sum, size) => sum + size, 0);
  }
  const [identification, said] = packets;
  if (identification?.toString('latin1', 0, 7) === '\x01vorbis') found.rate = identification.readUInt32LE(12);
  if (said?.toString('latin1', 0, 7) === '\x03vorbis') comments(said, 7, found);
}
// A FLAC file's metadata blocks: STREAMINFO (its rate, 20 bits) and VORBIS_COMMENT
function flacTags(data, found) {
  if (data.toString('latin1', 0, 4) !== 'fLaC') return;
  for (let at = 4, last = false; !last && at + 4 <= data.length;) {
    const type = data[at] & 0x7f, size = data.readUIntBE(at + 1, 3), body = at + 4;
    last = Boolean(data[at] & 0x80);
    if (type === 0) found.rate = (data[body + 10] << 12 | data[body + 11] << 4 | data[body + 12] >> 4) >>> 0;
    if (type === 4) comments(data.subarray(body, body + size), 0, found);
    at = body + size;
  }
}
// A WAV file's chunks: fmt (its rate) and smpl (its first loop, in samples; the chunk's end is its last sample)
function wavTags(data, found) {
  if (data.toString('latin1', 0, 4) !== 'RIFF' || data.toString('latin1', 8, 12) !== 'WAVE') return;
  for (let at = 12; at + 8 <= data.length;) {
    const id = data.toString('latin1', at, at + 4), size = data.readUInt32LE(at + 4), body = at + 8;
    if (id === 'fmt ') found.rate = data.readUInt32LE(body + 4);
    if (id === 'smpl' && size >= 60 && data.readUInt32LE(body + 28) > 0) {
      found.start = data.readUInt32LE(body + 36 + 8);
      found.end = data.readUInt32LE(body + 36 + 12) + 1;
    }
    at = body + size + (size & 1);
  }
}
// An MP3's ID3v2 tag: a TXXX frame REPLAYGAIN_TRACK_GAIN (its name, a 0, then the value). Only the file's first 8 KB are looked in, as the game
// reads them (host/musicdecode.c): a frame past those, after a large picture, say, is not heard by the game, so it is not here either.
const MP3_READ = 8192;
function mp3Tags(data, found) {
  if (data.toString('latin1', 0, 3) !== 'ID3') return;
  const size = (data[6] & 0x7f) << 21 | (data[7] & 0x7f) << 14 | (data[8] & 0x7f) << 7 | (data[9] & 0x7f);
  const tag = data.subarray(10, Math.min(10 + size, MP3_READ)), lower = tag.toString('latin1').toLowerCase(), name = 'replaygain_track_gain\0';
  const at = lower.indexOf(name);
  if (at < 0) return;
  const value = at + name.length, stop = tag.indexOf(0, value);
  const gain = gainOf(tag.toString('latin1', value, stop < 0 ? tag.length : stop));
  if (gain !== null) found.gain = gain;
}

// What the game is given: its folder.
function environment(folder) { return { COLO_SOUNDTRACK: folder }; }

module.exports = { EXTENSIONS, directory, stemOf, list, install, remove, environment, tags, unplayable };
