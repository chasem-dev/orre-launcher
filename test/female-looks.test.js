'use strict';
// A female Pokémon's look in the Pokédex and the Pokémon editor, as the game shows it (src/pokemon-packs.js formModels,
// ownLooks, ownModels): Battle Revolution's female model to Arceus, the 3DS games' after, never a 3DS model beside a
// Battle Revolution or disc one.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

function main(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'female-looks-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const filename = path.resolve(__dirname, '../src/main.js');
  const localRequire = createRequire(filename);
  const electron = { ipcMain: { handle() {} }, clipboard: { writeText() {} }, protocol: { registerSchemesAsPrivileged() {}, handle() {} },
    app: { requestSingleInstanceLock: () => true, commandLine: { appendSwitch() {} }, on() {}, whenReady: () => ({ then() {} }), getPath: () => root },
    screen: { getPrimaryDisplay: () => ({ scaleFactor: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }), getDisplayMatching: () => ({ scaleFactor: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }), on() {} },
    BrowserWindow: class {} };
  const context = { require: id => id === 'electron' ? electron : localRequire(id), __dirname: path.dirname(filename),
    process: new Proxy(process, { get: (target, key) => key === 'on' ? () => {} : target[key] }), setTimeout, setInterval, module: { exports: {} } };
  vm.runInNewContext(`${fs.readFileSync(filename, 'utf8')}
    module.exports = { withUsumForms, withPbrForms, pokedexLook, editFormsCatalog, pbrModels, usumModels, setConfig: value => { config = value; } };`, context, { filename });
  return { ...context.module.exports, root };
}

const put = (dir, files) => {
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, byte] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), Buffer.alloc(0x140, byte));
};

test('Rotom appliances stay selectable without enabling Generation 4 or offering base Rotom', t => {
  const runtime = main(t);
  runtime.setConfig({ settings: { generationPokemon: [6] } });
  const ids = [753, 754, 755, 756, 757];
  const dex = ids.map(id => ({ id, national: 10000 + id }));
  const catalog = runtime.editFormsCatalog(dex);
  assert.deepEqual(Array.from(catalog.formFamilies.find(family => family.includes(753)) || []), ids);
  assert.equal(catalog.formNames[754], 'Rotom (Wash)');
  assert.equal(catalog.formBases[753], 479);
  assert.equal(dex.some(entry => entry.id === 505), false);
  runtime.setConfig({ settings: { generationPokemon: [4, 6] } });
  const enabled = runtime.editFormsCatalog([...dex, { id: 505, national: 479 }]);
  assert.deepEqual(Array.from(enabled.formFamilies.find(family => family.includes(753))), [505, ...ids]);
});

test('the Pokédex and the editor show a female Pokémon\'s Battle Revolution model to Arceus, and the 3DS one after', t => {
  const runtime = main(t);
  const repo = path.join(runtime.root, 'game');
  put(path.join(repo, 'host'), { 'packlooks.c': 0x20 });   // (a game that shows Replace all models)
  const settings = { generationPokemon: [4, 6] };
  runtime.setConfig({ repo, settings });
  // the 3DS conversion's female models: Pikachu (the disc's), Shinx (Battle Revolution's), Unfezant (its own)
  for (const national of [25, 403, 521]) {
    put(path.join(runtime.usumModels(), String(national), 'forms', 'female'), { 'model.pkx': 0x3d, 'model-shiny.pkx': 0x3e, 'body.png': 1 });
    fs.writeFileSync(path.join(runtime.usumModels(), String(national), 'forms', 'forms.json'),
      JSON.stringify([{ folder: 'female', name: 'Female', form: 0, female: true, kind: 'female' }]));
  }
  // Battle Revolution's female models of Pikachu and Shinx (Luxio's made before the converter made them)
  put(path.join(runtime.pbrModels(), '25'), { 'model.pkx': 0xa0, 'model-shiny.pkx': 0xa1, 'model-female.pkx': 0xa2, 'model-female-shiny.pkx': 0xa3 });
  put(path.join(runtime.pbrModels(), '403'), { 'model.pkx': 0xb0, 'model-female.pkx': 0xb2 });
  put(path.join(runtime.pbrModels(), '404'), { 'model.pkx': 0xb0 });

  const ids = entry => Array.from(entry.forms, form => form.id);   // (arrays of main.js's own context)
  const own = [{ id: 'model', label: 'Normal' }, { id: 'modelShiny', label: 'Shiny' }];
  assert.deepEqual(ids(runtime.withUsumForms({ national: 403, forms: own })), ['model', 'modelShiny'], 'Shinx: no 3DS female look');
  assert.deepEqual(ids(runtime.withUsumForms({ national: 521, forms: own })), ['model', 'modelShiny', 'form:female', 'form:female:shiny'], 'Unfezant: its own');
  assert.equal(runtime.withUsumForms({ national: 521, forms: own }).forms[2].note, 'How a female one looks. The game shows a female one with this model.');
  // (a Battle Revolution female look doesn't stand for the disc's own looks, Unown's letters: the 3DS forms still come)
  const female = [...own, { id: 'modelFemale', label: 'Female', title: 'Female look' }, { id: 'modelFemaleShiny', label: 'Shiny Female', title: 'Female look' }];
  assert.deepEqual(ids(runtime.withUsumForms({ national: 521, forms: female })).slice(4), ['form:female', 'form:female:shiny']);

  // the disc's Pikachu: its own looks, then with Replace all models Battle Revolution's, hers among them
  const disc = [{ national: 25, forms: [{ id: 'normal', label: 'Normal' }, { id: 'shiny', label: 'Shiny' }] }];
  assert.deepEqual(ids(runtime.withUsumForms(runtime.withPbrForms(disc)[0])), ['normal', 'shiny'], 'no 3DS female look, as the game shows the disc\'s model');
  runtime.setConfig({ repo, settings: { ...settings, pbrReplaceAll: true } });
  const replaced = runtime.withPbrForms(disc)[0];
  assert.deepEqual(ids(runtime.withUsumForms(replaced)), ['battle-revolution', 'battle-revolution-shiny', 'battle-revolution-female', 'battle-revolution-female-shiny']);
  assert.deepEqual(Array.from(replaced.forms.slice(2), form => [form.label, form.title]), [['Female', 'Female look'], ['Shiny Female', 'Female look']]);
  assert.equal(runtime.pokedexLook('25', 'battle-revolution-female-shiny').pkx[0], 0xa3);

  // the editor's Variant: Female model where the game has one
  const dex = [{ id: 25, national: 25 }, { id: 429, national: 403 }, { id: 430, national: 404 }, { id: 547, national: 521 }];
  const variants = () => runtime.editFormsCatalog(dex).variants;
  const female80 = list => (list || []).filter(each => each.value === 0x80).length;
  assert.deepEqual([25, 403, 404, 521].map(national => female80(variants()[national])), [1, 1, 0, 1], 'with Replace all models');
  runtime.setConfig({ repo, settings });
  assert.deepEqual([25, 403, 404, 521].map(national => female80(variants()[national])), [0, 1, 0, 1], 'without: Pikachu looks as on the disc');
});
