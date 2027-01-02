'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Game discs and ROMs are the player's own files, and nothing in the launcher deletes one. Whatever folder it
// cleans up (an old game version, a replaced build, the build Free up space removes), it leaves every disc or ROM
// where it is, with the folders around it. A file is a disc or ROM by its name, or else by what it starts with,
// so a disc renamed to another extension is kept too.
// GameCube and Wii discs (Dolphin's formats too), Game Boy, Game Boy Advance, DS and 3DS ROMs. The Windows
// installer keeps the same extensions in the folder the launcher is installed in (build/installer.nsh).
const ROM_EXTENSIONS = new Set(['.iso', '.gcm', '.ciso', '.gcz', '.rvz', '.wbfs', '.wia', '.tgc', '.nkit',
  '.gba', '.agb', '.gb', '.gbc', '.sgb', '.nds', '.dsi', '.srl', '.3ds', '.cci', '.cia', '.cxi', '.cfa']);

// Smaller files aren't read: no disc, and no ROM the launcher reads, is under this.
const SNIFF_MIN_BYTES = 128 * 1024;
const HEADER_BYTES = 0x200;

// The Nintendo logo every Game Boy Advance and DS cartridge starts with, its first bytes.
const CARTRIDGE_LOGO = Buffer.from([0x24, 0xff, 0xae, 0x51, 0x69, 0x9a, 0xa2, 0x21]);
const GAME_BOY_LOGO = Buffer.from([0xce, 0xed, 0x66, 0x66, 0xcc, 0x0d, 0x00, 0x0b]);

function looksLikeRom(header) {
  if (header.length >= 0x20 && header.readUInt32BE(0x1c) === 0xc2339f3d) return true;   // GameCube disc
  if (header.length >= 0x1c && header.readUInt32BE(0x18) === 0x5d1c9ea3) return true;   // Wii disc
  if (header.length >= 0xc0 && header.subarray(0x04, 0x0c).equals(CARTRIDGE_LOGO) && header[0xb2] === 0x96) return true;   // Game Boy Advance
  if (header.length >= 0xc8 && header.subarray(0xc0, 0xc8).equals(CARTRIDGE_LOGO)) return true;   // DS
  if (header.length >= 0x10c && header.subarray(0x104, 0x10c).equals(GAME_BOY_LOGO)) return true;   // Game Boy
  if (header.length >= 0x104) {
    const magic = header.toString('latin1', 0x100, 0x104);
    if (magic === 'NCSD' || magic === 'NCCH') return true;   // 3DS
  }
  if (header.length >= 4 && header.readUInt32LE(0) === 0x2020) return true;   // 3DS .cia (its header's size)
  // Dolphin's compressed discs: CISO, GCZ, WBFS, RVZ and WIA
  if (header.length >= 4 && (header.readUInt32LE(0) === 0xb10bc001 || ['CISO', 'WBFS', 'RVZ\x01', 'WIA\x01'].includes(header.toString('latin1', 0, 4))))
    return true;
  return false;
}

// `stats` (an lstat of `file`) saves a second look. A link is never a disc: removing it leaves its target.
function isRom(file, stats = fs.lstatSync(file, { throwIfNoEntry: false })) {
  if (!stats || !stats.isFile()) return false;
  if (ROM_EXTENSIONS.has(path.extname(file).toLowerCase())) return true;
  if (stats.size < SNIFF_MIN_BYTES) return false;
  let handle;
  try {
    handle = fs.openSync(file, 'r');
    const header = Buffer.alloc(HEADER_BYTES);
    return looksLikeRom(header.subarray(0, fs.readSync(handle, header, 0, HEADER_BYTES, 0)));
  } catch (_) {
    // Unreadable: it can't be told apart from a disc, so it stays.
    return true;
  } finally { if (handle !== undefined) fs.closeSync(handle); }
}

// The discs and ROMs in `folder` and its sub-folders. Links aren't followed.
function romsIn(folder) {
  const found = [];
  const walk = item => {
    const stats = fs.lstatSync(item, { throwIfNoEntry: false });
    if (!stats) return;
    if (stats.isDirectory()) { for (const name of fs.readdirSync(item)) walk(path.join(item, name)); return; }
    if (isRom(item, stats)) found.push(item);
  };
  walk(folder);
  return found;
}

// Removes `folder` an entry at a time, leaving every disc and ROM, with the folders that hold one, and each path
// in `keep` (files and folders the player chose, such as a GBA BIOS, a GBA save or the e-Reader cards). `shouldStop`
// ends it partway. preserve can exclude extra player files or whole folders. Links are removed, never followed (lstat sees a Windows junction as one). A file another
// program has open stays; the rest is still removed and the first such error is thrown at the end.
// Returns { gone, kept }: whether the folder is gone, and the discs, ROMs and `keep` paths left in it.
async function removeKeepingRoms(folder, { shouldStop = () => false, keep = [], preserve = () => false } = {}) {
  let failure = null, stopped = false;
  const kept = [];
  const same = item => process.platform === 'win32' ? path.resolve(item).toLowerCase() : path.resolve(item);
  const chosen = new Set(keep.filter(Boolean).map(same));
  // Whether `item` is gone.
  const remove = async item => {
    if (stopped || (stopped = shouldStop())) return false;
    const stats = fs.lstatSync(item, { throwIfNoEntry: false });
    if (!stats) return true;
    if (chosen.has(same(item)) || preserve(item, stats)) { kept.push(item); return false; }
    if (stats.isDirectory() && !stats.isSymbolicLink()) {
      let empty = true;
      for (const name of fs.readdirSync(item)) empty = await remove(path.join(item, name)) && empty;
      if (!empty) return false;
    } else if (isRom(item, stats)) { kept.push(item); return false; }
    // Not rmSync, which can't remove read-only files on Windows. A folder is empty by now.
    try { await fs.promises.rm(item, { recursive: true, force: true, maxRetries: 3 }); return true; }
    catch (error) { failure ||= error; return false; }
  };
  const gone = await remove(folder);
  if (failure) throw Object.assign(failure, { keptRoms: kept });
  return { gone, kept };
}

// Moves the discs and ROMs in `from` to the same places in `to`, where none is already, making folders as needed.
// For a build replaced by a new one: a disc kept in the old build stays where the player put it. Returns the
// files moved, as { from, to }.
function carryRoms(from, to) {
  const moved = [];
  if (path.resolve(from) === path.resolve(to)) return moved;
  for (const file of romsIn(from)) {
    const target = path.join(to, path.relative(from, file));
    if (fs.lstatSync(target, { throwIfNoEntry: false })) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.renameSync(file, target);
    moved.push({ from: file, to: target });
  }
  return moved;
}

module.exports = { ROM_EXTENSIONS, isRom, looksLikeRom, romsIn, removeKeepingRoms, carryRoms };
