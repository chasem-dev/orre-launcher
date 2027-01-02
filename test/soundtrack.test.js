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

// Files made as each container has them, of the 16-bit samples `values`, one channel at 44100 Hz
const RATE = 44100;
const be16 = values => { const data = Buffer.alloc(values.length * 2); values.forEach((value, i) => data.writeInt16BE(value, i * 2)); return data; };
const le16 = values => Buffer.from(be16(values)).swap16();
const size32 = (value, big) => { const data = Buffer.alloc(4); big ? data.writeUInt32BE(value) : data.writeUInt32LE(value); return data; };
const riffChunk = (id, body, big = false) => Buffer.concat([Buffer.from(id), size32(body.length, big), body, Buffer.alloc(body.length & 1)]);
const waveFormat = big => { const words = [[1, 2], [1, 2], [RATE, 4], [RATE * 2, 4], [2, 2], [16, 2]];
  return Buffer.concat(words.map(([value, size]) => { const data = Buffer.alloc(size); big ? data.writeUIntBE(value, 0, size) : data.writeUIntLE(value, 0, size); return data; })); };
const samplerChunk = (start, end) => { const data = Buffer.alloc(60); data.writeUInt32LE(1, 28); data.writeUInt32LE(start, 44); data.writeUInt32LE(end, 48); return data; };
const wave = (values, extra = Buffer.alloc(0)) => Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVE'), riffChunk('fmt ', waveFormat(false)), riffChunk('data', le16(values)), extra]);
const rifx = (values, extra = Buffer.alloc(0)) => Buffer.concat([Buffer.from('RIFX\0\0\0\0WAVE'), riffChunk('fmt ', waveFormat(true), true), riffChunk('data', be16(values), true), extra]);
const wave64 = (values, extra = []) => {
  const guid = id => Buffer.concat([Buffer.from(id), Buffer.from('f3acd3118cd100c04f8edb8a', 'hex')]);
  const long = value => { const data = Buffer.alloc(8); data.writeBigUInt64LE(BigInt(value)); return data; };
  const chunk = (id, body) => Buffer.concat([guid(id), long(body.length + 24), body, Buffer.alloc(-body.length & 7)]);
  return Buffer.concat([Buffer.from('726966662e91cf11a5d628db04c10000', 'hex'), long(1000), guid('wave'), chunk('fmt ', waveFormat(false)), ...extra.map(body => chunk('smpl', body)),
    chunk('data', le16(values))]);
};
const aiff = (values, type = '') => {
  const common = Buffer.concat([be16([1, 0, values.length, 16]), Buffer.from('400eac44000000000000', 'hex'), Buffer.from(type)]);
  return Buffer.concat([Buffer.from(`FORM\0\0\0\0${type ? 'AIFC' : 'AIFF'}`), riffChunk('COMM', common, true),
    riffChunk('SSND', Buffer.concat([Buffer.alloc(8), type === 'sowt' ? le16(values) : be16(values)]), true)]);
};
const flac = samples => { const info = Buffer.alloc(34); info.writeUInt32BE((RATE << 12 | 15 << 4) >>> 0, 10); info.writeUInt32BE(samples, 14);
  return Buffer.concat([Buffer.from('fLaC'), Buffer.from([0x80, 0, 0, 34]), info]); };
const id3 = size => Buffer.concat([Buffer.from('ID3\x03\0\0'), Buffer.from([0, 0, size >> 7, size & 0x7f]), Buffer.alloc(size)]);

test('every kind of WAV and FLAC the game opens is played, and no other', () => {
  const values = [1, -2, 300, -400];
  for (const file of [wave(values), rifx(values), wave64(values), aiff(values), aiff(values, 'sowt')]) {
    const { rate } = soundtrack.tags(file, 'title.wav');
    assert.equal(rate, RATE);
    assert.equal(soundtrack.unplayable(file, 'title.wav', rate), null);
    assert.match(soundtrack.unplayable(file, 'title.mp3', 0), /MP3/);
  }
  assert.match(soundtrack.unplayable(Buffer.from('RIFX\0\0\0\0AVI '), 'title.wav', 0), /WAV/);
  const tagged = Buffer.concat([id3(200), id3(10), flac(RATE * 3)]);
  assert.equal(soundtrack.tags(tagged, 'title.flac').rate, RATE);
  assert.equal(soundtrack.unplayable(tagged, 'title.flac', RATE), null);
  assert.match(soundtrack.unplayable(Buffer.concat([id3(200), Buffer.from([0xff, 0xfb, 0x90, 0])]), 'title.flac', 0), /FLAC/);
});

test('a loop is taken from the kinds of WAV the game takes one from: RIFF, not RIFX or Wave64', () => {
  const values = Array(100).fill(0), sampler = samplerChunk(10, 49);
  assert.deepEqual(soundtrack.tags(wave(values, riffChunk('smpl', sampler)), 'a.wav').loop, { start: 10, end: 50 });
  assert.equal(soundtrack.tags(rifx(values, riffChunk('smpl', sampler, true)), 'a.wav').loop, null);
  assert.equal(soundtrack.tags(wave64(values, [sampler]), 'a.wav').loop, null);
});

test('the page is given what Chromium can decode: RIFX, Wave64 and AIFF as a plain WAV, a FLAC without the tags before it', () => {
  const values = [1, -2, 300, -400], plain = wave(values);
  assert.equal(soundtrack.forPage(plain, 'a.wav'), plain);
  for (const file of [rifx(values), wave64(values), aiff(values), aiff(values, 'sowt')]) {
    const given = soundtrack.forPage(file, 'a.wav');
    assert.equal(given.toString('latin1', 0, 4), 'RIFF');
    assert.deepEqual(given.subarray(12), plain.subarray(12));
  }
  assert.deepEqual(soundtrack.forPage(Buffer.concat([id3(200), flac(5)]), 'a.flac'), flac(5));
});

test('how long a file plays is told from its headers', () => {
  assert.equal(soundtrack.seconds(flac(RATE * 3600), 'a.flac'), 3600);
  assert.equal(soundtrack.seconds(Buffer.concat([id3(200), flac(RATE * 2)]), 'a.flac'), 2);
  assert.equal(soundtrack.seconds(flac(0), 'a.flac'), null);   // (a FLAC may leave its length out)
  for (const make of [wave, rifx, wave64, aiff]) assert.equal(soundtrack.seconds(make(Array(RATE / 2).fill(0)), 'a.wav'), 0.5);
  const page = (granule, body) => { const head = Buffer.alloc(28); head.write('OggS'); head.writeBigInt64LE(BigInt(granule), 6); head[26] = 1; head[27] = body.length; return Buffer.concat([head, body]); };
  const vorbis = Buffer.alloc(30); vorbis.write('\x01vorbis', 'latin1'); vorbis.writeUInt32LE(RATE, 12);
  assert.equal(soundtrack.seconds(Buffer.concat([page(0, vorbis), page(-1, Buffer.alloc(9)), page(RATE * 700, Buffer.alloc(9))]), 'a.ogg'), 700);
  const frame = Buffer.alloc(417); frame.set([0xff, 0xfb, 0x90, 0]);   // (128 kbit/s at 44100 Hz: 1152 samples)
  const mp3 = Buffer.concat([id3(300), ...Array(100).fill(frame)]);
  assert.ok(Math.abs(soundtrack.seconds(mp3, 'a.mp3') - 115200 / RATE) < 1e-6);
  assert.equal(soundtrack.seconds(Buffer.alloc(5000), 'a.mp3'), null);
});
