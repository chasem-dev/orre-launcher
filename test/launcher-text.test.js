'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const port = require('../src/port');
const { LANGUAGES, normalize, translate, dialogs } = require('../src/launcher-text');

const spanish = text => translate(text, 'es');

test('the launcher is in English unless a language it has is chosen', () => {
  assert.equal(normalize(undefined), 'en');
  assert.equal(normalize('xx'), 'en');
  assert.equal(normalize('toString'), 'en');
  assert.equal(normalize('es'), 'es');
  assert.equal(translate('Settings', 'en'), 'Settings');
  assert.equal(translate('Settings', undefined), 'Settings');
  assert.equal(port.normalizeSettings({}, 'linux').launcherLanguage, 'en');
  assert.equal(port.normalizeSettings({ launcherLanguage: 'es' }, 'linux').launcherLanguage, 'es');
  assert.equal(port.normalizeSettings({ launcherLanguage: 'xx' }, 'linux').launcherLanguage, 'en');
});

test('texts, the parts filled in and texts put together are translated', () => {
  assert.equal(spanish('Settings'), 'Ajustes');
  assert.equal(spanish('  Settings\n'), '  Ajustes\n');
  assert.equal(spanish('Search\n   settings'), spanish('Search settings'));
  assert.equal(spanish('{0} selected'.replace('{0}', '12')), '12 seleccionados');
  assert.equal(spanish('Size: Small'), 'Tamaño: Pequeño');
  assert.equal(spanish('Settings · Quit'), `Ajustes · ${spanish('Quit')}`);
});

test('a text without a translation stays as it is', () => {
  for (const text of ['Zzyzx Qwerty', '', ' ', '42', 'https://example.com/settings']) assert.equal(spanish(text), text);
  assert.equal(translate(null, 'es'), null);
});

test('each translation fills in only what its English text has', () => {
  const slots = text => new Set([...text.matchAll(/\{#?(\d+)\}/g)].map(match => match[1]));
  for (const [code, { name, texts, contexts }] of Object.entries(LANGUAGES)) {
    assert.ok(name, code);
    for (const [english, translated] of Object.entries(texts)) {
      assert.ok(translated.trim(), `${code}: ${english}`);
      assert.equal(english, english.replace(/\s+/g, ' ').trim(), `${code}: looked up with single spaces`);
      for (const slot of slots(translated)) assert.ok(slots(english).has(slot), `${code}: {${slot}} in ${english}`);
    }
    for (const context of contexts) assert.equal(context.length, 3, `${code}: ${context}`);
  }
});

test("the system's dialogs are in the language chosen as they open", async () => {
  const shown = [];
  let code = 'en';
  const system = { showMessageBox: async (...args) => { shown.push(args); return { response: 1 }; } };
  const boxes = dialogs(system, () => code), window = {}, options = { title: 'Settings', buttons: ['Cancel', 'Zzyzx'], defaultId: 1 };
  assert.deepEqual(await boxes.showMessageBox(window, options), { response: 1 });
  code = 'es';
  await boxes.showMessageBox(window, options);
  assert.deepEqual(shown, [[window, options], [window, { title: 'Ajustes', buttons: ['Cancelar', 'Zzyzx'], defaultId: 1 }]]);
  assert.equal(options.title, 'Settings');
});
