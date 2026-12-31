'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const packs = require('./pokemon-packs');
const effects = require('./pack-effects');
const archive = require('./pack-archive');
const looks = require('./pack-appearance');
const pokedex = require('./pokedex');
const { parseModel } = require('./hsd-model');

const text = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const digest = contents => crypto.createHash('sha256').update(contents || '').digest('hex');
const asName = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9_-]+/g, '-').replace(/^[^a-z0-9]+|-+$/g, '').slice(0, 48);
const { folderName, child, readRegular } = archive;
const { ENTRY_FILE, PACK_FILE, DISABLED, FILES } = packs;

function object(data, file) {
  let value;
  try { value = JSON.parse(data); } catch (_) { throw new Error(`Check the JSON in ${file}.`); }
  if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error(`${file} must contain an object.`);
  return value;
}

function folders(dir) {
  return packs.listFolders(dir).filter(folderName);
}
function folder(dir, name, needed = true) {
  if (!folderName(name)) throw new Error('Choose a folder with up to 48 letters, digits, hyphens or underscores.');
  const { file, info } = child(dir, name, true);
  if (needed && !info) throw new Error(`“${name}” is no longer installed. Reload Packs.`);
  return file;
}
function fresh(dir, name) {
  const taken = new Set(folders(dir).map(key => key.toLowerCase()));
  const stem = asName(name) || 'pokemon';
  let key = stem;
  for (let n = 2; taken.has(key.toLowerCase()) || !folderName(key); n++) key = stem.slice(0, 42) + '-' + n;
  return key;
}
function locate(dir, key) {
  const [pack, entry, ...extra] = String(key).split('/');
  if (extra.length) throw new Error('Choose a pack entry.');
  const root = folder(dir, pack);
  return { root, pack, entry, sub: folder(root, entry) };
}
function manifest(data) {
  const about = object(data, PACK_FILE);
  for (const key of ['customMoves', 'customAbilities']) {
    if (about[key] !== undefined && (!Array.isArray(about[key]) || about[key].some(row => !row || typeof row !== 'object' || Array.isArray(row))))
      throw new Error(`Check “${key}” in pack.json. It must be a list of definitions.`);
  }
  return about;
}

function entryInfo(ctx, key) {
  if (/^[^/]+\/$/.test(key)) {
    const meta = readRegular(folder(ctx.dir, key.slice(0, -1)), PACK_FILE);
    return { key, effectsOnly: true, spec: {}, defaults: {}, files: [], stamp: digest(meta), about: manifest(meta) };
  }
  const { root, sub, pack } = locate(ctx.dir, key);
  const raw = readRegular(sub, ENTRY_FILE), meta = readRegular(root, PACK_FILE);
  const spec = object(raw, ENTRY_FILE), about = meta ? manifest(meta) : { name: pack };
  let defaults = {};
  try { defaults = packs.exportSpec(ctx.tables, spec.base); } catch { /* Let the author repair an invalid base. */ }
  const files = [...archive.inputs].filter(file => file !== ENTRY_FILE && child(sub, file, false).info);
  for (const name of ['types', 'moves', 'abilities', 'evolutions', 'evolvesFrom', 'tms']) {
    if (spec[name] !== undefined && !Array.isArray(spec[name])) throw new Error(`Check “${name}” in ${ENTRY_FILE}. It must be a list.`);
  }
  if (spec.moves?.some(pair => !Array.isArray(pair)) || [...(spec.evolutions || []), ...(spec.evolvesFrom || [])].some(row => !row || typeof row !== 'object'))
    throw new Error(`Check the move and evolution lists in ${ENTRY_FILE}.`);
  return { key, spec, about, defaults, files, stamp: digest(raw) + digest(meta) };
}

// Reserve against the same complete tables used to author packs. The game
// and its previews then apply their own availability rules to this mapping.
function reserveNumbers({ dir, tables, registry, discLooks }) {
  const all = packs.loadPacks(dir, tables, registry, { preview: true, discLooks });
  return { registry: all.registry, changed: all.registryChanged };
}

function catalogue(ctx) {
  const { tables, dir, registry } = ctx;
  const all = packs.loadPacks(dir, tables, registry, { preview: true, discLooks: ctx.discLooks });
  const byKey = new Map(all.pokemon.map(row => [row.key, row]));
  const installed = folders(dir).map(pack => {
    const root = folder(dir, pack), enabled = !child(root, DISABLED, false).info;
    let about = {}, problem;
    try {
      const bytes = readRegular(root, PACK_FILE);
      if (bytes) about = object(bytes, PACK_FILE);
    } catch (error) { problem = error.message; }
    const entries = folders(root).flatMap(entry => {
      const sub = folder(root, entry), key = pack + '/' + entry;
      if (!fs.existsSync(path.join(sub, ENTRY_FILE))) return [];
      let spec = {}, issue;
      try { spec = object(readRegular(sub, ENTRY_FILE), ENTRY_FILE); } catch (error) { issue = error.message; }
      const row = byKey.get(key);
      return [{ key, name: String(spec.name || spec.base || entry), form: String(spec.form || ''), id: row?.id || registry.ids[key],
        issue: issue || all.problems.find(each => each.pack === pack && each.entry === entry)?.message }];
    });
    if (!entries.length && (about.customMoves || about.customAbilities)) entries.push({ key: pack + '/', name: 'Moves & abilities', effectsOnly: true });
    return { pack, enabled, entries, name: String(about.name || pack), author: String(about.author || ''),
      issue: problem || all.problems.find(each => each.pack === pack && !each.entry)?.message };
  });
  const listed = new Map(tables.species.map(row => [row.national, row.fullName || row.name]));
  const species = [...listed].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  const names = list => [...new Set(list.filter(value => typeof value === 'string' && !/^\?+$/.test(value)))].sort((a, b) => a.localeCompare(b));
  const custom = rows => rows.map(row => row.pack + '/' + row.name);
  return { installed, species, templates: effects.templates(tables), effects: effects.effects, statTypes: pokedex.TYPE_NAMES,
    customMoves: custom(all.custom.moves), customAbilities: custom(all.custom.abilities), stats: packs.STATS, growth: packs.GROWTH, types: pokedex.TYPE_NAMES.filter(type => type !== '???'),
    moves: names([...tables.moveNames.values(), ...ctx.built.moves.map(move => tables.later.moveName(move.id) || move.name)]),
    abilities: names([...tables.abilityNames.values(), ...ctx.built.abilities.map(([name]) => name)]),
    machines: [...tables.tmMoves].map(([id, i]) => ({ code: i < 50 ? 'TM' + String(i + 1).padStart(2, '0') : 'HM' + String(i - 49).padStart(2, '0'),
      name: tables.moveNames.get(id) || '#' + id })).sort((a, b) => a.code.localeCompare(b.code)) };
}

// Stage changes on the same filesystem. Validate using the same loader as
// Play, including references to existing packs. A rejected import never takes
// a registry slot and a rejected edit never replaces either original file.
function staged(ctx, pack, work) {
  fs.mkdirSync(ctx.dir, { recursive: true });
  const stage = fs.mkdtempSync(path.join(ctx.dir, '.orre-stage-'));
  try { return work(stage); } finally { fs.rmSync(stage, { recursive: true, force: true }); }
}
function validate(ctx, pack, root, entry) {
  const loaded = packs.loadPacks(ctx.dir, ctx.tables, ctx.registry, { preview: true, discLooks: ctx.discLooks, candidate: { pack, root } });
  const issue = loaded.problems.find(each => each.pack === pack && (!entry || !each.entry || each.entry === entry));
  if (issue) throw new Error(`${issue.entry || pack} · ${issue.message}`);
  if (!entry && [...loaded.custom.moves, ...loaded.custom.abilities].some(def => def.pack === pack)) return;
  if (!loaded.pokemon.some(row => row.pack === pack && (!entry || entry === row.folder))) throw new Error('The pack has no usable Pokémon.');
}
function put(root, name, bytes) {
  if (bytes.length > archive.sizes[path.extname(name)]) throw new Error(`${name} is too large.`);
  const target = path.join(root, name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, bytes, { flag: 'wx' });
}
function checkModel(bytes) {
  if (bytes.length < 0x100 || bytes.readUInt32BE(0) > bytes.length - 0x40) throw new Error('Choose a Colosseum-format PKX battle model.');
  parseModel(bytes);
}
function install(ctx, bytes, filename) {
  if (!Buffer.isBuffer(bytes)) throw new Error('Choose an existing pack ZIP.');
  const { pack, files } = archive.unpack(bytes, asName(path.basename(filename, path.extname(filename))));
  const dest = folder(ctx.dir, pack, false);
  if (folders(ctx.dir).some(name => name.toLowerCase() === pack.toLowerCase()))
    throw new Error(`“${pack}” is already installed. Your existing pack was kept.`);
  return staged(ctx, pack, stage => {
    for (const [name, data] of files) {
      if (name.endsWith('.pkx')) checkModel(data);
      put(stage, name, data);
    }
    validate(ctx, pack, stage);
    fs.renameSync(stage, dest);
    return pack + '/' + (folders(dest).find(dir => fs.existsSync(path.join(dest, dir, ENTRY_FILE))) || '');
  });
}
function toggle(ctx, pack, enabled) {
  const root = folder(ctx.dir, pack);
  const { info, file } = child(root, DISABLED, false);
  if (enabled && info) {
    validate(ctx, pack, root);
    fs.unlinkSync(file);
  } else if (!enabled && !info) fs.writeFileSync(file, '', { flag: 'wx' });
}

function create(ctx, { base, pack, title, effectsOnly }) {
  if (!pack && effectsOnly) {
    const name = fresh(ctx.dir, title || 'Moves');
    return staged(ctx, name, stage => {
      put(stage, PACK_FILE, text({ name: String(title || name).slice(0, 80), customMoves: [{ name: 'New Strike', base: 33, key: 'move1' }] }));
      validate(ctx, name, stage);
      fs.renameSync(stage, folder(ctx.dir, name, false));
      return name + '/';
    });
  }
  const spec = packs.exportSpec(ctx.tables, Number(base));
  const name = pack || fresh(ctx.dir, title || spec.name + '-copy');
  const dest = folder(ctx.dir, name, !!pack);
  const entry = fresh(dest, spec.name);
  return staged(ctx, name, stage => {
    if (!pack) put(stage, PACK_FILE, text({ name: String(title || spec.name + ' (copy)').slice(0, 80), author: '', credits: '' }));
    put(stage, entry + '/' + ENTRY_FILE, text(spec));
    validate(ctx, name, stage, entry);
    if (pack) fs.renameSync(path.join(stage, entry), path.join(dest, entry));
    else fs.renameSync(stage, dest);
    return name + '/' + entry;
  });
}

function save(ctx, { key, spec, about, stamp }) {
  if (/^[^/]+\/$/.test(key)) {
    const pack = key.slice(0, -1), root = folder(ctx.dir, pack);
    return staged(ctx, pack, stage => {
      put(stage, PACK_FILE, text(about));
      validate(ctx, pack, stage);
      if (entryInfo(ctx, key).stamp !== stamp || folders(root).some(name => fs.existsSync(path.join(root, name, ENTRY_FILE))))
        throw new Error('The pack changed on disk. Reload before saving.');
      fs.renameSync(path.join(stage, PACK_FILE), path.join(root, PACK_FILE));
      return entryInfo(ctx, key);
    });
  }
  const { root, sub, pack, entry } = locate(ctx.dir, key);
  object(text(spec), ENTRY_FILE);
  object(text(about), PACK_FILE);
  const current = entryInfo(ctx, key);
  if (current.stamp !== stamp) throw new Error('The pack changed on disk. Reload before editing it again.');
  return staged(ctx, pack, stage => {
    // Only the definitions are changing. Keep the entry's assets and its siblings
    // available to the loader without copying large models into the editor.
    put(stage, PACK_FILE, text(about));
    put(stage, entry + '/' + ENTRY_FILE, text(spec));
    for (const sibling of folders(root)) {
      if (sibling === entry) continue;
      const data = readRegular(folder(root, sibling), ENTRY_FILE);
      if (data) put(stage, sibling + '/' + ENTRY_FILE, data);
    }
    for (const asset of current.files) put(stage, entry + '/' + asset, readRegular(sub, asset));
    // Shared definitions can invalidate another Pokémon that knows a move.
    const shared = ['customAbilities', 'customMoves'].some(k => JSON.stringify(about[k]) !== JSON.stringify(current.about[k]));
    validate(ctx, pack, stage, shared ? undefined : entry);
    if (entryInfo(ctx, key).stamp !== stamp) throw new Error('The pack changed on disk. Reload it to keep those changes.');
    const original = readRegular(sub, ENTRY_FILE);
    const target = path.join(sub, ENTRY_FILE);
    fs.renameSync(path.join(stage, entry, ENTRY_FILE), target);
    try {
      if (JSON.stringify(about) !== JSON.stringify(current.about)) fs.renameSync(path.join(stage, PACK_FILE), path.join(root, PACK_FILE));
    } catch (error) {
      fs.writeFileSync(target, original);
      throw error;
    }
    return entryInfo(ctx, key);
  });
}

function preview(ctx, key, spec, shiny) {
  const { sub } = locate(ctx.dir, key);
  const base = ctx.tables.species.find(row => row.national === Number(spec.base) || [row.name, row.fullName].some(n => n && n.toLowerCase() === String(spec.base).toLowerCase()));
  if (!base) throw new Error('Select a valid base Pokémon to preview the model.');
  const appearance = looks.appearance(spec);
  const own = file => readRegular(sub, file);
  const custom = (shiny && own(FILES.modelShiny)) || own(FILES.model);
  const body = own(FILES.body), rare = shiny && own(FILES.bodyShiny);
  const inherited = (!custom || !body) ? looks.fromBase(base, ctx.discLooks) : {};
  let pkx = custom || (shiny && inherited.modelShiny) || inherited.model;
  if (typeof pkx === 'string') pkx = fs.readFileSync(pkx);
  if (!pkx) throw new Error('The base model is unavailable. Make its generation’s models or add model.pkx.');
  const painted = looks.modelBytes(pkx, shiny ? appearance.shiny : appearance.normal, appearance.lighting);
  const sprite = rare || body || (shiny && inherited.bodyShiny) || inherited.body;
  const image = sprite && looks.spriteBytes(sprite, shiny ? appearance.shiny : appearance.normal, packs.decodePng);
  return { model: parseModel(painted), sprite: image ? 'data:image/png;base64,' + image.toString('base64') : null };
}

function importAsset(ctx, key, name, data) {
  if (!archive.inputs.has(name) || name === ENTRY_FILE) throw new Error('Choose an editable asset.');
  const { pack, sub } = locate(ctx.dir, key);
  if (name.endsWith('.pkx')) checkModel(data);
  if (name.endsWith('.png')) packs.decodePng(data);
  if (name.endsWith('.wav')) packs.readCry(data, { validateOnly: true });
  if (name.includes('-shiny') && !readRegular(sub, name.replace('-shiny', ''))) throw new Error('Add the regular appearance before adding the shiny one.');
  const dest = child(sub, name, false);
  if (dest.info) throw new Error('This file already exists. Move the original to a safe place before replacing it.');
  staged(ctx, pack, stage => {
    put(stage, name, data);
    fs.renameSync(path.join(stage, name), dest.file);
  });
}

module.exports = { reserveNumbers, catalogue, entryInfo, save, create, install, toggle, preview, importAsset, locate, folder, asName };
