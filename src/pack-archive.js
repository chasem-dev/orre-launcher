'use strict';

// Small, single-pack ZIPs. Only the game inputs are portable. In particular,
// originals/, local enablement, editor backups and unrelated files stay local.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { FOLDER, ENTRY_FILE, PACK_FILE, FILES } = require('./pokemon-packs');

const MAX_BYTES = 128 << 20, MAX_ENTRIES = 4096;
const sizes = { '.json': 256 << 10, '.pkx': 8 << 20, '.png': 4 << 20, '.wav': 2 << 20 };
const inputs = new Set([ENTRY_FILE, FILES.body, FILES.bodyShiny, FILES.face, FILES.faceShiny, FILES.cry, FILES.model, FILES.modelShiny]);
const folderName = name => typeof name === 'string' && FOLDER.test(name) && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name);
function child(dir, name, directory) {
  const file = path.join(dir, name);
  const info = fs.lstatSync(file, { throwIfNoEntry: false });
  if (info && !(directory ? info.isDirectory() : info.isFile())) throw new Error(`${name} must be a regular ${directory ? 'folder' : 'file'}.`);
  return { file, info };
}

function readRegular(dir, name) {
  const { info, file } = child(dir, name, false);
  if (!info) return null;
  if (info.size > (sizes[path.extname(name)] || MAX_BYTES)) throw new Error(`${name} is too large.`);
  return fs.readFileSync(file);
}

function readPack(dir, name) {
  if (!folderName(name)) throw new Error('Choose an installed pack.');
  const { file: root } = child(dir, name, true), entries = new Map();
  let size = 0;
  const add = (file, data) => {
    if (!data) return;
    size += data.length;
    if (size > MAX_BYTES || entries.size >= MAX_ENTRIES) throw new Error('A pack archive can contain up to 128 MiB and 4,096 entries.');
    entries.set(name + '/' + file, data);
  };
  add(PACK_FILE, readRegular(root, PACK_FILE));
  let count = 0;
  for (const folder of fs.readdirSync(root, { withFileTypes: true })) {
    if (!folder.isDirectory() || !folderName(folder.name)) continue;
    const entry = path.join(root, folder.name);
    if (!readRegular(entry, ENTRY_FILE)) continue;
    count++;
    for (const file of inputs) add(folder.name + '/' + file, readRegular(entry, file));
  }
  if (!count && !entries.size) throw new Error('This pack is empty.');
  return entries;
}

function zip(files) {
  const data = [], index = [];
  let position = 0;
  for (const [name, body] of files) {
    const bytes = Buffer.from(name, 'utf8'), crc = zlib.crc32(body), contents = zlib.deflateRawSync(body, { level: 5 });
    const entry = Buffer.alloc(30);
    entry.writeUInt32LE(0x04034b50);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(0x800, 6);
    entry.writeUInt16LE(8, 8);
    entry.writeUInt16LE(0x21, 12); // 1980-01-01, reproducible exports
    entry.writeUInt32LE(crc, 14);
    entry.writeUInt32LE(contents.length, 18);
    entry.writeUInt32LE(body.length, 22);
    entry.writeUInt16LE(bytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20, 4);
    entry.copy(central, 6, 4);
    central.writeUInt32LE(position, 42);
    data.push(entry, bytes, contents);
    index.push(central, bytes);
    position += entry.length + bytes.length + contents.length;
  }
  const end = Buffer.alloc(22), directory = Buffer.concat(index);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(position, 16);
  if (position + directory.length + 22 > MAX_BYTES) throw new Error('The compressed archive is over 128 MiB.');
  return Buffer.concat([...data, directory, end]);
}

// Never extract archive paths directly. Identify the pack first, then accept
// only its fixed layout. Refuse links, ambiguous file names and duplicate paths.
function unpack(bytes, fallback) {
  const invalid = () => { throw new Error('Choose an intact ZIP containing one Pokémon pack.'); };
  if (bytes.length > MAX_BYTES) throw new Error('The pack archive is over 128 MiB.');
  let end = bytes.length - 22;
  const first = Math.max(0, end - 65535);
  while (end >= first && !(bytes.readUInt32LE(end) === 0x06054b50 && end + 22 + bytes.readUInt16LE(end + 20) === bytes.length)) end--;
  if (end < first || bytes.readUInt32LE(end + 4)) invalid();
  const count = bytes.readUInt16LE(end + 10), start = bytes.readUInt32LE(end + 16);
  if (!count || count > MAX_ENTRIES || bytes.readUInt16LE(end + 8) !== count || start + bytes.readUInt32LE(end + 12) !== end) invalid();
  const entries = [], seen = new Set();
  let at = start, total = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || bytes.readUInt32LE(at) !== 0x02014b50 || (bytes.readUInt16LE(at + 8) & 1)) invalid();
    const method = bytes.readUInt16LE(at + 10), length = bytes.readUInt16LE(at + 28), local = bytes.readUInt32LE(at + 42);
    const size = bytes.readUInt32LE(at + 24), compressed = bytes.readUInt32LE(at + 20), crc = bytes.readUInt32LE(at + 16);
    const raw = bytes.subarray(at + 46, at + 46 + length), name = raw.toString('utf8');
    const mode = bytes.readUInt16LE(at + 40) & 0xf000;
    at += 46 + length + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
    if (at > end || !length || ![0, 8].includes(method) || ![0, 0x4000, 0x8000].includes(mode) || local + 30 > start
      || bytes.readUInt32LE(local) !== 0x04034b50 || bytes.readUInt16LE(local + 8) !== method || (bytes.readUInt16LE(local + 6) & 1)
      || bytes.readUInt16LE(local + 26) !== length || !raw.equals(bytes.subarray(local + 30, local + 30 + length))) invalid();
    const body = local + 30 + length + bytes.readUInt16LE(local + 28);
    if (body + compressed > start || /[\\:\0]/.test(name) || name.startsWith('/') || name.split('/').some(piece => piece === '.' || piece === '..')) invalid();
    if (name.endsWith('/') || name.startsWith('__MACOSX/') || /(^|\/)(?:\.DS_Store|[Rr][Ee][Aa][Dd][Mm][Ee](?:\.[a-z]+)?)$/.test(name)) continue;
    total += size;
    if (seen.has(name.toLowerCase()) || total > MAX_BYTES || size > (sizes[path.posix.extname(name)] || 0)) invalid();
    seen.add(name.toLowerCase());
    entries.push({ name, body, compressed, size, crc, method });
  }
  if (at !== end) invalid();
  const about = entries.find(entry => path.posix.basename(entry.name) === PACK_FILE);
  const one = entries.find(entry => path.posix.basename(entry.name) === ENTRY_FILE);
  if (!one && !about) throw new Error('No pokemon.json found in the archive.');
  const parts = (one || about).name.split('/');
  const root = about ? about.name.split('/').slice(0, -1) : parts.slice(0, -2);
  const pack = root.at(-1) || fallback;
  if (!folderName(pack)) throw new Error('Choose a pack folder name using up to 48 letters, digits, hyphens or underscores.');
  const prefix = root.length ? root.join('/') + '/' : '';
  const files = new Map();
  for (const { name, body, compressed, size, crc, method } of entries) {
    if (!name.startsWith(prefix)) invalid();
    const relative = name.slice(prefix.length), fields = relative.split('/');
    if (relative !== PACK_FILE && !(fields.length === 2 && folderName(fields[0]) && inputs.has(fields[1])))
      throw new Error(`Unrecognized pack file “${relative}”. Export the pack from the Packs page.`);
    const input = bytes.subarray(body, body + compressed);
    const contents = method === 8 ? zlib.inflateRawSync(input, { maxOutputLength: Math.max(1, size) }) : input;
    if (contents.length !== size || zlib.crc32(contents) !== crc) invalid();
    files.set(relative, contents);
  }
  return { pack, files };
}

module.exports = { zip, unpack, readPack, child, readRegular, folderName, inputs, sizes };
