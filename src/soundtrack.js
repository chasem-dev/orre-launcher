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

// What the game is given: its folder.
function environment(folder) { return { COLO_SOUNDTRACK: folder }; }

module.exports = { EXTENSIONS, directory, stemOf, list, install, remove, environment };
