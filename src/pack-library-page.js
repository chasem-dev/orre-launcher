// The same pack definitions are used here, in the Pokédex and at launch.
import { createViewer } from './model-viewer.js';
import { openLibrary } from './shared-library-page.js';

const $ = id => document.getElementById(id);
const page = $('page-packs'), editor = $('packs-editor'), library = $('packs-list');
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const api = (action, input) => window.colo.packs(action, input);
const statNames = ['HP', 'Attack', 'Defense', 'Sp. Atk', 'Sp. Def', 'Speed'];
const tabs = { summary: 'Details', moves: 'Moves', evolutions: 'Evolution', model: 'Appearance', custom: 'Custom', about: 'Pack info' };
let data, entry, tab = 'summary', dirty = false, busy = false, visible = false, shiny = false;
let viewer, previewId = 0, previewTimer;
const packOf = () => data?.installed.find(pack => pack.entries.some(each => each.key === entry?.key));
const field = key => entry.spec[key] ?? entry.defaults[key];
const label = (name, html) => `<label><span>${escape(name)}</span>${html}</label>`;
const options = (all, value) => all.map(item => {
  const [id, text] = Array.isArray(item) ? item : [item, item];
  return `<option value="${escape(id)}"${String(value) === String(id) ? ' selected' : ''}>${escape(text)}</option>`;
}).join('');
const speciesOptions = id => options(data.species.map(row => [row.id, row.name]), id);
const baseNumber = base => data.species.find(row => String(row.id) === String(base) || row.name.toLowerCase() === String(base).toLowerCase())?.id;
const values = (id, rows) => `<datalist id="${id}">${rows.map(row => `<option value="${escape(row)}"></option>`).join('')}</datalist>`;
function status(message, problem = false) {
  $('packs-status').textContent = message;
  $('packs-status').classList.toggle('problem', problem);
}
function errorMessage(error) { return String(error?.message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); }
function discard() { return !dirty || window.confirm('Discard the unsaved changes to this Pokémon?'); }
function changed() {
  dirty = true;
  const save = editor.querySelector('[data-library="save"]');
  if (save) save.disabled = false;
  status('Unsaved changes in ' + entry.key);
}
function list() {
  const query = $('packs-search').value.toLowerCase().trim();
  library.innerHTML = data.installed.map(pack => {
    const entries = pack.entries.filter(row => [row.name, row.form, pack.name, pack.author, row.key].join(' ').toLowerCase().includes(query));
    if (!entries.length && query && !pack.name.toLowerCase().includes(query)) return '';
    return `<div class="pack-group"><div class="pack-heading">
      <span><b>${escape(pack.name)}</b><small>${pack.enabled ? 'Enabled' : 'Disabled'} · ${pack.entries[0]?.effectsOnly ? "Moves & abilities" : pack.entries.length + " Pokémon"}</small></span>
      <button class="se-link" type="button" data-toggle-pack="${escape(pack.pack)}">${pack.enabled ? 'Disable' : 'Enable'}</button>
      </div>${pack.issue ? `<p class="helper problem">${escape(pack.issue)}</p>` : ''}
      ${entries.map(row => `<button type="button" class="se-room pack-entry${row.key === entry?.key ? ' selected' : ''}" data-pack-key="${escape(row.key)}" aria-current="${row.key === entry?.key}">
        <span>${escape(row.name)}${row.form ? ' · ' + escape(row.form) : ''}</span><small>${row.issue ? 'Check' : row.id ? '#' + row.id : ''}</small></button>`).join('')}
      <button type="button" class="se-link pack-add" data-new-in="${escape(pack.pack)}">+ Add Pokémon</button></div>`;
  }).join('') || `<p class="helper pokedex-empty">${query ? 'No matching packs.' : 'No packs yet. Create your first one or import a ZIP.'}</p>`;
}

function details() {
  const { spec, defaults } = entry;
  const types = field('types') || [], abilities = field('abilities') || [];
  const select = (title, key, rows, value) => label(title, `<select data-spec="${key}">${options(rows, value)}</select>`);
  const number = (title, key, min, max, step = 1) => label(title, `<input type="number" data-spec="${key}" min="${min}" max="${max}" step="${step}" value="${escape(field(key))}">`);
  const statGroup = (key, name, min, max) => `<fieldset class="pack-stats"><legend>${name}${key === 'stats' ? ' · <output id="pack-total"></output>' : ''}</legend>
    ${data.stats.map((stat, i) => label(statNames[i], `<input type="number" data-stat="${stat}" data-group="${key}" min="${min}" max="${max}" value="${escape(spec[key]?.[stat] ?? defaults[key]?.[stat] ?? min)}">`)).join('')}</fieldset>`;
  const ability = (title, index, value) => label(title, `<input list="pack-abilities" autocomplete="off" placeholder="None" data-ability="${index}" value="${escape(value)}">`);
  return `<div class="pack-grid">
      ${label('Display name', `<input maxlength="32" title="Up to 32 characters. Saves keep a ten-character nickname." required data-spec="name" value="${escape(spec.name || defaults.name)}">`)}
      ${label('Form label', `<input maxlength="40" data-spec="form" placeholder="Optional" value="${escape(spec.form)}">`)}
      ${label('Base Pokémon', `<select data-spec="base">${speciesOptions(baseNumber(spec.base))}</select>`)}
      ${select('First type', 'type1', data.types, types[0])}
      ${select('Second type', 'type2', [['', 'None'], ...data.types], types[1])}
      ${select('Growth rate', 'growthRate', data.growth.map(key => [key, key.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase())]), field('growthRate'))}
      ${ability('First ability', '0', abilities[0])}${ability('Second ability', '1', abilities[1])}${ability('Hidden ability', 'hidden', spec.hiddenAbility)}
      ${values('pack-abilities', withCustom('customAbilities', data.abilities))}
    </div>
    ${statGroup('stats', 'Base stats', 1, 255)}${statGroup('evYield', 'EV yield', 0, 3)}
    <div class="pack-grid">
      ${number('Catch rate', 'catchRate', 1, 255)}${number('Base EXP', 'baseExp', 1, 65535)}${number('Friendship', 'baseFriendship', 0, 255)}
      ${number('Height (m)', 'height', 0.01, 100, 'any')}${number('Weight (kg)', 'weight', 0.01, 2000, 'any')}
      ${label('Female % or genderless', `<input data-spec="gender" value="${escape(field('gender'))}">`)}
    </div>
    ${label('Pokédex description', `<textarea data-spec="description" rows="3" maxlength="500" placeholder="Optional">${escape(spec.description)}</textarea>`)}
    <p class="helper">Later abilities, Fairy typing and hidden abilities follow the player’s battle rules.</p>`;
}

function moves() {
  const learned = field('moves') || [], machines = new Set(field('tms') || []);
  return `<div class="pack-section-title"><h3>Level-up moves · ${learned.length} / 60</h3>
    <button type="button" class="subtle se-small" data-library="add-move" ${learned.length >= 60 ? 'disabled' : ''}>+ Add move</button></div>
    ${values('pack-moves', withCustom('customMoves', data.moves))}
    <div class="pack-moves">${learned.map(([level, move], i) => `<div class="pack-move">
      <input type="number" min="1" max="100" required data-learn="${i}" aria-label="Level ${i + 1}" value="${escape(level)}">
      <input list="pack-moves" autocomplete="off" required data-move="${i}" aria-label="Move ${i + 1}" value="${escape(move)}">
      <button class="se-link" type="button" data-remove-move="${i}" aria-label="Remove move ${i + 1}" ${learned.length === 1 ? 'disabled' : ''}>×</button></div>`).join('')}</div>
    <div class="pack-section-title"><h3>TM and HM compatibility</h3><div class="se-tool-row">
    <button class="se-link" type="button" data-machines="all">All</button><button class="se-link" type="button" data-machines="none">None</button></div></div>
    <div class="pack-machines">${data.machines.map(({ code, name }) => `<label class="se-check"><input type="checkbox" data-machine="${code}" ${machines.has(code) ? 'checked' : ''}>${code} · ${escape(name)}</label>`).join('')}</div>`;
}

const methods = [['level', 'At level'], ['item', 'Use item'], ['heldItem', 'Hold item'], ['friendship', 'Friendship'],
  ['trade', 'Trade'], ['tradeItem', 'Trade holding item'], ['tradeFor', 'Trade for Pokémon'],
  ['knowsMove', 'Know a move'], ['withPokemon', 'In party'], ['beauty', 'Beauty']];
const levelRules = [
  ['', 'None'], ['gender:male', 'Male'], ['gender:female', 'Female'],
  ['stats:attack', 'Attack > Defense'], ['stats:equal', 'Attack = Defense'], ['stats:defense', 'Attack < Defense'],
  ['personality:1', 'First personality group'], ['personality:2', 'Second personality group'],
  ['partyType:Dark', 'Dark type in the party'], ['alongside:true', 'Appears alongside the evolution']
];
function evolutionFields(row, method) {
  const value = row[method === 'tradeItem' ? 'trade' : method];
  const extra = html => `<div class="pack-condition">${html}</div>`;
  const input = (attr, text, list = '') => `<input data-way-field="${attr}" required ${list ? `list="${list}"` : ''} value="${escape(text)}">`;
  if (method === 'level') {
    const condition = levelRules.find(([key]) => {
      const [field, expected] = key.split(':');
      return field && String(row[field]) === expected;
    })?.[0] || '';
    return label('Level', `<input type="number" min="1" max="100" data-way-field="level" required value="${escape(value)}">`)
      + extra(label('Additional condition', `<select data-way-field="condition">${options(levelRules, condition)}</select>`));
  }
  if (method === 'friendship') {
    return label('When', `<select data-way-field="friendship">${options([[true, 'Any time'], ['day', 'Day'], ['night', 'Night']], value)}</select>`)
      + (value === true ? extra(label('Known move type', `<select data-way-field="knowsType">${options([['', 'Any type'], ...data.types], row.knowsType || '')}</select>`))
        : extra('<p class="helper">Day and night never occur in these games.</p>'));
  }
  if (method === 'heldItem') return label('Held item', input('heldItem', value)) + extra(label('Minimum level',
    `<input data-way-field="level" type="number" min="1" max="100" placeholder="Any" value="${escape(row.level)}">`));
  if (method === 'trade') return '<span class="helper">Any trade</span>';
  if (method === 'beauty') return label('Beauty', `<input type="number" min="0" max="255" required data-way-field="beauty" value="${escape(value)}">`);
  if (method === 'knowsMove') return label('Move', input(method, value, 'pack-moves'));
  if (method === 'withPokemon' || method === 'tradeFor') return label('Pokémon', input(method, value, 'pack-targets'));
  return label('Item', input(method === 'tradeItem' ? 'trade' : method, value));
}
function evolutions() {
  const names = data.species.map(row => row.name);
  const entries = data.installed.flatMap(pack => pack.entries.map(row => row.key));
  const group = (key, title, max, into) => {
    const rows = field(key) || [];
    return `<section class="pack-evo" data-evo-group="${key}">
      <div class="pack-section-title"><h3>${title} · ${rows.length} / ${max}</h3><button type="button" class="subtle se-small" data-add-way="${key}" ${rows.length >= max ? 'disabled' : ''}>+ Add evolution</button></div>
      ${rows.map((row, i) => {
        const method = row.heldItem !== undefined ? 'heldItem' : row.tradeFor !== undefined ? 'tradeFor'
          : row.trade !== undefined && row.trade !== true ? 'tradeItem' : methods.find(([key]) => row[key] !== undefined)?.[0] || 'level';
        return `<div class="pack-way" data-way="${i}">
          ${label(into === 'into' ? 'Into Pokémon' : 'From Pokémon', `<input data-way-field="${into}" required list="${into === 'into' ? 'pack-targets' : 'pack-species'}" value="${escape(row[into])}">`)}
          ${label('Method', `<select data-way-field="method">${options(methods, method)}</select>`)}
          ${evolutionFields(row, method)}
          <button type="button" class="se-link" data-remove-way="${i}" aria-label="Remove evolution ${i + 1}">×</button>
        </div>`;
      }).join('') || '<p class="helper">No evolution set.</p>'}
    </section>`;
  };
  return `<p class="helper">These changes create branches for your pack. To replace an existing evolution on a game Pokémon, use Story editor → Evolve.</p>
    ${values('pack-targets', names.concat(entries))}${values('pack-species', names)}${values('pack-moves', withCustom('customMoves', data.moves))}
    <section class="se-branch">
      <div class="pack-section-title"><h3>Custom Mega Evolution</h3><button type="button" data-toggle-mega class="subtle small">${entry.spec.megaFrom ? 'Remove' : '+ Add Mega form'}</button></div>
      ${entry.spec.megaFrom ? `<div class="pack-grid">
        ${label('Evolves from', `<select data-mega="from">${speciesOptions(baseNumber(entry.spec.megaFrom.from))}</select>`)}
        ${label('New Mega Stone', `<input data-mega="stone" maxlength="15" required value="${escape(entry.spec.megaFrom.stone)}">`)}
        ${label('Shop price', `<input type="number" data-mega="price" required min="0" max="65535" value="${escape(entry.spec.megaFrom.price ?? 10000)}">`)}
      </div>` : ''}
      <p class="helper">Use this pack Pokémon’s appearance, types, ability and stats in battle. Give its stone to the original Pokémon in Story editor and turn on Mega Evolution in battle rules. HP stays the same.</p>
    </section>
    ${group('evolutions', 'Evolves into', 25, 'into')}${group('evolvesFrom', 'Game Pokémon that evolve into this one', 5, 'from')}`;
}

function model() {
  const { spec, files } = entry;
  const slider = (key, name, value) => label(name, `<div class="pack-hue"><input type="range" min="-180" max="180" step="1" data-spec="${key}" value="${escape(value)}"><output>${escape(value)}°</output></div>`);
  return `<div class="pack-looks">
      <div class="pack-stage"><canvas id="pack-canvas" aria-label="Drag to rotate the battle model"></canvas>
        <span id="pack-stage-status">Loading model…</span><img id="pack-sprite" hidden alt="">
        <div class="se-seg"><button type="button" data-shiny="0" class="${shiny ? '' : 'on'}">Regular</button><button type="button" data-shiny="1" class="${shiny ? 'on' : ''}">Shiny</button></div>
      </div>
      <div class="pack-paint">
        ${slider('hue', 'Regular hue', spec.hue ?? 0)}
        ${slider('shinyHue', 'Shiny hue', spec.shinyHue ?? spec.hue ?? 0)}
        ${label('Battle lighting', `<select data-spec="lighting">${options([['model', 'As modeled'], ['lit', 'Battle lights'], ['unlit', 'Even lighting']], spec.lighting || 'model')}</select>`)}
        <button type="button" class="subtle se-small" data-library="clear-looks">Reset appearance</button>
        <p class="helper">Drag the model to turn it. Colors also apply to the sprites. The original files stay untouched.</p>
      </div></div>
    <h3>Model, sprites and cry</h3><p class="helper">Without a file of its own, this Pokémon uses its base’s appearance and cry. Models use the Colosseum PKX format.</p>
    <div class="pack-assets">${['model.pkx', 'model-shiny.pkx', 'body.png', 'body-shiny.png', 'face.png', 'face-shiny.png', 'cry.wav'].map(file =>
      `<div class="pack-asset"><span>${file}</span><button type="button" class="se-link" data-asset="${file}">${files.includes(file) ? 'Export' : 'Add file'}</button></div>`).join('')}</div>`;
}
// Shared by every Pokémon in a pack. A move's key, unlike its label,
// stays fixed when the player renames it.
function definitions(kind) {
  return Array.isArray(entry.about[kind]) ? entry.about[kind].filter(def => def && typeof def === 'object') : [];
}
function withCustom(kind, names) {
  const prefix = packOf().pack + '/';
  return [...definitions(kind).map(def => def.name), ...names, ...data[kind].filter(name => !name.startsWith(prefix))];
}

function custom() {
  const types = data.statTypes.map((type, id) => [id, type]).filter(([id]) => id !== 9);
  const bases = data.templates.map(row => [row.id, row.name]);
  const targets = ['Selected target', 'Depends on effect', 'Whole field', 'Random foe', 'Both foes', 'User', 'Everyone else', 'Opposing side'];
  const rows = (group, title, labelText) => {
    const ability = group === 'customAbilities';
    return `<div class="pack-section-title"><h3>${title}</h3>
      <button type="button" class="subtle small" data-add-def="${group}">+ Add ${labelText}</button></div>`
      + definitions(group).map((def, i) => {
        const base = data.templates.find(move => move.id === def.base) || {};
        const attr = key => `data-def="${key}" data-def-index="${i}" data-def-kind="${group}"`;
        const select = (title, key, list, fallback) => label(title, `<select ${attr(key)}>${options(list, def[key] ?? fallback ?? base[key])}</select>`);
        const numeric = (title, key, min, max) => label(title, `<input type="number" required min="${min}" max="${max}" ${attr(key)} value="${escape(def[key] ?? base[key])}">`);
        return `<section class="pack-definition">
          <div class="pack-grid">
            ${label('Name in game', `<input required maxlength="15" ${attr('name')} value="${escape(def.name)}">`)}
            ${ability ? select('Effect', 'effect', data.effects.map((s, index) => [index, s])) : select('Base move & animation', 'base', bases)}
            ${ability && def.effect >= 2 ? '' : select('Type', 'typeId', types)}
            ${ability ? numeric('Power change %', 'amount', 1, def.effect === 1 || def.effect >= 4 ? 90 : 200) : `
              ${numeric('Power', 'power', 0, 500)}${numeric('PP', 'pp', 1, 64)}${numeric('Accuracy %', 'accuracy', 0, 100)}
              ${select('Category with split', 'category', [['', 'Use base move'], [1, 'Physical'], [2, 'Special']], '')}
              ${select('Effect from', 'effectOf', [['', 'Use base move'], ...bases], '')}
              ${numeric('Effect chance %', 'chance', 0, 100)}
              ${numeric('Priority', 'priority', -7, 5)}
              ${select('Target', 'target', targets.map((s, id) => [id, s]))}
              ${select('Contact', 'contact', [[1, 'Yes'], [0, 'No']])}
              ${select('Blocked by Protect', 'protect', [[1, 'Yes'], [0, 'No']])}`}
          </div>
          ${label('Description in game', `<input maxlength="${ability ? 32 : 120}" ${attr('description')} value="${escape(def.description)}">`)}
          <button type="button" class="se-link" data-remove-def="${group}" data-index="${i}">Remove ${labelText}</button>
        </section>`;
      }).join('');
  };
  return `<p class="helper">These definitions belong to the whole pack. ${entry.effectsOnly
    ? 'Use the moves in Story editor, or enter ' + escape(packOf().pack) + '/Name in another pack.'
    : 'Choose abilities under Details and teach moves under Moves. Other packs can use ' + escape(packOf().pack) + '/Name.'}</p>
    ${rows('customAbilities', 'Custom abilities', 'ability')}
    <p class="helper">A boost adds power to your attacks. Resistance reduces incoming power. Up to 20 abilities can be enabled at once.</p>
    ${rows('customMoves', 'Custom moves', 'move')}
    <p class="helper">A new move uses its base animation, with the stats and effect above. Special behavior tied to the original move’s number may differ.</p>`;
}

function editDefinition(input) {
  const { def: field, defKind, defIndex } = input.dataset;
  const def = entry.about[defKind][defIndex];
  if (field === 'name' || field === 'description') def[field] = input.value;
  else if (input.value === '' && input.tagName === 'SELECT') delete def[field];
  else def[field] = input.value === '' ? null : Number(input.value);
  if (field === 'base' || field === 'effect') render();
}
function changeDefinitions(ds) {
  const group = ds.addDef || ds.removeDef;
  const list = entry.about[group] ||= [];
  if (ds.removeDef) list.splice(Number(ds.index), 1);
  else {
    const key = crypto.randomUUID();
    list.push(group === 'customMoves' ? { key, name: '', base: 33 } : { key, name: '', typeId: 0, amount: 50, effect: 0 });
  }
  changed();
  render();
  if (ds.addDef) [...editor.querySelectorAll(`[data-def-kind="${group}"][data-def="name"]`)].at(-1)?.focus();
}

function about() {
  return `<p class="helper">Shared by all Pokémon in this pack. The folder name stays the same to keep this pack connected to your saves.</p>
    ${['name', 'author', 'credits'].map(key => label(key === 'name' ? 'Pack name' : key === 'author' ? 'Author' : 'Credits',
      `<input type="text" data-about="${key}" maxlength="${key === 'credits' ? 300 : 80}" value="${escape(entry.about[key])}">`)).join('')}
    <p class="helper">The exported ZIP contains definitions and the model, sprite and cry files you added. Only share files you have permission to distribute. Copies kept in originals/ stay here.</p>
    ${entry.effectsOnly ? '' : '<button type="button" class="subtle" data-library="entry-folder">Open Pokémon folder</button>'}`;
}

function stopViewer() {
  clearTimeout(previewTimer);
  previewId++;
  viewer?.dispose();
  viewer = null;
}
function preview() {
  clearTimeout(previewTimer);
  const id = ++previewId;
  previewTimer = setTimeout(async () => {
    const note = $('pack-stage-status');
    try {
      const result = await api('preview', { key: entry.key, spec: entry.spec, shiny });
      if (!visible || id !== previewId) return;
      const sprite = $('pack-sprite');
      sprite.hidden = !result.sprite;
      if (result.sprite) sprite.src = result.sprite;
      viewer ||= createViewer($('pack-canvas'));
      viewer.setModel(result.model, result.clip);
      viewer.setPaused(true);
      note.hidden = true;
    } catch (error) {
      if (id === previewId) { note.textContent = errorMessage(error); note.hidden = false; }
    }
  }, 125);
}
function statTotal() {
  const total = $('pack-total');
  if (total) total.textContent = [...editor.querySelectorAll('input[data-group="stats"]')].reduce((n, input) => n + Number(input.value), 0);
}
function render() {
  stopViewer();
  list();
  if (!entry) {
    editor.innerHTML = `<div class="se-empty"><h2>Start with a base Pokémon</h2><p>Make a new species or a form, then edit its moves and appearance.</p>
      <div class="se-tool-row"><button type="button" data-library="new">Create pack</button><button class="subtle" type="button" data-library="import">Import ZIP</button></div></div>`;
    return;
  }
  const pack = packOf(), row = pack.entries.find(row => row.key === entry.key);
  const sections = entry.effectsOnly ? { custom: 'Custom', about: 'Pack info' } : tabs;
  if (!sections[tab]) tab = 'custom';
  editor.innerHTML = `<div class="se-room-head"><div><small class="se-crumb">${escape(pack.name)} · ${pack.enabled ? 'Enabled' : 'Disabled'}</small>
    <h2>${escape(entry.effectsOnly ? 'Moves & abilities' : entry.spec.name || entry.spec.base)}${entry.spec.form ? ' · ' + escape(entry.spec.form) : ''}</h2></div>
    <div class="se-tool-row"><button type="button" class="subtle" data-library="export">Export pack</button>
    <button type="button" data-library="save" ${dirty ? '' : 'disabled'}>Save changes</button></div></div>
    ${row.issue ? `<p class="helper problem">${escape(row.issue)}</p>` : ''}
    <div class="se-seg pack-tabs" role="tablist">${Object.entries(sections).map(([id, name]) => `<button role="tab" type="button" data-pack-tab="${id}" aria-selected="${tab === id}" class="${tab === id ? 'on' : ''}">${name}</button>`).join('')}</div>
    <form class="se-card pack-form">${({ summary: details, moves, evolutions, model, custom, about })[tab]()}</form>`;
  statTotal();
  if (tab === 'model') preview();
}
async function select(key, reset = true) {
  if (reset) { tab = 'summary'; shiny = false; }
  try { entry = key ? await api('entry', { key }) : null; }
  catch (error) {
    stopViewer();
    entry = null;
    dirty = false;
    list();
    editor.innerHTML = `<div class="se-empty"><h2>${escape(key)}</h2><p>${escape(errorMessage(error))}</p>
      <p class="helper">Correct this file and reload, or select another Pokémon.</p>
      <button type="button" class="subtle" data-library="folder">Open packs folder</button></div>`;
    status('This pack could not be opened.', true);
    return;
  }
  dirty = false;
  editor.scrollTop = 0;
  render();
  status(entry ? entry.key + ' · Changes apply the next time you play.' : 'Create a pack or drop a ZIP here.');
}
async function reload(wanted, reset = true) {
  data = await api('list');
  const entries = data.installed.flatMap(pack => pack.entries);
  list();
  await select((entries.find(row => row.key === wanted) || entries.find(row => !row.issue) || entries[0])?.key, reset);
}
async function save() {
  if (!editor.querySelector('form')?.reportValidity()) return false;
  entry = await api('save', entry);
  dirty = false;
  data = await api('list');
  render();
  status('Saved ' + entry.key + '.');
  return true;
}
async function run(action) {
  if (busy) return;
  busy = true;
  editor.inert = true;
  try { await action(); }
  catch (error) { status(errorMessage(error), true); }
  finally { busy = false; editor.inert = false; }
}
async function importZip(file) {
  if (!discard()) return;
  const key = await api('import', { file });
  if (key) { await reload(key); status('Installed ' + packOf().name + '.'); }
}
function create(pack) {
  if (!discard()) return;
  const dialog = $('packs-create');
  dialog.innerHTML = `<form>
    <small class="se-crumb">${pack ? escape(pack) : 'Pokémon packs'}</small><h2>${pack ? 'Add a Pokémon' : 'New pack'}</h2>
    ${pack ? '' : label('Pack name', '<input name="title" required maxlength="80" placeholder="My Pokémon pack">')}
    ${pack ? '' : '<label class="pack-effects-check"><input type="checkbox" name="effectsOnly"> Start with moves and abilities only</label>'}
    ${label('Base Pokémon', `<input type="text" name="species" required list="pack-create-list" autocomplete="off" placeholder="Search by name"><datalist id="pack-create-list">${data.species.map(row => `<option value="${escape(row.name)}"></option>`).join('')}</datalist>`)}
    <p class="helper">Start from the base’s stats, types, moves and evolutions. This creates a separate Pokémon.</p>
    <div class="se-tool-row"><button type="button" class="subtle">Cancel</button><button type="submit">${pack ? 'Add Pokémon' : 'Create pack'}</button></div></form>`;
  dialog.querySelector('button').onclick = () => dialog.close();
  const form = dialog.querySelector('form');
  if (!pack) form.elements.effectsOnly.onchange = () => {
    form.elements.species.disabled = form.elements.effectsOnly.checked;
    form.querySelector('.helper').hidden = form.elements.effectsOnly.checked;
  };
  form.onsubmit = event => {
    event.preventDefault();
    const form = event.target, input = form.elements.species, base = baseNumber(input.value);
    if (!input.disabled && !base) { input.setCustomValidity('Choose a Pokémon from the list.'); input.oninput = () => input.setCustomValidity(''); input.reportValidity(); return; }
    const title = form.elements.title?.value;
    dialog.close();
    run(async () => reload(await api('create', { base, pack, title, effectsOnly: input.disabled })));
  };
  dialog.showModal();
}

function edit(input) {
  if (!entry || busy) return;
  const ds = input.dataset;
  const { spec } = entry;
  const value = ['number', 'range'].includes(input.type) ? input.valueAsNumber : input.value;
  if (ds.mega) spec.megaFrom[ds.mega] = ds.mega === 'stone' ? value : Number(value);
  else if (ds.def) editDefinition(input);
  else if (ds.about) entry.about[ds.about] = value;
  else if (ds.spec) {
    const key = ds.spec;
    if (key === 'type1' || key === 'type2') spec.types = [...editor.querySelectorAll('[data-spec^="type"]')].map(e => e.value).filter(Boolean);
    else if (key === 'gender') spec.gender = value === 'genderless' ? value : Number(value);
    else if (key === 'base') spec.base = Number(value);
    else if (value === '') delete spec[key];
    else spec[key] = value;
    if (input.type === 'range') {
      input.nextElementSibling.textContent = value + '°';
      shiny = key === 'shinyHue';
      if (key === 'hue' && spec.shinyHue === undefined) {
        const rare = editor.querySelector('[data-spec="shinyHue"]');
        rare.value = value;
        rare.nextElementSibling.textContent = value + '°';
      }
      for (const button of editor.querySelectorAll('[data-shiny]')) button.classList.toggle('on', Boolean(Number(button.dataset.shiny)) === shiny);
    }
    if (tab === 'model') preview();
  } else if (ds.stat) {
    (spec[ds.group] ||= {})[ds.stat] = value;
    statTotal();
  } else if (ds.ability === 'hidden') {
    if (value) spec.hiddenAbility = value; else delete spec.hiddenAbility;
  } else if (ds.ability !== undefined) spec.abilities = [...editor.querySelectorAll('[data-ability]:not([data-ability="hidden"])')].map(e => e.value).filter(Boolean);
  else if (ds.learn !== undefined || ds.move !== undefined) {
    spec.moves ||= structuredClone(field('moves'));
    spec.moves[Number(ds.learn ?? ds.move)][ds.learn !== undefined ? 0 : 1] = value;
  } else if (ds.machine) spec.tms = [...editor.querySelectorAll('[data-machine]:checked')].map(e => e.dataset.machine);
  else if (ds.wayField) {
    const group = input.closest('[data-evo-group]').dataset.evoGroup;
    spec[group] ||= structuredClone(field(group));
    const i = Number(input.closest('[data-way]').dataset.way), row = spec[group][i];
    if (ds.wayField === 'method') {
      const key = group === 'evolutions' ? 'into' : 'from';
      const rule = value === 'tradeItem' ? { trade: '' } : value === 'tradeFor' ? { trade: true, tradeFor: '' }
        : { [value]: ({ level: 16, trade: true, friendship: true, beauty: 170 })[value] ?? '' };
      spec[group][i] = { [key]: row[key], ...rule };
      render();
    } else if (ds.wayField === 'condition') {
      for (const [key] of levelRules) if (key) delete row[key.split(':')[0]];
      if (value) {
        const [key, target] = value.split(':');
        row[key] = key === 'personality' ? Number(target) : target === 'true' ? true : target;
      }
    } else if (ds.wayField === 'friendship') {
      row.friendship = value === 'true' ? true : value;
      delete row.knowsType;
      render();
    } else if ((ds.wayField === 'level' && row.heldItem !== undefined && input.value === '') || (ds.wayField === 'knowsType' && !value)) {
      delete row[ds.wayField];
    } else row[ds.wayField] = value;
  } else return;
  changed();
}

page.addEventListener('input', event => { if (event.target.closest('.pack-form')) edit(event.target); });
page.addEventListener('submit', event => { if (event.target.closest('.pack-form')) { event.preventDefault(); run(save); } });
$('packs-search').oninput = list;
page.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || button.closest('dialog')) return;
  const ds = button.dataset, action = ds.library;
  run(async () => {
    if (action === 'folder') await window.colo.openPokemonPacks();
    else if (action === 'reload') { if (discard()) await reload(entry?.key); }
    else if (action === 'import') await importZip();
    else if (action === 'shared') {
      if (dirty && !await save()) return;
      const pack = packOf();
      const sharedEntry = await openLibrary(page, { kind: 'pack', source: pack?.pack, title: pack?.name });
      if (sharedEntry) {
        await reload(await api('import', { sharedEntry }));
        status('Installed ' + packOf().name + '.');
      }
    }
    else if (action === 'new' || ds.newIn) create(ds.newIn);
    else if (ds.packKey) { if (entry?.key !== ds.packKey && discard()) await select(ds.packKey); }
    else if (ds.togglePack) {
      if (!discard()) return;
      const pack = data.installed.find(pack => pack.pack === ds.togglePack);
      if (pack.enabled && !window.confirm('Disable this pack? Pokémon from it will be unavailable until you enable it again. Its reserved save IDs stay in place.')) return;
      await api('toggle', { pack: pack.pack, enabled: !pack.enabled });
      await reload(entry?.key);
    } else if (!entry) return;
    else if (ds.packTab) { tab = ds.packTab; render(); editor.scrollTop = 0; }
    else if (ds.addDef || ds.removeDef) changeDefinitions(ds);
    else if (action === 'save') await save();
    else if (action === 'export') {
      if (dirty && !await save()) return;
      const name = await api('export', { pack: packOf().pack });
      if (name) status('Exported ' + name + '.');
    } else if (action === 'entry-folder') await api('folder', { key: entry.key });
    else if (ds.shiny) { shiny = Boolean(Number(ds.shiny)); render(); }
    else if (ds.asset) {
      const has = entry.files.includes(ds.asset);
      const result = await api(has ? 'exportAsset' : 'addAsset', { key: entry.key, name: ds.asset });
      if (!result) return;
      if (!has) { entry.files.push(ds.asset); render(); }
      status((has ? 'Exported ' : 'Added ') + ds.asset + '.');
    } else {
      const { spec } = entry;
      if (action === 'add-move' || ds.removeMove !== undefined) {
        spec.moves ||= structuredClone(field('moves') || []);
        if (action === 'add-move') spec.moves.push([spec.moves.at(-1)?.[0] || 1, '']);
        else spec.moves.splice(Number(ds.removeMove), 1);
      } else if (ds.machines) spec.tms = ds.machines === 'all' ? data.machines.map(row => row.code) : [];
      else if (ds.addWay || ds.removeWay !== undefined) {
        const key = button.closest('[data-evo-group]').dataset.evoGroup;
        spec[key] ||= structuredClone(field(key) || []);
        if (ds.addWay) spec[key].push({ [key === 'evolutions' ? 'into' : 'from']: '', level: 16 });
        else spec[key].splice(Number(ds.removeWay), 1);
      } else if (ds.toggleMega !== undefined) {
        if (spec.megaFrom) delete spec.megaFrom;
        else spec.megaFrom = { from: baseNumber(spec.base), stone: String(spec.name || entry.defaults.name).replace(/[^A-Za-z]/g, '').slice(0, 11) + 'ite', price: 10000 };
      } else if (action === 'clear-looks') { delete spec.hue; delete spec.shinyHue; delete spec.lighting; }
      else return;
      changed();
      render();
      if (action === 'add-move') [...editor.querySelectorAll('[data-move]')].at(-1)?.focus();
    }
  });
});
page.addEventListener('dragover', event => { event.preventDefault(); event.stopPropagation(); page.classList.add('drag-over'); });
page.addEventListener('dragleave', event => { if (!page.contains(event.relatedTarget)) page.classList.remove('drag-over'); });
page.addEventListener('drop', event => {
  event.preventDefault();
  event.stopPropagation();
  page.classList.remove('drag-over');
  if (event.dataTransfer.files.length !== 1) { status('Drop one Pokémon pack ZIP at a time.', true); return; }
  run(() => importZip(window.colo.droppedPath(event.dataTransfer.files[0])));
});
window.coloPacks = {
  show() {
    visible = true;
    if (dirty) { render(); return; }
    run(() => reload(entry?.key, false));
  },
  hide() { visible = false; stopViewer(); }
};
