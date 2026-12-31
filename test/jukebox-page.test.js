'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(__dirname, '..', 'src', 'jukebox-page.js'), 'utf8');
const preload = fs.readFileSync(path.join(__dirname, '..', 'src', 'preload.js'), 'utf8');
const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');

test('every element the Jukebox page script looks up is in the page', () => {
  const ids = [...new Set([...script.matchAll(/\$\('([a-z-]+)'\)/g)].map(match => match[1]))];
  assert.ok(ids.length > 10);
  for (const id of ids) assert.ok(html.includes(`id="${id}"`), `index.html has no #${id}`);
});

test('the player sits under every page, not inside the Jukebox page, and starts hidden', () => {
  const page = html.slice(html.indexOf('<section id="page-jukebox"'), html.indexOf('</section>', html.indexOf('<section id="page-jukebox"')));
  for (const id of ['jukebox-dock', 'jukebox-toggle', 'jukebox-close', 'jukebox-volume']) assert.ok(!page.includes(`id="${id}"`), `${id} is inside the Jukebox page`);
  assert.match(html, /<section id="jukebox-dock"[^>]* hidden>/);
  assert.ok(html.indexOf('</main>') < html.indexOf('id="jukebox-dock"') && html.indexOf('id="jukebox-dock"') < html.indexOf('id="activity-log"'));
});

test('the music is stopped when the game starts, and leaving the page does not stop it', () => {
  assert.match(preload, /onJukeboxStop/);
  assert.match(main, /async function play\([^)]*\) \{\s*broadcast\('jukebox-stop'\)/);
  assert.match(script, /onJukeboxStop\(close\)/);
  assert.match(script, /hide\(\) \{ window\.coloJukeboxChamber\?\.hide\(\); \}/);   // only the chamber's picture goes
});

test('a long song name wraps in its button instead of being cut off', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'style.css'), 'utf8');
  const rule = css.match(/\.jukebox-track \{[^}]*\}/)[0];
  assert.match(rule, /white-space: normal/);          // buttons are nowrap by default
  assert.match(script, /button\.title = track\.name/);
});

test('every button in the player does something when pressed', () => {
  const dock = html.slice(html.indexOf('id="jukebox-dock"'), html.indexOf('</section>', html.indexOf('id="jukebox-dock"')));
  const buttons = [...dock.matchAll(/<button id="([^"]+)"/g)].map(match => match[1]);
  assert.ok(buttons.includes('jukebox-star'));
  for (const id of buttons) assert.match(script, new RegExp(`\\$\\('${id}'\\)\\.addEventListener\\('click'`), `${id} has no click handler`);
});

test('a song with the player\'s own music plays it, as the game would, and is made again when it changes', () => {
  assert.match(preload, /soundtrackSong: id => ipcRenderer\.invoke\('soundtrack-song', id\)/);
  assert.match(main, /ipcMain\.handle\('soundtrack-song', \(_event, id\) => soundtrackSongFile\(id\)\)/);
  assert.match(script, /yoursOf\(tracks\?\.find\(each => each\.id === id\)\) \? await yourSong\(id\)/);
  assert.match(script, /decodeAudioData/);
  assert.match(script, /if \(changed\) \{\s*songs\.delete\(id\);/);
  // the notice that a change is heard from the game's next start is set after play(), which clears the notice
  assert.match(script, /play\(id, Boolean\(queue\)\);\s*\}\s*notice = changed && next\?\.playing/);
  // ReplayGain is a gain on the song as it plays, not a loop over its samples
  assert.match(script, /levelled\.gain\.value = level/);
  assert.doesNotMatch(script, /samples\[i\] \*= scale/);
});

test('a file longer than the Jukebox plays, or one the game can\'t, is refused before the page is given it to decode', async () => {
  const soundtrack = require('../src/soundtrack');
  const source = main.slice(main.indexOf('const SOUNDTRACK_MOST = '), main.indexOf('async function restoreSong(id)'));
  const folder = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'jukebox-'));
  const make = Function('requireFeature', 'soundtrackSong', 'soundtrack', 'soundtrackDirectory', 'path', 'fs', `${source}\nreturn soundtrackSongFile;`);
  const songFile = make(() => {}, id => ({ file: id }), soundtrack, () => folder, path, fs);
  const flac = seconds => { const info = Buffer.alloc(34); info.writeUInt32BE((44100 << 12 | 15 << 4) >>> 0, 10); info.writeUInt32BE(44100 * seconds, 14);
    return Buffer.concat([Buffer.from('fLaC'), Buffer.from([0x80, 0, 0, 34]), info]); };
  try {
    for (const [name, data] of [['hour', flac(3600)], ['most', flac(600)], ['me_win', flac(2)], ['unsaid', flac(0)], ['opus', Buffer.from('RIFF')]]) {
      fs.writeFileSync(path.join(folder, `${name}.flac`), data);
    }
    await assert.rejects(songFile('hour'), /over 10 minutes/);
    await assert.rejects(songFile('unsaid'), /length/);
    await assert.rejects(songFile('opus'), /isn't FLAC, so the game plays its own song/);
    assert.equal((await songFile('most')).once, false);
    assert.equal((await songFile('me_win')).once, true);
    assert.equal(await songFile('none'), null);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});
