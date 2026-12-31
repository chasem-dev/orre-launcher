'use strict';

// Write the subset of a version supported by an original US disc. No code,
// filesystem entries, pointers or table sizes move. Compute and verify the
// replacements before showing the list of omissions or opening an output.
const fs = require('node:fs');
const { parentPort, workerData } = require('node:worker_threads');
const { Disc } = require('./disc');
const { editable } = require('./story-disc-archive');
const story = require('./story-edits');
const { COLO, XD, XT, XDD, TRAINER_MODEL_AT, deckSections, relSection } = story.discLayout;
const { dolOffset, relData } = require('./pokedex');
const { TABLES } = require('./xd-disc');

const DISC_SIZE = 1459978240;
const identity = stat => [stat.dev, stat.ino, stat.size, stat.mtimeMs].join('/');
const mapIds = list => new Set(list.map(row => row.id));

function compatible(data, version, omit) {
  const v = structuredClone(version);
  const species = mapIds(data.species), moves = mapIds(data.moves), items = mapIds(data.items);
  const unavailable = m => m && (m.species || !m.shadow) && (m.pack || !species.has(m.species) ||
    (m.item && !items.has(m.item)) || [...m.moves, ...m.shadowMoves || []].some(id => id && !moves.has(id)) ||
    m.addShadow || m.ability === 2);
  function filter(field, skip, label) {
    for (const [key, value] of Object.entries(v[field] || {})) {
      if (!skip(value, Number(key))) continue;
      delete v[field][key];
      omit(label);
    }
  }
  for (const [field, name] of Object.entries({ rules: 'Game settings', names: 'Trainer names', dialogue: 'Dialogue',
    quotes: 'Battle quotes', npcs: 'Field models', localModels: 'Imported models', palettes: 'Model colors', gifts: 'Gifts and starters', scents: 'Scent strength', presets: 'Saved groups' }))
    filter(field, () => true, name);
  // Do not silently delete one slot or item from a team or shop. Skip that
  // entire group. A retail deck cannot follow the port's extra row pointers.
  filter('trainers', team => team.some(unavailable), 'Teams needing packs, added Shadows or later mechanics');
  if (data.game === 'xd') filter('shadows', (_, id) => id === 81, 'Hordel’s scripted Shadow gift and trade');
  filter('shadows', unavailable, 'Shadow Pokémon needing packs or later mechanics');
  for (const m of [...Object.values(v.trainers).flat(), ...Object.values(v.shadows)]) {
    if (m?.shiny || m?.megaWhen) {
      omit('Shiny overrides and Mega timing');
      delete m.shiny;
      delete m.megaWhen;
    }
  }
  filter('prices', (_, id) => !items.has(id), 'Later item prices');
  filter('shops', list => !list.length || list.some(i => !items.has(i)), 'Empty shops or shops with later items');
  filter('chests', e => e.bonusKey, 'Extra key items');
  filter('chests', e => !items.has(e.item), 'Chests with later items');
  filter('tms', move => !moves.has(move), 'TMs with later moves');
  filter('spots', (list, id) => list.length !== data.spots[id]?.species.length || list.some(p => p.pack || !species.has(p.species)),
    'Poké Spots needing extra slots or species');
  filter('growth', (entry, id) => entry.pack || !species.has(id), 'Later species');
  for (const edit of Object.values(v.growth || {})) {
    if (edit.megaTypes) { delete edit.megaTypes; omit('Mega types'); }
    for (const [slot, e] of Object.entries(edit.slots || {})) {
      if (e && (e.kind > 15 || e.pack || !species.has(e.to) || (e.kind === 6 && !items.has(e.value)))) {
        delete edit.slots[slot];
        omit('Later evolutions');
      }
    }
  }
  filter('attacks', (_, id) => !moves.has(id), 'Later moves');
  for (const attack of Object.values(v.attacks || {})) {
    if (attack.category) { delete attack.category; omit('Physical/special split'); }
    if (attack.typeId === 18) { delete attack.typeId; omit('Fairy type'); }
  }
  const checked = story.normalizeVersion(v, data);
  // Run the ordinary compiler to identify precisely the teams that need
  // private rows. A shared but unmodified member does not disqualify a team.
  for (const line of story.compileEdits(data, checked).text.split('\n')) {
    const [kind, a, b, , ref] = line.split(' ');
    const key = kind === 'split' ? `t${a}` : kind === 'team' && Number(ref) ? `${a}:${b}` : null;
    if (!key || !checked.trainers[key]) continue;
    const trainer = data.trainers.find(t => t.key === key);
    delete checked.trainers[key];
    omit('Teams needing new or separate rows', `${trainer.name} (${key})`);
  }
  return checked;
}

// Keep all lists (including the ones the story never opens) inside their
// current allocation. Identical lists can share a start, as on the disc.
function writeShops(section, layout, shops, edits) {
  const { rows, lists } = layout;
  let capacity = 0;
  const words = [], starts = new Map(), offsets = [];
  for (const shop of shops) {
    const at = rows + shop.id * 4 + 2;
    capacity = Math.max(capacity, section.readUInt16BE(at) + shop.items.length + 1);
    const list = edits.get(shop.id) || shop.items, key = list.join(',');
    if (!starts.has(key)) {
      starts.set(key, words.length);
      words.push(...list, 0);
    }
    offsets.push([at, starts.get(key)]);
  }
  if (words.length > capacity)
    throw new Error(`The shop lists need ${words.length - capacity} more item slots than this disc has. Shorten a list and try again.`);
  for (const [at, start] of offsets) section.writeUInt16BE(start, at);
  words.forEach((value, i) => section.writeUInt16BE(value, lists + i * 2));
}

function prepare(rom, game, version) {
  const disc = new Disc(rom);
  try {
    if (disc.gameId !== (game === 'xd' ? 'GXXE01' : 'GC6E01')) throw new Error('Choose the US disc for this game.');
    const source = fs.fstatSync(disc.fd), size = disc.blocks ? DISC_SIZE : source.size;
    if (size > DISC_SIZE || disc.dataEnd() > size) throw new Error('The disc image has an unexpected size.');
    const data = story.readStoryData(rom);
    const included = {}, omitted = {}, names = [];
    function omit(label, name) {
      omitted[label] = (omitted[label] || 0) + 1;
      if (name && names.length < 6) names.push(name);
    }
    const checked = compatible(data, version, omit);
    const { text, skipped } = story.compileEdits(data, checked);
    if (Object.values(skipped).some(Boolean)) throw new Error('Some references could not be resolved against this disc.');
    const xd = game === 'xd', layout = xd ? XD : COLO;
    const dol = disc.dol(), archives = new Map(), decks = new Map(), shops = new Map();
    function archive(file) {
      if (!archives.has(file)) archives.set(file, editable(disc.file(file)));
      return archives.get(file);
    }
    const common = archive('common.fsys'), rel = relData(common.get('common_rel'));
    const deck = kind => {
      const name = kind ? XD.decks.find(d => d.kind === kind).file : 'DeckData_DarkPokemon.bin';
      if (!decks.has(kind)) decks.set(kind, deckSections(archive('deck_archive.fsys').get(name)));
      return decks.get(kind);
    };
    const shadowRows = () => xd ? [deck(0).DDPK.rows, deckSections(common.get('DeckData_DarkPokemon.bin')).DDPK.rows] : [rel];
    const species = xd ? TABLES.species : COLO.species;
    const { offset, size: stride, last } = layout.moves;
    const templates = Buffer.from(rel.subarray(offset, offset + (last + 1) * stride));
    function count(label) { included[label] = (included[label] || 0) + 1; }
    for (const line of text.trimEnd().split('\n').slice(2)) {
      const [op, ...parts] = line.split(' '), [id, b, c, d, e, f] = parts.map(Number);
      switch (op) {
        case 'row': {
          const target = xd ? deck(id).DPKM.rows : rel;
          const length = xd ? 32 : COLO.rows.size, at = xd ? b * length : COLO.rows.offset + b * length;
          const row = Buffer.from(parts[2], 'hex');
          if (row.length !== length || b >= (xd ? deck(id).DPKM.count : COLO.rows.count) ||
              row.copy(target, at) !== length) throw new Error('A team row does not fit on this disc.');
          count('Pokémon rows');
          break;
        }
        case 'team':
          if (d !== 0) throw new Error('An XD deck has no spare team rows.');
          deck(id).DTNR.rows.writeUInt16BE(0, b * XT.size + XT.pokemon + c * 2);
          count('Removed team members');
          break;
        case 'model':
          if (xd) deck(id).DTNR.rows.writeUInt16BE(c, b * XT.size + TRAINER_MODEL_AT);
          else rel.writeUInt32BE(c, COLO.trainers.offset + b * COLO.trainers.size + TRAINER_MODEL_AT);
          count('Trainer models');
          break;
        case 'dark':
          for (const rows of shadowRows()) {
            rows[id * XDD.size + XDD.level] = b;
            [c, d, e, f].forEach((move, i) => rows.writeUInt16BE(move, id * XDD.size + XDD.moves + i * 2));
          }
          break;
        case 'shadow':
          if (!xd) rel.writeUInt16BE(c, COLO.dark.offset + id * COLO.dark.size + 2);
          break;
        case 'gauge':
          for (const rows of shadowRows()) {
            const at = xd ? id * XDD.size : COLO.dark.offset + id * COLO.dark.size;
            if (b) rows[at + Number(xd)] = b;
            if (c) rows.writeUInt16BE(xd ? c : c / 100, at + 8);
          }
          count('Shadow settings');
          break;
        case 'shop':
          shops.set(id, parts.slice(1).map(Number));
          count('Shops');
          break;
        case 'price': {
          const target = xd ? rel : dol;
          const index = xd ? XD.items.index : dolOffset(dol, COLO.items.slots);
          const rows = xd ? XD.items.rows : dolOffset(dol, COLO.items.rows);
          const at = rows + target.readUInt16BE(index + id * 2) * layout.items.size;
          target.writeUInt16BE(b, at + 6);
          target.writeUInt16BE(c, at + 8);
          count('Prices');
          break;
        }
        case 'chest': {
          const at = (xd ? 0x1d0e0 : 0x11bfac) + id * 28;
          rel[at + 1] = c;
          rel.writeUInt32BE(b, at + 12);
          count('Chests');
          break;
        }
        case 'tm':
          dol.writeUInt32BE(b, dolOffset(dol, xd ? 0x804053a0 : 0x80368018) + (id - 1) * 8 + 4);
          count('TMs');
          break;
        case 'spot':
          parts.slice(1).forEach((pick, i) => rel.writeUInt16BE(Number(pick), TABLES.spots[id][0] + i * 12 + 2));
          count('Poké Spots');
          break;
        case 'attack': {
          const at = offset + id * stride, power = xd ? 0x18 : 0x16;
          const fields = parts.slice(1).map(Number);
          for (let i = 0; i < 8; i++) if (fields[i] !== -100) rel[at + i] = fields[i];
          if (fields[8] !== -100) rel.writeUInt16BE(fields[8], at + power);
          if (fields[9] > 0) rel.writeUInt16BE(templates.readUInt16BE(fields[9] * stride + power + 4), at + power + 4);
          count('Moves');
          break;
        }
        case 'curve': rel[species.offset + id * species.size] = b; count('Growth rates'); break;
        case 'evolve': {
          const at = species.offset + id * species.size + (xd ? 0xa6 : 0x9c) + b * 6;
          rel[at] = c;
          rel[at + 1] = d;
          rel.writeUInt16BE(e, at + 2);
          rel.writeUInt16BE(f, at + 4);
          count('Evolutions');
          break;
        }
        default: throw new Error('This edit cannot be written to an original disc.');
      }
    }
    if (shops.size) {
      const pocket = archive('pocket_menu.fsys').get('pocket_menu',
        bytes => bytes.length > 0x40 && bytes.length < 0x1000 && bytes.readUInt32BE(12) === 9);
      writeShops(relSection(pocket, 3), layout.shops, data.shops, shops);
    }
    const ranges = [];
    function add(at, bytes) {
      if (!disc.read(at, bytes.length).equals(bytes)) ranges.push({ at, bytes });
    }
    add(disc.dolExtent().offset, dol);
    for (const [name, edit] of archives) add(disc.files.get(name).offset, edit.finish());
    return { ranges, source: identity(source), size, included, omitted, names };
  } finally { disc.close(); }
}

// Keep the exclusive handle for the entire write. The source is read-only.
// Even a hard link or a symlink to a different existing file must fail.
function writeCopy(rom, target, plan) {
  if (!plan.ranges.length) throw new Error('There are no compatible changes to write.');
  const disc = new Disc(rom);
  let fd, created;
  try {
    if (identity(fs.fstatSync(disc.fd)) !== plan.source) throw new Error('The source disc changed. Please try again.');
    fd = fs.openSync(target, 'wx+', 0o600);
    created = fs.fstatSync(fd);
    function write(at, bytes) {
      let done = 0;
      while (done < bytes.length) {
        const n = fs.writeSync(fd, bytes, done, bytes.length - done, at + done);
        if (!n) throw new Error('The copy stopped before the end of the file.');
        done += n;
      }
    }
    const chunk = 4 * 1024 * 1024;
    for (let at = 0; at < plan.size; at += chunk) write(at, disc.read(at, Math.min(chunk, plan.size - at)));
    for (const { at, bytes } of plan.ranges) write(at, bytes);
    fs.fsyncSync(fd);
    if (fs.fstatSync(fd).size !== plan.size || identity(fs.fstatSync(disc.fd)) !== plan.source)
      throw new Error('The source or destination changed during the copy.');
    for (const { at, bytes } of plan.ranges) {
      const check = Buffer.alloc(bytes.length);
      if (fs.readSync(fd, check, 0, check.length, at) !== bytes.length || !bytes.equals(check))
        throw new Error('The edited copy could not be verified.');
    }
  } catch (error) {
    if (fd !== undefined) {
      fs.closeSync(fd);
      fd = undefined;
      const out = fs.lstatSync(target, { throwIfNoEntry: false });
      if (created && out && out.dev === created.dev && out.ino === created.ino) fs.unlinkSync(target);
    }
    if (error.code === 'EEXIST') throw new Error('Choose a new file name. Existing files are never replaced.');
    throw error;
  } finally {
    disc.close();
    if (fd !== undefined) fs.closeSync(fd);
  }
}

if (parentPort && workerData?.storyDisc) {
  const { rom, game, version } = workerData;
  const plan = prepare(rom, game, version);
  const { included, omitted, names, size } = plan;
  parentPort.postMessage({ included, omitted, names, size, changed: plan.ranges.length > 0 });
  parentPort.once('message', target => {
    writeCopy(rom, target, plan);
    parentPort.postMessage({ done: true });
  });
}

module.exports = { prepare, writeCopy, writeShops };
