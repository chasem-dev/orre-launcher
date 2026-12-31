'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const archive = require('../src/pack-archive');
const library = require('../src/pack-library');
const appearance = require('../src/pack-appearance');
const packs = require('../src/pokemon-packs');
const pokedex = require('../src/pokedex');

const temp = t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orre-library-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const spec = Buffer.from('{"base":1,"name":"Seed"}');

function context(t) {
  const row = Buffer.alloc(0x11c);
  row[0x30] = row[0x31] = 12;
  row[0x32] = 9;
  row[0xba] = 1;
  row.writeUInt16BE(33, 0xbc);
  row.writeUInt16BE(50, 0x84);
  const tables = {
    species: [{ id: 1, national: 1, name: 'Seed', row }, { id: 2, national: 2, name: 'Bud', row }],
    types: pokedex.TYPES.map(name => name.toLowerCase()),
    moves: new Map([['tackle', 33]]), abilities: new Map([['leaf', 9], ['bloom', 26]]),
    moveNames: new Map([[33, 'Tackle']]), abilityNames: new Map([[9, 'Leaf'], [26, 'Bloom']]), tmMoves: new Map(),
    headers: { body: Buffer.alloc(128, 1), face: Buffer.alloc(128, 2) }
  };
  return { dir: temp(t), tables, built: { moves: [], abilities: [] }, registry: { ids: {} } };
}

test('multi-entry edits use stable keys, validate references and survive ZIP import and disable/re-enable', t => {
  const ctx = context(t);
  const key = library.create(ctx, { base: 1, title: 'Leaf Garden!' });
  assert.equal(key, 'leaf-garden/seed');
  const next = library.create(ctx, { pack: 'leaf-garden', base: 2 });
  const edit = library.entryInfo(ctx, key);
  edit.spec.name = 'New Leaf';
  edit.spec.evolutions = [{ level: 18, into: next }];
  edit.spec.hiddenAbility = 'Bloom';
  edit.about.credits = 'The gardener';
  const saved = library.save(ctx, edit);
  assert.notEqual(saved.stamp, edit.stamp);
  assert.throws(() => library.save(ctx, edit), /changed on disk/);
  const loaded = packs.loadPacks(ctx.dir, ctx.tables, ctx.registry);
  assert.deepEqual(loaded.problems, []);
  assert.equal(loaded.pokemon.find(row => row.key === key).hidden, 26);
  const old = packs.previewStamp(ctx.dir);
  library.toggle(ctx, 'leaf-garden', false);
  assert.equal(library.catalogue(ctx).installed[0].enabled, false);
  assert.notEqual(packs.previewStamp(ctx.dir), old);
  assert.equal(packs.loadPacks(ctx.dir, ctx.tables, ctx.registry).pokemon.length, 0);
  library.toggle(ctx, 'leaf-garden', true);
  const zip = archive.zip(archive.readPack(ctx.dir, 'leaf-garden'));
  const other = context(t);
  library.install(other, zip, 'download.zip');
  assert.equal(library.entryInfo(other, key).about.credits, 'The gardener');
  assert.equal(library.catalogue(other).installed[0].entries.length, 2);
  assert.throws(() => library.install(other, zip, 'download.zip'), /already installed/);
  assert.deepEqual(library.entryInfo(other, key).spec, saved.spec);
});

test('failed edits and imports preserve the original pack and registry and remove their staging files', t => {
  const ctx = context(t), key = library.create(ctx, { base: 1, title: 'Seedlings' });
  const draft = library.entryInfo(ctx, key);
  draft.spec.stats.hp = 310;
  assert.throws(() => library.save(ctx, draft), /255/);
  assert.notEqual(library.entryInfo(ctx, key).spec.stats.hp, 310);
  const zip = archive.zip(new Map([['invalid/one/pokemon.json', Buffer.from('[]')]]));
  assert.throws(() => library.install(ctx, zip, 'one.zip'), /object/);
  assert.deepEqual(fs.readdirSync(ctx.dir), ['seedlings']);
  assert.deepEqual(ctx.registry, { ids: {} });
  assert.throws(() => library.locate(ctx.dir, 'seedlings/../seed'));
  assert.throws(() => library.importAsset(ctx, key, 'body.png', Buffer.from('bad')), /PNG/);
  assert.throws(() => library.importAsset(ctx, key, 'model.pkx', Buffer.alloc(10)), /PKX/);
});

test('archive exports only playable inputs and rejects bad paths, mixed packs, duplicates and damaged data', t => {
  const dir = temp(t), root = path.join(dir, 'garden', 'bud');
  fs.mkdirSync(path.join(root, 'originals'), { recursive: true });
  fs.writeFileSync(path.join(root, 'pokemon.json'), spec);
  fs.writeFileSync(path.join(root, 'originals', 'model.pkx'), 'private');
  fs.writeFileSync(path.join(root, 'notes.txt'), 'notes');
  const files = archive.readPack(dir, 'garden');
  assert.deepEqual([...files.keys()], ['garden/bud/pokemon.json']);
  const good = archive.zip(files);
  assert.deepEqual(archive.unpack(good).files.get('bud/pokemon.json'), spec);
  for (const path of ['../bud/pokemon.json', '/garden/bud/pokemon.json', 'garden/bud/../pokemon.json', 'garden/CON/pokemon.json',
    'garden\\bud\\pokemon.json', 'garden/other.exe', 'garden/Bud/pokemon.json', 'other/bud/pokemon.json']) {
    assert.throws(() => archive.unpack(archive.zip(new Map([...files, [path, spec]]))), undefined, path);
  }
  const broken = Buffer.from(good);
  broken[broken.readUInt32LE(broken.length - 6) + 16] ^= 1;
  assert.throws(() => archive.unpack(broken), /intact/);
  assert.throws(() => archive.unpack(Buffer.alloc(0)), /intact/);
  assert.throws(() => archive.unpack(archive.zip(new Map([['bud/pokemon.json', Buffer.alloc(262145)]])), 'pack'), /intact/);
});

test('hue rotation affects only colored opaque pixels and both the preview and the game use the same pixels', () => {
  const input = Buffer.from([255, 0, 0, 128, 14, 14, 14, 255, 0, 0, 255, 0]);
  assert.deepEqual([...appearance.rotate(input, 120)], [0, 255, 0, 128, 14, 14, 14, 255, 0, 0, 255, 0]);
  assert.deepEqual([...appearance.rotate(input, -120).subarray(0, 4)], [0, 0, 255, 128]);
  assert.equal(input[0], 255);
  const sprite = pokedex.png(3, 1, input);
  const files = { body: sprite };
  appearance.apply(files, { hue: 120, shinyHue: -120 }, {}, { decodePng: packs.decodePng });
  assert.deepEqual(files.body, appearance.spriteBytes(sprite, 120, packs.decodePng));
  assert.deepEqual([...packs.decodePng(files.bodyShiny).rgba.subarray(0, 4)], [0, 0, 255, 128]);
  assert.throws(() => appearance.appearance({ hue: 200 }), /180/);
  assert.throws(() => appearance.appearance({ lighting: 'unknown' }), /lighting/);
});

test('disc model colors and lighting are compiled without changing the originals', { skip: !process.env.COLO_TEST_DISC }, t => {
  const rom = process.env.COLO_TEST_DISC, tables = packs.readGameTables(rom);
  const ctx = { ...context(t), tables, discLooks: national => pokedex.discLooks(rom, national) };
  const key = library.create(ctx, { base: 1, title: 'Polar' });
  const info = library.entryInfo(ctx, key);
  info.spec.hue = 130;
  info.spec.lighting = 'unlit';
  library.save(ctx, info);
  const before = ctx.discLooks(1);
  const shown = library.preview(ctx, key, info.spec, false);
  assert.ok(shown.model.textures.length);
  assert.ok(shown.model.materials.every(material => !material.lit));
  const result = packs.loadPacks(ctx.dir, tables, ctx.registry, { discLooks: ctx.discLooks });
  assert.deepEqual(result.problems, []);
  assert.notDeepEqual(result.pokemon[0].assets.model, before.model);
  assert.equal(shown.sprite, 'data:image/png;base64,' + result.pokemon[0].images.body.toString('base64'));
  assert.equal(fs.existsSync(path.join(ctx.dir, key, 'model.pkx')), false);
});

function customContext(t) {
  const ctx = context(t);
  const row = Buffer.alloc(0x38);
  row[1] = 35;
  row.writeUInt16BE(35, 0x16);
  row.writeUInt16BE(33, 0x1c);
  ctx.tables.moveRows = [];
  ctx.tables.moveRows[33] = row;
  return ctx;
}

test('custom attacks keep save IDs, copy their base animation and travel with their abilities', t => {
  const ctx = customContext(t), fx = require('../src/pack-effects');
  const key = library.create(ctx, { base: 1, title: 'Snow' }), pack = key.split('/')[0];
  const draft = library.entryInfo(ctx, key);
  draft.about.customMoves = [{ key: 'bash', name: 'Boreal Bash', base: 33, accuracy: 100, pp: 22, power: 60, priority: -1, category: 1 }];
  draft.about.customAbilities = [{ name: 'Flurry', description: 'Boosts Normal moves.', effect: 0, typeId: 0, amount: 50 }];
  draft.spec.moves = [[1, 'Boreal Bash']];
  draft.spec.abilities = ['Flurry'];
  draft.spec.hiddenAbility = 'Flurry';
  library.save(ctx, draft);
  const loaded = packs.loadPacks(ctx.dir, ctx.tables, ctx.registry);
  assert.deepEqual(loaded.problems, []);
  const { custom, pokemon: [mon] } = loaded;
  assert.equal(mon.row[0x32], 235);
  assert.equal(mon.hidden, 235);
  assert.equal(mon.row.readUInt16BE(0xbc), fx.FIRST_MOVE);
  const move = custom.moves[0];
  assert.equal(move.row.readInt8(0), -1);
  assert.equal(move.row[1], 22);
  assert.equal(move.row.readUInt16BE(0x16), 60);
  assert.equal(move.row.readUInt16BE(0x1c), 33);
  assert.equal(ctx.tables.moveRows[33][1], 35);
  const rules = { categories: Buffer.alloc(355), generation: 4, features: 1, changed: [] };
  const built = fx.merge({ ...ctx.built, rules }, custom);
  assert.equal(rules.categories.length, 355);
  assert.equal(built.rules.categories[move.id], 1);
  const bytes = packs.compile({ ...built, customAbilities: custom.abilities });
  const at = bytes.indexOf('ABLT');
  assert.ok(at > 0);
  assert.equal(bytes.readUInt32BE(at + 4), 56);
  assert.deepEqual([...bytes.subarray(at + 8, at + 12)], [235, 0, 0, 50]);
  assert.ok(bytes.includes('Flurry'));
  packs.writeRegistry(ctx.dir, loaded.registry);
  ctx.registry = packs.readRegistry(ctx.dir);
  assert.equal(ctx.registry.moves[pack + '/bash'], move.id);
  library.toggle(ctx, pack, false);
  const other = library.create(ctx, { title: 'Aardvark', effectsOnly: true });
  assert.equal(library.entryInfo(ctx, other).effectsOnly, true);
  assert.equal(packs.loadPacks(ctx.dir, ctx.tables, ctx.registry).custom.moves[0].id, move.id + 1);
  library.toggle(ctx, pack, true);
  assert.equal(packs.loadPacks(ctx.dir, ctx.tables, ctx.registry).custom.moves.find(m => m.pack === pack).id, move.id);
  for (const row of [key, other]) {
    const zip = archive.zip(archive.readPack(ctx.dir, row.split('/')[0]));
    assert.equal(library.install(customContext(t), zip, 'test.zip'), row);
  }
});

test('invalid definitions cannot replace a pack or invalidate a sibling learnset', t => {
  const ctx = customContext(t);
  const key = library.create(ctx, { base: 1, title: 'Tide' }), pack = key.split('/')[0];
  const draft = library.entryInfo(ctx, key);
  for (const move of [{ base: 3333 }, { name: 'Tackle' }, { priority: 8 }, { power: 5000 }, { typeId: 9 }, { description: 'bad\ntext' }]) {
    draft.about.customMoves = [{ name: 'Break', base: 33, ...move }];
    assert.throws(() => library.save(ctx, draft));
  }
  draft.about.customMoves = [{ name: 'Break', base: 33 }];
  for (const ability of [{ effect: 6, amount: 1 }, { effect: 4, amount: 99 }, { effect: 2, amount: -1 }, { effect: 1, typeId: 9, amount: 5 }]) {
    draft.about.customAbilities = [{ name: 'Fall', ...ability }];
    assert.throws(() => library.save(ctx, draft));
  }
  delete draft.about.customAbilities;
  draft.spec.moves = [[1, 'Break']];
  library.save(ctx, draft);
  const sibling = library.entryInfo(ctx, library.create(ctx, { base: 2, pack }));
  sibling.about.customMoves = [];
  assert.throws(() => library.save(ctx, sibling), /Break/);
  assert.equal(library.entryInfo(ctx, key).about.customMoves[0].name, 'Break');
});

test('Mega forms attach to the original game species and keep their stone ID alongside saves', t => {
  const ctx = context(t), key = library.create(ctx, { base: 2, title: 'Forest' });
  const draft = library.entryInfo(ctx, key);
  draft.spec.name = 'Crown';
  draft.spec.types = ['Grass', 'Ice'];
  draft.spec.megaFrom = { from: 1, stone: 'Crownite', price: 8700 };
  library.save(ctx, draft);
  const first = packs.loadPacks(ctx.dir, ctx.tables, ctx.registry), form = first.pokemon[0];
  assert.deepEqual(first.problems, []);
  assert.equal(form.mega.from, 1);
  assert.equal(form.mega.national, 1);
  assert.equal(form.mega.item, 912);
  const bytes = packs.compile(first.pokemon), at = bytes.indexOf('MEGA');
  assert.ok(at > 0);
  assert.equal(bytes.readUInt32BE(at + 4), 64);
  assert.deepEqual(Array.from({ length: 5 }, (_, i) => bytes.readUInt16BE(at + 8 + i * 2)), [1, form.id, 912, 8700, 1]);
  assert.equal(bytes.readUInt16BE(at + 26), 0x0c0f);
  assert.ok(bytes.includes('Crownite'));
  packs.writeRegistry(ctx.dir, first.registry);
  const registry = packs.readRegistry(ctx.dir);
  assert.deepEqual(registry.stones, { [key]: 912 });
  const update = library.entryInfo(ctx, key);
  update.spec.megaFrom.stone = 'Bad\nName';
  assert.throws(() => library.save(ctx, update), /Mega Stone/);
  assert.equal(library.entryInfo(ctx, key).spec.megaFrom.stone, 'Crownite');
});

test('a pack coming in and out of use with a rule cannot renumber an unsaved story move', t => {
  const ctx = customContext(t);
  const active = { ...ctx.tables, types: [...ctx.tables.types, 'fairy'] };
  for (const [title, name, typeId] of [['Aqua', 'Frost Call', 18], ['Zest', 'Bravo Roar', 0]]) {
    const full = { ...ctx, tables: active };
    const key = library.create(full, { title, effectsOnly: true });
    const draft = library.entryInfo(full, key);
    draft.about.customMoves = [{ name, key: 'common', base: 33, typeId }];
    library.save(full, draft);
  }
  const numbers = library.reserveNumbers({ ...ctx, tables: active });
  const off = packs.loadPacks(ctx.dir, ctx.tables, numbers.registry);
  const on = packs.loadPacks(ctx.dir, active, numbers.registry);
  assert.equal(numbers.changed, true);
  assert.deepEqual(ctx.registry, { ids: {} });
  assert.deepEqual(off.custom.moves.map(m => m.name), ['Bravo Roar']);
  assert.equal(on.custom.moves.length, 2);
  assert.equal(off.custom.moves[0].id, on.custom.moves[1].id);
  assert.equal(off.custom.moves[0].ref, 'zest/common');
  assert.notEqual(off.custom.moves[0].id, on.custom.moves[0].id);
});
