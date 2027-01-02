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
// (stb_vorbis; Opus isn't), a .flac FLAC (dr_flac: on its own or in Ogg, ID3 tags before it skipped), a .wav any of what dr_wav opens (wavKind),
// and an .mp3 an MP3 rather than one of the others renamed. Under 8 kHz, it plays its own song.
// The Jukebox would play more of them (Chromium goes by what a file holds), so it asks this first, to play only what the game would.
const LOWEST_RATE = 8000;
function unplayable(data, name, rate) {
  const extension = path.extname(String(name)).toLowerCase(), at = afterId3(data), ogg = says(data, at, 'OggS'), flac = says(data, at, 'fLaC');
  if (extension === '.ogg' && !(says(data, 0, 'OggS') && rate > 0)) return 'it isn\'t Ogg Vorbis';
  if (extension === '.flac' && !flac && !(ogg && isOggFlac(oggPackets(data, at, 1)[0]))) return 'it isn\'t FLAC';
  if (extension === '.wav' && !wavKind(data)) return 'it isn\'t a WAV file';
  if (extension === '.mp3' && (ogg || flac || wavKind(data))) return 'it isn\'t an MP3';
  if (rate > 0 && rate < LOWEST_RATE) return `its rate (${rate} Hz) is under ${LOWEST_RATE} Hz`;
  return null;
}

// How long a file plays, in seconds, from what its headers say and without decoding it, or null if that can't be told: FLAC's STREAMINFO, a WAV's
// data chunk, an Ogg file's last page, and an MP3's frames, counted. The page decodes a file whole, so the Jukebox asks this before giving it one.
function seconds(data, name) {
  try {
    const extension = path.extname(String(name)).toLowerCase(), found = {};
    if (extension === '.mp3') return mp3Seconds(data);
    if (extension === '.ogg') { oggTags(data, found); return found.rate ? oggSamples(data) / found.rate : null; }
    if (extension === '.flac') flacTags(data, found);
    if (extension === '.wav') wavTags(data, found);
    return found.rate && found.samples ? found.samples / found.rate : null;
  } catch (_) { return null; }   // (a file cut short)
}

// The file as the page can decode it. Chromium reads neither Wave64 nor AIFF, and takes a RIFX file's samples in the wrong byte order (it plays
// as loud noise), so those are put in a plain WAV; a FLAC file goes without the ID3 tags before it. Any other is given as it is.
function forPage(data, name) {
  const extension = path.extname(String(name)).toLowerCase();
  if (extension === '.flac') return data.subarray(afterId3(data));
  const kind = extension === '.wav' ? wavKind(data) : null;
  if (kind !== 'RIFX' && kind !== 'W64' && kind !== 'AIFF') return data;
  const { format, sound } = wavParts(data);
  if (!format || !sound) throw new Error('it has no sound in it');
  const { tag, channels, rate, bits, big, signed8 } = format, bytes = Math.ceil(bits / 8), frame = bytes * channels;
  // PCM, float, A-law and mu-law: a sample at a time, so that its bytes can be turned round. (ADPCM is in blocks, with a header of its own)
  if (![1, 3, 6, 7].includes(tag) || !frame) throw new Error('its kind of WAV can\'t be read by the Jukebox');
  const samples = Buffer.from(sound.subarray(0, sound.length - sound.length % frame));
  if (big && bytes === 2) samples.swap16();
  else if (big && bytes === 4) samples.swap32();
  else if (big && bytes === 8) samples.swap64();
  else if (big && bytes === 3) for (let i = 0; i < samples.length; i += 3) { const first = samples[i]; samples[i] = samples[i + 2]; samples[i + 2] = first; }
  if (signed8 && bytes === 1) for (let i = 0; i < samples.length; i++) samples[i] ^= 0x80;   // (a WAV's 8-bit samples are unsigned, AIFF's signed)
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'latin1'); header.writeUInt32LE(36 + samples.length, 4); header.write('WAVEfmt ', 8, 'latin1'); header.writeUInt32LE(16, 16);
  header.writeUInt16LE(tag, 20); header.writeUInt16LE(channels, 22); header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * frame, 28);
  header.writeUInt16LE(frame, 32); header.writeUInt16LE(bytes * 8, 34); header.write('data', 36, 'latin1'); header.writeUInt32LE(samples.length, 40);
  return Buffer.concat([header, samples]);
}

const says = (data, at, text) => data.toString('latin1', at, at + text.length) === text;
// Where a file starts after the ID3v2 tags before it: each a 10-byte header with its size in four 7-bit bytes, and a footer if its flags say so
function afterId3(data) {
  let at = 0;
  while (at + 10 <= data.length && says(data, at, 'ID3')) {
    at += 10 + (data[at + 5] & 0x10 ? 10 : 0) + ((data[at + 6] & 0x7f) << 21 | (data[at + 7] & 0x7f) << 14 | (data[at + 8] & 0x7f) << 7 | (data[at + 9] & 0x7f));
  }
  return at;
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
// An Ogg file's pages, from `at`: { granule (its last sample's number, -1n for none), serial, table, segments, body, next }
function* oggPages(data, at = 0) {
  while (at + 27 <= data.length && says(data, at, 'OggS')) {
    const segments = data[at + 26], table = at + 27, body = table + segments;
    let next = body;
    for (let i = 0; i < segments; i++) next += data[table + i] || 0;
    yield { granule: data.readBigInt64LE(at + 6), serial: data.readUInt32LE(at + 14), table, segments, body, next };
    at = next;
  }
}
// Its first `most` packets, put together from its pages; `last` says a packet is the last one wanted
function oggPackets(data, at, most, last = () => false) {
  const packets = [];
  let packet = [];
  for (const page of oggPages(data, at)) {
    let body = page.body;
    for (let i = 0; i < page.segments; i++) {
      const size = data[page.table + i];
      packet.push(data.subarray(body, body + size));
      body += size;
      if (size === 255) continue;
      packets.push(Buffer.concat(packet));
      packet = [];
      if (packets.length === most || last(packets.at(-1), packets.length)) return packets;
    }
  }
  return packets;
}
// How many samples its pages come to: the last number of each stream in it, one after another
function oggSamples(data) {
  const ends = new Map();
  for (const { serial, granule } of oggPages(data)) if (granule > (ends.get(serial) ?? 0n)) ends.set(serial, granule);
  return Number([...ends.values()].reduce((sum, end) => sum + end, 0n));
}
// An Ogg Vorbis file's first two packets: the identification header (its rate) and the comments
function oggTags(data, found) {
  const [identification, said] = oggPackets(data, 0, 2);
  if (identification?.toString('latin1', 0, 7) === '\x01vorbis') found.rate = identification.readUInt32LE(12);
  if (said?.toString('latin1', 0, 7) === '\x03vorbis') comments(said, 7, found);
}
// A FLAC metadata block, its 4-byte header first: STREAMINFO (its rate, 20 bits, and its samples, 36 bits) and VORBIS_COMMENT
function flacBlock(block, found) {
  const type = block[0] & 0x7f, body = block.subarray(4, 4 + block.readUIntBE(1, 3));
  if (type === 0) {
    found.rate = (body[10] << 12 | body[11] << 4 | body[12] >> 4) >>> 0;
    found.samples = (body[13] & 15) * 2 ** 32 + body.readUInt32BE(14);
  }
  if (type === 4) comments(body, 0, found);
}
// A FLAC file's metadata blocks, or a FLAC in Ogg's: there the first packet is a 9-byte header, "fLaC" and STREAMINFO, and each other block a packet
const isOggFlac = packet => Boolean(packet) && says(packet, 0, '\x7fFLAC') && says(packet, 9, 'fLaC');
function flacTags(data, found) {
  let at = afterId3(data);
  if (says(data, at, 'OggS')) {
    const packets = oggPackets(data, at, 128, (packet, count) => Boolean(packet[count === 1 ? 13 : 0] & 0x80) || (count === 1 && !isOggFlac(packet)));
    if (isOggFlac(packets[0])) packets.forEach((packet, i) => flacBlock(i ? packet : packet.subarray(13), found));
    return;
  }
  if (!says(data, at, 'fLaC')) return;
  at += 4;
  for (let last = false; !last && at + 4 <= data.length;) {
    last = Boolean(data[at] & 0x80);
    flacBlock(data.subarray(at), found);
    at += 4 + data.readUIntBE(at + 1, 3);
  }
}
// Which of the files dr_wav opens as a WAV this is, or null: RIFF, RIFX (its numbers and samples big-endian), RF64 and Wave64 (for sizes past 4 GB;
// Wave64 names its chunks by GUIDs that start with their four letters), and AIFF (AIFC too)
const W64_RIFF = Buffer.from('726966662e91cf11a5d628db04c10000', 'hex'), W64_WAVE = Buffer.from('77617665f3acd3118cd100c04f8edb8a', 'hex');
function wavKind(data) {
  if (data.length < 12) return null;
  for (const kind of ['RIFF', 'RIFX', 'RF64']) if (says(data, 0, kind)) return says(data, 8, 'WAVE') ? kind : null;
  if (says(data, 0, 'FORM')) return says(data, 8, 'AIFF') || says(data, 8, 'AIFC') ? 'AIFF' : null;
  return data.subarray(0, 16).equals(W64_RIFF) && data.subarray(24, 40).equals(W64_WAVE) ? 'W64' : null;
}
// AIFF's rate: an 80-bit float, always a whole number of samples here
const extended = (data, at) => Math.round(Number(data.readBigUInt64BE(at + 2)) * 2 ** ((data.readUInt16BE(at) & 0x7fff) - 16383 - 63));
// AIFC's kinds that dr_wav takes: their WAV format tag, and whether their samples are big-endian and their bytes signed
const AIFC = { NONE: [1, true, true], 'raw ': [1, true, false], sowt: [1, false, true], fl32: [3, true, false], fl64: [3, true, false], alaw: [6, false, false],
  ulaw: [7, false, false] };
// A WAV's parts: { format: { tag, channels, rate, bits, align, average, big, signed8 }, sound: its data chunk, sampler: its smpl chunk }
function wavParts(data) {
  const kind = wavKind(data), parts = { format: null, sound: null, sampler: null };
  if (!kind) return parts;
  const w64 = kind === 'W64', aiff = kind === 'AIFF', big = aiff || kind === 'RIFX', head = w64 ? 24 : 8;
  const u16 = at => (big ? data.readUInt16BE(at) : data.readUInt16LE(at)), u32 = at => (big ? data.readUInt32BE(at) : data.readUInt32LE(at));
  let long = null;   // (RF64's data size, in its ds64 chunk)
  for (let at = w64 ? 40 : 12; at + head <= data.length;) {
    const id = data.toString('latin1', at, at + 4), body = at + head;
    let size = w64 ? Number(data.readBigUInt64LE(at + 16)) - 24 : u32(at + 4);
    if (size < 0) break;
    if (kind === 'RF64' && id === 'ds64') long = Number(data.readBigUInt64LE(body + 8));
    const placeholder = kind === 'RF64' && id === 'data' && size === 0xffffffff;
    if (placeholder && long !== null) size = long;
    if (id === 'fmt ' && !aiff) {
      let tag = u16(body);
      if (tag === 0xfffe && size >= 26) tag = u16(body + 24);   // (WAVE_FORMAT_EXTENSIBLE: the kind is the start of its GUID)
      parts.format = { tag, channels: u16(body + 2), rate: u32(body + 4), average: u32(body + 8), align: u16(body + 12), bits: u16(body + 14), big, signed8: false };
    }
    if (id === 'COMM' && aiff) {
      const channels = u16(body), bits = u16(body + 6), rate = extended(data, body + 8), named = says(data, 8, 'AIFC') ? data.toString('latin1', body + 18, body + 22) : 'NONE';
      const known = AIFC[named] || AIFC[named.toLowerCase()], [tag, bigEndian, signed8] = known || [0, true, false], width = tag === 6 || tag === 7 ? 8 : bits;
      const align = Math.ceil(width / 8) * channels;
      parts.format = { tag, channels, rate, average: align * rate, align, bits: width, big: bigEndian, signed8 };
    }
    if (id === 'data' && !aiff) parts.sound = data.subarray(body, body + size);
    if (id === 'SSND' && aiff) parts.sound = data.subarray(body + 8 + u32(body), body + size);
    if (id === 'smpl' && (kind === 'RIFF' || kind === 'RF64')) parts.sampler = data.subarray(body, body + size);   // (dr_wav looks for it in no other)
    if (placeholder) break;   // (dr_wav skips on by the placeholder, past the file's end, so it sees nothing after the sound)
    at = body + size + (w64 ? -size & 7 : size & 1);
  }
  return parts;
}
// A WAV file's rate, its samples and its first loop, in samples (the chunk's end is its last sample): as dr_wav does, only from a smpl
// chunk whose size fits its count of loops.
function wavTags(data, found) {
  const { format, sound, sampler } = wavParts(data);
  if (format) found.rate = format.rate;
  if (format && sound) found.samples = [1, 3, 6, 7].includes(format.tag) ? sound.length / format.align : sound.length / format.average * format.rate;
  if (sampler?.length >= 60 && sampler.readUInt32LE(28) === Math.floor((sampler.length - 36) / 24)) {
    found.start = sampler.readUInt32LE(36 + 8);
    found.end = sampler.readUInt32LE(36 + 12) + 1;
  }
}
// How long an MP3 plays: its frames, each found where the one before it ends, or null if there are none. A frame's header is 11 set bits, then its
// version, layer, bitrate and rate.
const MP3_RATES = [[11025, 12000, 8000], null, [22050, 24000, 16000], [44100, 48000, 32000]];   // by version: 2.5, -, 2, 1
const MP3_BITRATES = {   // kbit/s, by whether it is version 1, then by layer
  true: { 1: [32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], 2: [32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
    3: [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] },
  false: { 1: [32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256], 2: [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
    3: [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] }
};
function mp3Frame(data, at) {
  if (at + 4 > data.length || data[at] !== 0xff || (data[at + 1] & 0xe0) !== 0xe0) return null;
  const version = data[at + 1] >> 3 & 3, layer = 4 - (data[at + 1] >> 1 & 3), one = version === 3;
  const rate = MP3_RATES[version]?.[data[at + 2] >> 2 & 3], bitrate = layer < 4 ? MP3_BITRATES[one][layer][(data[at + 2] >> 4) - 1] : 0;
  if (!rate || !bitrate) return null;
  const samples = layer === 1 ? 384 : layer === 3 && !one ? 576 : 1152, padding = data[at + 2] >> 1 & 1;
  const size = layer === 1 ? (Math.floor(12000 * bitrate / rate) + padding) * 4 : Math.floor(samples / 8 * 1000 * bitrate / rate) + padding;
  return { size, seconds: samples / rate };
}
function mp3Seconds(data) {
  let total = 0, inStep = false;
  for (let at = afterId3(data); at >= 0 && at + 4 <= data.length;) {
    const frame = mp3Frame(data, at);
    // (out of step, a header counts only if another follows its frame, or the file ends there: sound can look like one)
    if (frame && (inStep || at + frame.size >= data.length || mp3Frame(data, at + frame.size))) { total += frame.seconds; at += frame.size; inStep = true; }
    else { inStep = false; at = data.indexOf(0xff, at + 1); }
  }
  return total || null;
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

module.exports = { EXTENSIONS, directory, stemOf, list, install, remove, environment, tags, seconds, forPage, unplayable };
