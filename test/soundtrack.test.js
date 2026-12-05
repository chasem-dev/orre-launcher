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
