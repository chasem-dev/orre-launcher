'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const soundtrack = require('../src/soundtrack');

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'soundtrack-'));

test('each game has its own folder, which the game is given', () => {
  assert.equal(soundtrack.directory('/data', 'xd'), path.join('/data', 'mods', 'music', 'xd'));
  assert.deepEqual(soundtrack.environment('/data/mods/music/colosseum'), { COLO_SOUNDTRACK: '/data/mods/music/colosseum' });
});

test('a file\'s song is its name, lowered, for the kinds of file the game plays', () => {
  assert.equal(soundtrack.stemOf('Battle2.OGG'), 'battle2');
  assert.equal(soundtrack.stemOf('me_win.flac'), 'me_win');
  assert.equal(soundtrack.stemOf('title.m4a'), null);
  assert.equal(soundtrack.stemOf('title.mp3.tmp'), null);
  assert.equal(soundtrack.stemOf('.title.mp3'), null);
});

test('the folder lists each song once, by the file the game takes (the first by name)', () => {
  const folder = scratch();
  for (const name of ['title.wav', 'title.mp3', 'pokecen.ogg', 'notes.txt']) fs.writeFileSync(path.join(folder, name), 'x');
  assert.deepEqual([...soundtrack.list(folder)], [['pokecen', 'pokecen.ogg'], ['title', 'title.mp3']]);
  assert.deepEqual([...soundtrack.list(path.join(folder, 'none'))], []);
});

test('a file chosen for a song is copied under the song\'s name, in place of the one it had', async () => {
  const folder = path.join(scratch(), 'music'), source = path.join(scratch(), 'My Song.FLAC');
  fs.writeFileSync(source, 'new');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'Title.mp3'), 'old');
  fs.writeFileSync(path.join(folder, 'pokecen.ogg'), 'other');
  const removed = [];
  const name = await soundtrack.install(folder, 'title', source, async file => { removed.push(path.basename(file)); fs.rmSync(file); });
  assert.equal(name, 'title.flac');
  assert.deepEqual(removed, ['Title.mp3']);
  assert.equal(fs.readFileSync(path.join(folder, 'title.flac'), 'utf8'), 'new');
  assert.deepEqual(fs.readdirSync(folder).sort(), ['pokecen.ogg', 'title.flac']);
  assert.ok(fs.existsSync(source));   // the player's own file stays where it was
});

test('only music the game plays, for a song\'s own name', async () => {
  const folder = scratch(), wrong = path.join(scratch(), 'song.m4a');
  fs.writeFileSync(wrong, 'x');
  await assert.rejects(soundtrack.install(folder, 'title', wrong), /Ogg Vorbis/);
  await assert.rejects(soundtrack.install(folder, '../title', wrong), /cannot be replaced/);
  await assert.rejects(soundtrack.remove(folder, 'a/b'), /cannot be replaced/);
});

test('taking a song\'s file away gives the game its own song back', async () => {
  const folder = scratch();
  fs.writeFileSync(path.join(folder, 'title.mp3'), 'x');
  fs.writeFileSync(path.join(folder, 'TITLE.wav'), 'x');
  fs.writeFileSync(path.join(folder, 'pokecen.ogg'), 'x');
  assert.equal(await soundtrack.remove(folder, 'title'), 2);
  assert.deepEqual(fs.readdirSync(folder), ['pokecen.ogg']);
  assert.equal(await soundtrack.remove(folder, 'title'), 0);
});

// Files built here as the game reads them (the port's host/musicdecode.c): their loop, rate and ReplayGain
const u32 = value => { const b = Buffer.alloc(4); b.writeUInt32LE(value); return b; };
const vorbisComments = list => Buffer.concat([u32(4), Buffer.from('test'), u32(list.length), ...list.flatMap(text => [u32(Buffer.byteLength(text)), Buffer.from(text)])]);

test('a WAV\'s loop is its smpl chunk\'s first, to the sample after its last', () => {
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(1, 0); fmt.writeUInt16LE(2, 2); fmt.writeUInt32LE(48000, 4);
  const smpl = Buffer.alloc(60);
  smpl.writeUInt32LE(1, 28); smpl.writeUInt32LE(1000, 44); smpl.writeUInt32LE(4999, 48);
  const chunks = Buffer.concat([Buffer.from('fmt '), u32(16), fmt, Buffer.from('smpl'), u32(60), smpl, Buffer.from('data'), u32(4), Buffer.alloc(4)]);
  const wav = Buffer.concat([Buffer.from('RIFF'), u32(4 + chunks.length), Buffer.from('WAVE'), chunks]);
  assert.deepEqual(soundtrack.tags(wav, 'title.WAV'), { rate: 48000, loop: { start: 1000, end: 5000 }, gain: null });
});

test('a FLAC\'s loop and ReplayGain are its comments, in any case, and its rate its STREAMINFO\'s', () => {
  const info = Buffer.alloc(34);
  info.writeUIntBE(44100 << 4, 10, 3);
  const said = vorbisComments(['loopstart=100', 'LoopLength=900', 'REPLAYGAIN_TRACK_GAIN=-6.02 dB', 'TITLE=x']);
  const block = (type, body, last) => Buffer.concat([Buffer.from([type | (last ? 0x80 : 0)]), Buffer.from([body.length >> 16, body.length >> 8 & 255, body.length & 255]), body]);
  const flac = Buffer.concat([Buffer.from('fLaC'), block(0, info), block(4, said, true)]);
  assert.deepEqual(soundtrack.tags(flac, 'title.flac'), { rate: 44100, loop: { start: 100, end: 1000 }, gain: -6.02 });
});

test('an Ogg\'s comments are read across its pages, and LOOPEND ends a loop too', () => {
  const identification = Buffer.concat([Buffer.from('\x01vorbis', 'latin1'), Buffer.alloc(4), Buffer.from([2]), u32(32000), Buffer.alloc(13)]);
  const said = Buffer.concat([Buffer.from('\x03vorbis', 'latin1'), vorbisComments(['x='.padEnd(400, 'y'), 'LOOPSTART=10', 'LOOPEND=20'])]);
  // a page per packet's piece, with its lacing: the comments split over two pages
  const page = (pieces, ended) => {
    const lacing = pieces.flatMap((piece, i) => {
      const sizes = Array(Math.floor(piece.length / 255)).fill(255);
      return [...sizes, ...(i < pieces.length - 1 || ended ? [piece.length % 255] : [])];
    });
    return Buffer.concat([Buffer.from('OggS'), Buffer.alloc(22), Buffer.from([lacing.length]), Buffer.from(lacing), ...pieces]);
  };
  const ogg = Buffer.concat([page([identification], true), page([said.subarray(0, 255)], false), page([said.subarray(255)], true)]);
  assert.deepEqual(soundtrack.tags(ogg, 'title.ogg'), { rate: 32000, loop: { start: 10, end: 20 }, gain: null });
});

test('an MP3\'s ReplayGain is its ID3v2 TXXX frame; a loop it doesn\'t have, nor a file cut short', () => {
  const frame = Buffer.concat([Buffer.from([0]), Buffer.from('replaygain_track_gain\0+2.50 dB\0', 'latin1')]);
  const body = Buffer.concat([Buffer.from('TXXX'), Buffer.from([0, 0, 0, frame.length, 0, 0]), frame]);
  const mp3 = Buffer.concat([Buffer.from('ID3'), Buffer.from([3, 0, 0, 0, 0, 0, body.length]), body, Buffer.alloc(16)]);
  assert.deepEqual(soundtrack.tags(mp3, 'title.mp3'), { rate: 0, loop: null, gain: 2.5 });
  // after a picture that takes it past the first 8 KB the game reads, the game doesn't hear it: nor does the Jukebox
  const picture = Buffer.concat([Buffer.from('APIC'), Buffer.from([0, 0, 0x27, 0x10, 0, 0]), Buffer.alloc(10000)]);
  const late = Buffer.concat([picture, body]), syncsafe = n => [n >> 21 & 127, n >> 14 & 127, n >> 7 & 127, n & 127];
  const tagged = Buffer.concat([Buffer.from('ID3'), Buffer.from([3, 0, 0, ...syncsafe(late.length)]), late, Buffer.alloc(16)]);
  assert.equal(soundtrack.tags(tagged, 'title.mp3').gain, null);
  const early = Buffer.concat([body, picture]);
  assert.equal(soundtrack.tags(Buffer.concat([Buffer.from('ID3'), Buffer.from([3, 0, 0, ...syncsafe(early.length)]), early]), 'title.mp3').gain, 2.5);
  assert.deepEqual(soundtrack.tags(Buffer.from('fLaC\x00\x00'), 'title.flac'), { rate: 0, loop: null, gain: null });
  assert.deepEqual(soundtrack.tags(Buffer.alloc(0), 'title.ogg'), { rate: 0, loop: null, gain: null });
});

test('a file the game can\'t play is told apart as the game tells it: by its name, then its rate', () => {
  const vorbis = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(60)]);
  assert.equal(soundtrack.unplayable(vorbis, 'title.ogg', 44100), null);
  assert.match(soundtrack.unplayable(vorbis, 'title.ogg', 0), /Ogg Vorbis/);   // (Opus: no Vorbis header, so no rate)
  assert.match(soundtrack.unplayable(Buffer.from('ID3\x03\x00'), 'title.ogg', 0), /Ogg Vorbis/);   // an MP3 named .ogg
  assert.equal(soundtrack.unplayable(Buffer.from('fLaC\x00\x00'), 'title.flac', 48000), null);
  assert.match(soundtrack.unplayable(Buffer.from('RIFF....WAVE'), 'title.flac', 48000), /FLAC/);
  assert.equal(soundtrack.unplayable(Buffer.from('RIFF\x00\x00\x00\x00WAVE'), 'title.wav', 22050), null);
  assert.match(soundtrack.unplayable(Buffer.from('OggS\x00\x00\x00\x00'), 'title.wav', 0), /WAV/);
  assert.equal(soundtrack.unplayable(Buffer.from([0xff, 0xfb, 0x90, 0x00]), 'title.mp3', 0), null);
  assert.match(soundtrack.unplayable(Buffer.from('fLaC\x00\x00'), 'title.mp3', 0), /MP3/);
  assert.match(soundtrack.unplayable(Buffer.from('RIFF\x00\x00\x00\x00WAVE'), 'title.wav', 6000), /6000 Hz/);
});
