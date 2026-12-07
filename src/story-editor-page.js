// The Story editor's page: the story's places in the order the player reaches them, each room's trainers with their
// teams as the version chosen at the top changes them, the Shadow Pokémon, and the shops. Every change is saved a moment
// after it's made (the main process checks each value against the disc: story-edits.js normalizeVersion).
//
// A trainer met more than once in a room is one card with a button for each battle. A battle the game plays once its
// Shadow Pokémon is snagged (the same team, another Pokémon in its place) is the same battle's "Already snagged" side,
// and while the two teams match, a change to one goes to the other too. A Shadow Pokémon is one Pokémon wherever it's
// met, so a change to it shows in every battle it's in. The version marked to play with is what the game's story uses.

import { portraitHtml, fillPortraits } from './trainer-portraits.js';

const $ = id => document.getElementById(id);
const message = error => String(error?.message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const SAVE_DELAY = 400;
const TEAM = 6;
const NEW_NAME = 'My edits';
const STAT_SHORT = ['HP', 'Atk', 'Def', 'SpA', 'SpD', 'Spe'];
const RESULTS = 120;

let state = null;          // { game, data, versions, active, takesEdits }
let visible = false, loading = null, view = 'places';
let room = null, openAreas = new Set(), shadowId = null, shopId = null;
let open = null;           // the member whose fields are shown: { card, key, k }
const cardStates = new Map(), unlinked = new Set();
let currentId = null, saveTimer = null, saving = Promise.resolve(), statusTimer = null;
let options = null;        // the <option> lists, made once per disc
let lookup = null;         // id -> thing maps, and where everything is

const escape = text => String(text ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fields = member => member && { species: member.species, level: member.level, item: member.item, moves: member.moves, ability: member.ability,
  nature: member.nature, gender: member.gender, ivs: member.ivs, evs: member.evs, shadowMoves: member.shadowMoves, addShadow: member.addShadow ? true : undefined };
// (two paired teams match whether or not one has a Pokémon made a Shadow Pokémon: the team after it's snagged hasn't)
const matchFields = member => member && { ...fields(member), shadowMoves: member.addShadow ? undefined : member.shadowMoves, addShadow: undefined };
const clone = value => JSON.parse(JSON.stringify(value));
const newId = () => `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const selectedKey = () => `orre-story-editor-${state?.game}`;
const roomKey = () => `orre-story-room-${state?.game}`;
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const ordinal = n => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

function setStatus(text, kind = '') {
  const status = $('story-status');
  status.textContent = text;
  status.dataset.kind = kind;
  clearTimeout(statusTimer);
  if (text && kind === 'saved') statusTimer = setTimeout(() => { if (status.textContent === text) setStatus(baseStatus()); }, 2500);
}

function baseStatus() {
  if (!state) return '';
  const version = current();
  if (!state.takesEdits) return 'This version of the game can\'t play story edits yet. Update the game (Play page) to play with them.';
  if (!version) return 'Change any trainer\'s Pokémon or any shop to start a version of your own. The game plays as the disc has it until then.';
  const { trainers, shadows, shops } = version.summary || { trainers: 0, shadows: 0, shops: 0 };
  const parts = [plural(trainers, 'trainer'), `${shadows} Shadow Pokémon`, plural(shops, 'shop')];
  const playing = state.active === version.id ? 'You play with this version, except in online co-op, which plays the disc as it is.' : state.active ? 'You play with another version.' : 'You play without edits: turn on Play with this version to use it.';
  return `${parts.join(', ')} changed. ${playing}`;
}

const current = () => state?.versions.find(version => version.id === currentId) || null;

// ---- loading ----
async function load() {
  if (loading) return loading;
  loading = (async () => {
    try {
      $('story-loading')?.removeAttribute('hidden');
      const next = await window.colo.storyEditor();
      const sameDisc = state && state.game === next.game && state.data.trainers.length === next.data.trainers.length;
      state = next;
      if (!sameDisc) { prepare(); cardStates.clear(); unlinked.clear(); open = null; shadowId = null; shopId = null; room = null; }
      const remembered = localStorage.getItem(selectedKey());
      currentId = state.versions.some(version => version.id === currentId) ? currentId
        : state.versions.some(version => version.id === remembered) ? remembered : state.active || state.versions[0]?.id || null;
      if (!room || !lookup.rooms.has(room)) {
        const saved = localStorage.getItem(roomKey());
        room = lookup.rooms.has(saved) ? saved : lookup.firstRoom;
      }
      if (room) openAreas.add(lookup.rooms.get(room).area.key);
      renderAll();
    } catch (error) {
      state = null;
      $('story-list').innerHTML = '';
      $('story-detail').innerHTML = `<div class="se-loading"><span>${escape(message(error))}</span></div>`;
      setStatus('');
    } finally { loading = null; }
  })();
  return loading;
}

// The later games' held items (main.js storyLaterLists `group`): each group's heading, and the settings that put it in the
// game (the game has these items only under them: host/gen4.c colo_gen4_item_row)
const ITEM_GROUPS = [
  ['gen4', 'Generation 4 items', 'Diamond and Pearl (Gen 4) battle rules or later'],
  ['gen6', 'Generation 5 and 6 items', 'X and Y (Gen 6) battle rules or later, or the Gen 6 items rule'],
  ['mega', 'Mega Stones', 'X and Y (Gen 6) battle rules or later, or the Mega Evolution rule'],
  ['z', 'Z-Crystals', 'Sun and Moon (Gen 7) battle rules, or the Z-Moves rule'],
  ['gen7', 'Generation 7 items', 'Sun and Moon (Gen 7) battle rules, or the Gen 7 items rule']
];
// What a later item needs to be held in battle, or '' for one it is now (an older game takes none of them)
function itemNeeds(item) {
  if (!item?.group || item.available !== false) return '';
  if (!shadowsTaken()) return 'an update of the game (Play page)';
  return ITEM_GROUPS.find(([key]) => key === item.group)?.[2] || 'later battle rules';
}
// The Held item list: the disc's items, then the later games' by group, every one of them to choose (one the settings
// leave out now stays in the version and is held once they put it in: compileEdits leaves it out until then)
function itemOptions(discItems, laterItems) {
  const sorted = list => [...list].sort((a, b) => a.name.localeCompare(b.name));
  const optionsOf = list => sorted(list).map(item => `<option value="${item.id}">${escape(item.name)}</option>`).join('');
  const groups = ITEM_GROUPS.map(([key, label]) => [label, laterItems.filter(item => item.group === key)]).filter(([, list]) => list.length);
  if (!groups.length) return '<option value="0">No item</option>' + optionsOf(discItems);
  return `<option value="0">No item</option><optgroup label="${state.data.game === 'xd' ? 'XD' : 'Colosseum'}'s items">${optionsOf(discItems)}</optgroup>`
    + groups.map(([label, list]) => {
      const off = list.every(item => item.available === false);
      return `<optgroup label="${escape(off ? `${label} (held with ${itemNeeds(list[0])})` : label)}">${optionsOf(list)}</optgroup>`;
    }).join('');
}

// A Poké Dollar shop's Add list (story-edits.js takesLaterItems): the disc's items, then the later games' with a price
// by group, every one of them to choose (one the settings leave out now isn't sold until they put it in: compileEdits)
const takesLaterItems = shop => shop?.kind === 0 || shop?.kind === 6;
function laterShopOptions(discItems, laterItems) {
  const sorted = list => [...list].sort((a, b) => a.name.localeCompare(b.name));
  const optionsOf = list => sorted(list).map(item => `<option value="${item.id}">${escape(item.name)} · ₽${item.price}</option>`).join('');
  const groups = ITEM_GROUPS.map(([key, label]) => [label, laterItems.filter(item => item.group === key && item.price > 0)]).filter(([, list]) => list.length);
  if (!groups.length) return optionsOf(discItems);
  return `<optgroup label="${state.data.game === 'xd' ? 'XD' : 'Colosseum'}'s items">${optionsOf(discItems)}</optgroup>`
    + groups.map(([label, list]) => {
      const off = list.every(item => item.available === false);
      return `<optgroup label="${escape(off ? `${label} (sold with ${itemNeeds(list[0])})` : label)}">${optionsOf(list)}</optgroup>`;
    }).join('');
}

// The <option> lists, and where every trainer, card, Shadow Pokémon and shop is
function prepare() {
  const { natures, genders } = state.data, later = state.data.later || { species: [], moves: [], items: [] };
  // the disc's, and the later generations' and packs' (story-edits.js laterOf): every one for the names, the ones the
  // settings give the game now for the lists
  const species = [...state.data.species, ...later.species], moves = [...state.data.moves, ...later.moves], items = [...state.data.items, ...later.items];
  const sorted = list => [...list].sort((a, b) => a.name.localeCompare(b.name));
  const listed = list => list.filter(each => each.available !== false);
  const speciesOptions = list => sorted(list).map(each => `<option value="${each.id}">${escape(each.name)}</option>`).join('');
  const laterGroups = [['Generation 4 Pokémon', each => each.generation === 4], ['Generation 5 and 6 Pokémon', each => each.generation === 6],
    ['Generation 7 Pokémon', each => each.generation === 7], ['Pokémon packs', each => each.pack]]
    .map(([label, test]) => [label, listed(later.species).filter(test)]).filter(([, list]) => list.length);
  options = {
    species: laterGroups.length
      ? `<optgroup label="${state.data.game === 'xd' ? 'XD' : 'Colosseum'}'s Pokémon">${speciesOptions(state.data.species)}</optgroup>`
        + laterGroups.map(([label, list]) => `<optgroup label="${escape(label)}">${speciesOptions(list)}</optgroup>`).join('')
      : speciesOptions(state.data.species),
    moves: '<option value="0">—</option>' + sorted(listed(moves).filter(move => !move.shadow)).map(move => `<option value="${move.id}">${escape(move.name)}</option>`).join(''),
    shadowMoves: '<option value="0">—</option>' + sorted(moves.filter(move => move.shadow)).map(move => `<option value="${move.id}">${escape(move.name)}</option>`).join(''),
    items: itemOptions(state.data.items, later.items),
    shopItems: sorted(state.data.items).map(item => `<option value="${item.id}">${escape(item.name)} · ₽${item.price}</option>`).join(''),
    laterShopItems: laterShopOptions(state.data.items, later.items),
    natures: '<option value="">Random</option>' + natures.map((nature, i) => `<option value="${i}">${escape(nature)}</option>`).join(''),
    genders: '<option value="">Random</option>' + genders.map((gender, i) => `<option value="${i}">${escape(gender)}</option>`).join('')
  };
  // all moves for a member whose current move is a Shadow move (Colosseum's trainers don't have them)
  options.allMoves = '<option value="0">—</option>' + sorted(listed(moves)).map(move => `<option value="${move.id}">${escape(move.name)}</option>`).join('');

  lookup = {
    species: new Map(species.map(each => [each.id, each])), moves: new Map(moves.map(each => [each.id, each])),
    items: new Map(items.map(each => [each.id, each])), trainers: new Map(state.data.trainers.map(each => [each.key, each])),
    rooms: new Map(), cards: new Map(), people: new Map(), pairs: new Map(), met: new Map(), shops: new Map(), firstRoom: null
  };
  const places = state.data.places || [];
  places.forEach((area, number) => {
    area.number = area.other ? null : number + 1;
    const shops = state.data.shops.filter(shop => !shop.locked && shop.name.startsWith(area.name));
    if (shops.length) area.rooms = [...area.rooms, { key: `${area.key}/#shops`, name: shops.length === 1 ? shops[0].name.slice(area.name.length).trim() || 'Shop' : 'Shops', shops, cards: [] }];
    for (const each of shops) lookup.shops.set(each.id, area);
    for (const place of area.rooms) {
      lookup.rooms.set(place.key, { area, room: place });
      lookup.firstRoom ||= place.key;
      for (const card of place.cards) {
        lookup.cards.set(card.key, { card, room: place, area });
        if (!lookup.people.has(card.name)) lookup.people.set(card.name, []);
        lookup.people.get(card.name).push(card.key);
        for (const stage of card.stages) {
          if (stage.keys[1]) {
            lookup.pairs.set(stage.keys[0], { partner: stage.keys[1], id: stage.keys.join('/') });
            lookup.pairs.set(stage.keys[1], { partner: stage.keys[0], id: stage.keys.join('/') });
          }
          for (const key of stage.keys)
            for (const member of lookup.trainers.get(key).team) if (member?.shadow) {
              if (!lookup.met.has(member.shadow)) lookup.met.set(member.shadow, []);
              const list = lookup.met.get(member.shadow);
              if (!list.some(each => each.card === card.key)) list.push({ card: card.key, key });
            }
        }
      }
    }
  });
}

// ---- the version being edited ----
function memberOf(trainer, k, version = current()) {
  const original = trainer.team[k];
  if (original?.shadow) return shadowOf(original.shadow, version);
  const edited = version?.trainers[trainer.key];
  return edited ? edited[k] : original;
}
function shadowOf(id, version = current()) { return version?.shadows[id] || state.data.shadows[id]?.member || null; }

// ---- Shadow Pokémon a version adds (an extra Shadow id each in the game: host/storyedits.c) ----
const ADDED_SHADOWS = { colosseum: 48, xd: 44 };
const addedShadowLimit = () => Math.min(ADDED_SHADOWS[state.data.game] || 0, state.data.later?.shadows?.pool ?? ADDED_SHADOWS[state.data.game] ?? 0);
const takesAddedShadow = trainer => trainer?.group === 'Story' && (state.data.game !== 'xd' || trainer.deck === 1);
const shadowsTaken = () => state.data.later?.shadows?.ok !== false;
function addedShadows(version = current()) {
  const list = [];
  for (const trainer of state.data.trainers) (version?.trainers[trainer.key] || []).forEach((member, k) => { if (member?.addShadow) list.push({ trainer, k, member }); });
  return list;
}
// Whether a Pokémon (of the disc's numbers, or a later generation's or a pack's) is one the settings give the game now
const speciesAvailable = id => !lookup.species.get(id) || lookup.species.get(id).available !== false;
const isAvailable = (map, id) => !id || !map.get(id) || map.get(id).available !== false;

// What the disc has at `k`: a Shadow Pokémon is its story row, wherever it's met (some trainers' own rows of it differ)
function originalOf(trainer, k) {
  const original = trainer.team[k];
  return original?.shadow ? state.data.shadows[original.shadow]?.member || original : original;
}
function trainerEdited(trainer, version = current()) {
  if (!version || !trainer) return false;
  return trainer.team.some((_, k) => !same(fields(originalOf(trainer, k)), fields(memberOf(trainer, k, version))));
}
const cardTrainers = card => card.stages.flatMap(stage => stage.keys).map(key => lookup.trainers.get(key));
const cardEdited = card => cardTrainers(card).some(trainer => trainerEdited(trainer));
const roomEdited = place => place.shops ? place.shops.some(shop => shopEdited(shop)) : place.cards.some(card => cardEdited(card));
function shopItems(shop, version = current()) { return version?.shops[shop.id] || shop.items; }
function shopEdited(shop, version = current()) { return Boolean(version?.shops[shop.id]) && !same(version.shops[shop.id], shop.items); }
const shadowEdited = id => Boolean(current()?.shadows[id]) && !same(fields(state.data.shadows[id]?.member), fields(shadowOf(id)));

// The version to change: the one shown, or a new one made for the first change
function editable() {
  let version = current();
  if (version) return version;
  version = { id: newId(), name: uniqueName(NEW_NAME), created: Date.now(), updated: Date.now(), trainers: {}, shadows: {}, shops: {} };
  state.versions.push(version);
  currentId = version.id;
  if (!state.active) state.active = version.id;   // a first version is the one played
  renderBar();
  return version;
}

function uniqueName(base) {
  const names = new Set(state.versions.map(version => version.name));
  if (!names.has(base)) return base;
  for (let n = 2; ; n++) if (!names.has(`${base} (${n})`)) return `${base} (${n})`;
}

function changed({ list = true } = {}) {
  const version = current();
  if (version) version.updated = Date.now();
  if (list) { renderList(); renderViews(); }
  setStatus('Saving…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, SAVE_DELAY);
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const entry = { active: state.active, versions: state.versions.map(({ summary, ...version }) => version) };
  saving = saving.then(async () => {
    try {
      const next = await window.colo.storyEditorSave(entry);
      // the main process's checked versions, keeping what was changed meanwhile
      if (saveTimer) return;
      state.versions = next.versions;
      state.active = next.active;
      if (!state.versions.some(version => version.id === currentId)) currentId = state.active || state.versions[0]?.id || null;
      renderBar();
      renderList();
      setStatus(`Saved. ${baseStatus()}`, 'saved');
    } catch (error) { setStatus(`Couldn't save: ${message(error)}`, 'error'); }
  });
  return saving;
}

// ---- drawing ----
function renderAll() {
  renderBar();
  renderViews();
  renderList();
  renderDetail();
}

function renderBar() {
  const select = $('story-version');
  select.innerHTML = '<option value="">The disc as it is (no edits)</option>' + state.versions.map(version =>
    `<option value="${escape(version.id)}">${escape(version.name)}${version.id === state.active ? ' ▶' : ''}</option>`).join('');
  select.value = currentId || '';
  const version = current();
  $('story-name').value = version?.name || '';
  $('story-name').disabled = !version;
  for (const id of ['story-duplicate', 'story-delete', 'story-export']) $(id).disabled = !version;
  $('story-play').checked = Boolean(version) && state.active === version.id;
  $('story-play').disabled = !version;
  if (version) localStorage.setItem(selectedKey(), version.id);
  setStatus(baseStatus(), state.takesEdits ? '' : 'warn');
}

function renderViews() {
  for (const button of document.querySelectorAll('#story-views [data-view]')) {
    const on = button.dataset.view === view;
    button.setAttribute('aria-selected', String(on));
    button.classList.toggle('on', on);
  }
  const counts = { places: state.data.places?.reduce((n, area) => n + area.rooms.reduce((m, place) => m + place.cards.length, 0), 0) || 0,
    shadows: Object.keys(state.data.shadows).length + addedShadows().length, shops: state.data.shops.filter(shop => !shop.locked).length };
  for (const [name, count] of Object.entries(counts)) { const small = document.querySelector(`#story-views [data-view="${name}"] small`); if (small) small.textContent = count; }
  $('story-search').placeholder = view === 'places' ? 'Search trainers or Pokémon' : view === 'shadows' ? 'Search Shadow Pokémon' : 'Search shops or items';
}

const speciesName = id => lookup.species.get(id)?.name || '?';
function sprite(speciesId, size = '') {
  const species = lookup.species.get(speciesId);
  return species?.sprite ? `<img class="se-sprite${size}" src="${species.sprite}" alt="" loading="lazy" draggable="false">`
    : `<span class="se-sprite${size} se-sprite-none" aria-hidden="true">${escape((species?.name || '?').slice(0, 2))}</span>`;
}
const query = () => $('story-search').value.trim().toLowerCase();
const teamWords = trainer => trainer.team.map((_, k) => memberOf(trainer, k)).filter(Boolean).map(member => speciesName(member.species)).join(' ');

function renderList() {
  if (!state) return;
  const list = $('story-list'), scroll = list.scrollTop, q = query();
  if (view === 'places') list.innerHTML = q ? searchHtml(q) : treeHtml();
  else if (view === 'shadows') list.innerHTML = shadowListHtml(q);
  else list.innerHTML = shopListHtml(q);
  list.scrollTop = scroll;
}

function treeHtml() {
  const places = state.data.places || [];
  if (!places.length) return '<p class="helper pokedex-empty">This disc\'s battles couldn\'t be read.</p>';
  return places.map(area => {
    const isOpen = openAreas.has(area.key), edited = area.rooms.some(roomEdited);
    const count = area.rooms.reduce((n, place) => n + place.cards.length, 0);
    const rooms = isOpen ? `<div class="se-rooms" role="group">${area.rooms.map(place => {
      const on = place.key === room && view === 'places';
      return `<button class="se-room${on ? ' selected' : ''}" type="button" data-room="${escape(place.key)}" aria-current="${on}">
        <span>${place.shops ? '<i class="se-shop-icon" aria-hidden="true"></i>' : ''}${escape(place.name)}</span>${roomEdited(place) ? '<i class="se-dot" title="Edited"></i>' : ''}
        <small>${place.shops ? plural(place.shops.length, 'shop') : place.cards.length}</small></button>`;
    }).join('')}</div>` : '';
    return `<div class="se-area${isOpen ? ' open' : ''}${area.other ? ' other' : ''}">
      <button class="se-area-head" type="button" data-area="${escape(area.key)}" aria-expanded="${isOpen}">
        <span class="se-num">${area.number ?? '·'}</span><span class="se-area-name">${escape(area.name)}</span>${edited ? '<i class="se-dot" title="Edited"></i>' : ''}
        <small>${count}</small><i class="se-chevron" aria-hidden="true"></i></button>${rooms}</div>`;
  }).join('');
}

function searchHtml(q) {
  // trainers by name first, then by class, then by a Pokémon or the place
  const found = [];
  for (const { card, room: place, area } of lookup.cards.values()) {
    const name = card.name.toLowerCase();
    const rank = name.startsWith(q) ? 0 : name.includes(q) ? 1 : card.className.toLowerCase().includes(q) ? 2
      : `${cardTrainers(card).map(teamWords).join(' ')} ${place.name} ${area.name}`.toLowerCase().includes(q) ? 3 : -1;
    if (rank >= 0) found.push({ card, place, area, rank, order: found.length });
  }
  const results = found.sort((a, b) => a.rank - b.rank || a.order - b.order).slice(0, RESULTS);
  if (!results.length) return '<p class="helper pokedex-empty">No trainers match.</p>';
  return results.map(({ card, place, area }) => {
    const trainer = lookup.trainers.get(card.stages[0].keys[0]);
    const team = trainer.team.map((_, k) => memberOf(trainer, k)).filter(Boolean).slice(0, 6).map(member => sprite(member.species, ' small')).join('');
    return `<button class="se-result" type="button" data-room="${escape(place.key)}" data-card="${escape(card.key)}">${portraitHtml(state.game, trainer.model, 'small')}
      <span class="se-result-name"><b>${escape(card.name)}</b>${cardEdited(card) ? '<i class="se-dot" title="Edited"></i>' : ''}<small>${escape(card.className)}</small></span>
      <small class="se-result-where">${escape(area.name)} › ${escape(place.name)}</small><span class="se-result-team">${team}</span></button>`;
  }).join('');
}

function shadowListHtml(q) {
  const ids = Object.keys(state.data.shadows).map(Number).sort((a, b) => a - b).filter(id => {
    if (!q) return true;
    const member = shadowOf(id), met = (lookup.met.get(id) || []).map(each => lookup.cards.get(each.card)?.card.name).join(' ');
    return `${speciesName(member?.species)} ${met} ${id}`.toLowerCase().includes(q);
  });
  // the ones this version adds, after the story's: each opens its trainer's card
  const added = addedShadows().map(entry => {
    const where = [...lookup.cards.values()].find(each => each.card.stages.some(stage => stage.keys.includes(entry.trainer.key)));
    return where && { ...entry, where };
  }).filter(entry => entry && (!q || `${speciesName(entry.member.species)} ${entry.where.card.name}`.toLowerCase().includes(q)));
  const addedHtml = added.length ? `<p class="se-list-label">Added in this version</p>` + added.map(({ member, where }) => `<button class="pokedex-entry se-entry" type="button" data-room="${escape(where.room.key)}" data-card="${escape(where.card.key)}">
      ${sprite(member.species)}<span class="pokedex-entry-label"><span>${escape(speciesName(member.species))} <small class="se-level">Lv ${member.level}</small></span>
      <small>${escape(where.card.name)} · ${escape(where.area.name)}</small></span></button>`).join('') : '';
  if (!ids.length && !added.length) return '<p class="helper pokedex-empty">No Shadow Pokémon match.</p>';
  return (added.length && ids.length ? '<p class="se-list-label">The story\'s</p>' : '') + ids.map(id => {
    const member = shadowOf(id), met = lookup.met.get(id) || [], on = id === shadowId;
    const who = met.length ? lookup.cards.get(met[0].card)?.card.name : 'Not in a battle';
    return `<button class="pokedex-entry se-entry${on ? ' selected' : ''}" type="button" data-shadow="${id}" aria-selected="${on}">
      ${sprite(member?.species)}<span class="pokedex-entry-label"><span>${escape(speciesName(member?.species))} <small class="se-level">Lv ${member?.level ?? '?'}</small>${shadowEdited(id) ? '<i class="se-dot" title="Edited"></i>' : ''}</span>
      <small>#${id} · ${escape(who)}${met.length > 1 ? ` · ${plural(met.length, 'battle')}` : ''}</small></span></button>`;
  }).join('') + addedHtml;
}

function shopListHtml(q) {
  const shops = state.data.shops.filter(shop => !shop.locked && (!q || `${shop.name} ${shopItems(shop).map(id => lookup.items.get(id)?.name).join(' ')}`.toLowerCase().includes(q)));
  if (!shops.length) return '<p class="helper pokedex-empty">No shops match.</p>';
  const groups = new Map();
  for (const shop of shops) {
    const group = lookup.shops.get(shop.id)?.name || 'Other shops';
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(shop);
  }
  return [...groups].map(([group, list]) => `<p class="se-group">${escape(group)}</p>${list.map(shop => {
    const on = shop.id === shopId, items = shopItems(shop);
    return `<button class="pokedex-entry se-entry${on ? ' selected' : ''}" type="button" data-shop-entry="${shop.id}" aria-selected="${on}">
      <span class="pokedex-entry-label"><span>${escape(shop.name)}${shopEdited(shop) ? '<i class="se-dot" title="Edited"></i>' : ''}</span>
      <small>${plural(items.length, 'item')}</small></span></button>`;
  }).join('')}`).join('');
}

function renderDetail() {
  if (!state) return;
  const detail = $('story-detail');
  if (view === 'places') detail.innerHTML = roomHtml(lookup.rooms.get(room));
  else if (view === 'shadows') detail.innerHTML = shadowHtml(shadowId);
  else detail.innerHTML = shopId === null ? '<div class="se-empty"><p>Choose a shop to change what it sells.</p><p class="helper">Prices are each item\'s own: an item the disc gives no price is free in a shop.</p></div>'
    : shopHtml(state.data.shops.find(shop => shop.id === shopId), true);
}

// ---- a room ----
function roomHtml(entry) {
  if (!entry) return '<div class="se-empty"><p>Choose a place on the left.</p></div>';
  const { area, room: place } = entry;
  if (place.shops) {
    return `<div class="se-room-head"><div><small class="se-crumb">${escape(area.name)}</small><h2>${escape(place.name === 'Shops' ? `Shops in ${area.name}` : `${area.name} ${place.name}`)}</h2></div></div>
      <p class="helper se-intro">Prices are each item's own: an item the disc gives no price is free in a shop.</p>
      <div class="se-cards">${place.shops.map(shop => shopHtml(shop)).join('')}</div>`;
  }
  const shadows = new Set(place.cards.flatMap(card => cardTrainers(card).flatMap(trainer => trainer.team.filter(member => member?.shadow).map(member => member.shadow))));
  const edited = place.cards.filter(cardEdited).length;
  // XD's places are a town's trainers, named for the town
  const title = place.name === 'Trainers' ? `${area.name} trainers` : place.name;
  return `<div class="se-room-head"><div><small class="se-crumb">${area.number ? `${area.number} · ` : ''}${escape(area.name)}</small><h2>${escape(title)}</h2></div>
    <div class="se-badges"><span class="badge">${plural(place.cards.length, 'trainer')}</span>${shadows.size ? `<span class="badge se-shadow-badge">${shadows.size} Shadow Pokémon</span>` : ''}${edited ? `<span class="badge se-edited-badge">${edited} edited</span>` : ''}</div></div>
    <div class="se-cards">${place.cards.map(cardHtml).join('')}</div>`;
}

function cardState(card) {
  if (!cardStates.has(card.key)) cardStates.set(card.key, { stage: 0, after: false });
  const s = cardStates.get(card.key);
  if (s.stage >= card.stages.length) s.stage = 0;
  return s;
}
const shownKey = card => { const s = cardState(card), stage = card.stages[s.stage]; return stage.keys[s.after && stage.keys[1] ? 1 : 0]; };

function levels(trainer) {
  const list = trainer.team.map((_, k) => memberOf(trainer, k)).filter(Boolean).map(member => member.level);
  if (!list.length) return '';
  const low = Math.min(...list), high = Math.max(...list);
  return low === high ? `Lv ${low}` : `Lv ${low}–${high}`;
}

function cardHtml(card) {
  const s = cardState(card), stage = card.stages[s.stage], key = shownKey(card), trainer = lookup.trainers.get(key);
  const edited = cardEdited(card);
  const before = lookup.trainers.get(stage.keys[0]), shadowMember = before.team.find(member => member?.shadow);
  const pairName = shadowMember ? speciesName(shadowOf(shadowMember.shadow)?.species) : '';
  const others = (lookup.people.get(card.name) || []).filter(other => other !== card.key).map(other => lookup.cards.get(other));
  const shadowTags = [...new Set(cardTrainers(card).flatMap(each => each.team.filter(member => member?.shadow).map(member => member.shadow)))]
    .map(id => `<span class="badge se-shadow-badge">Shadow ${escape(speciesName(shadowOf(id)?.species))}</span>`).join('');
  let linked = '';
  if (stage.keys[1]) {
    const pair = lookup.pairs.get(stage.keys[0]), together = !unlinked.has(pair.id) && teamsMatch(before, lookup.trainers.get(stage.keys[1]));
    const differ = !teamsMatch(before, lookup.trainers.get(stage.keys[1]), null);
    linked = together ? `<span class="se-linked">A change goes to both teams. <button class="se-link" type="button" data-action="unlink">Edit them separately</button></span>`
      : `<span class="se-linked">${differ ? 'The disc gives these two teams different Pokémon, so each is changed on its own.' : 'Each team is changed on its own.'}</span>`;
  }
  const tiles = trainer.team.map((_, k) => tileHtml(trainer, k, card)).join('');
  const firstEmpty = trainer.team.findIndex((_, k) => !memberOf(trainer, k));
  const editor = open && open.card === card.key && open.key === key ? `<div class="se-editor" data-key="${escape(key)}">${fillValues(memberHtml(trainer, open.k))}</div>` : '';
  return `<article class="se-card${edited ? ' edited' : ''}" data-card="${escape(card.key)}" data-key="${escape(key)}">
    <header class="se-card-head"><div class="se-card-ident">${portraitHtml(state.game, trainer.model)}<div class="se-card-who"><h3>${escape(card.name)}</h3><small>${escape(card.className)}${stage.with?.length ? ` · with ${escape(stage.with.join(' and '))}` : ''}</small></div></div>
      <div class="se-card-tags">${shadowTags}${edited ? '<span class="badge se-edited-badge">Edited</span>' : ''}
      ${trainerEdited(trainer) ? '<button class="subtle se-small" type="button" data-action="reset-trainer" title="Put back the disc\'s team for this battle">Reset</button>' : ''}</div></header>
    ${card.stages.length > 1 ? `<div class="se-switch"><span class="se-switch-label">Battle</span><div class="se-seg" role="tablist">${card.stages.map((each, i) =>
      `<button type="button" role="tab" data-stage="${i}" aria-selected="${i === s.stage}"${i === s.stage ? ' class="on"' : ''}>${ordinal(i + 1)} <small>${escape(levels(lookup.trainers.get(each.keys[0])))}</small></button>`).join('')}</div></div>` : ''}
    ${stage.keys[1] ? `<div class="se-switch"><span class="se-switch-label">Shadow ${escape(pairName)}</span><div class="se-seg" role="tablist">
      <button type="button" role="tab" data-after="0" aria-selected="${!s.after}"${!s.after ? ' class="on"' : ''}>Not snagged yet</button>
      <button type="button" role="tab" data-after="1" aria-selected="${s.after}"${s.after ? ' class="on"' : ''}>Already snagged</button></div>${linked}</div>` : ''}
    ${trainer.sharedWith?.length ? `<p class="se-shared">${escape(sharedText(trainer.sharedWith))} ${new Set(trainer.sharedWith).size === 1 ? 'has' : 'have'} this same team on the disc, so a change here shows in their battles too.</p>` : ''}
    ${others.length ? `<p class="se-also">${escape(card.name)} is also battled in ${others.map(other => `<button class="se-link" type="button" data-goto="${escape(other.room.key)}" data-goto-card="${escape(other.card.key)}">${escape(other.area.name === other.room.name ? other.room.name : `${other.area.name} › ${other.room.name}`)}</button>`).join(', ')}.</p>` : ''}
    <div class="se-tiles">${tiles}${firstEmpty >= 0 ? `<button class="se-tile se-tile-add" type="button" data-action="add" data-k="${firstEmpty}">+ Add a Pokémon</button>` : ''}</div>
    ${editor}
  </article>`;
}

function tileHtml(trainer, k, card) {
  const member = memberOf(trainer, k), original = originalOf(trainer, k);
  if (!member) return '';
  const shadow = Boolean(trainer.team[k]?.shadow || member.addShadow), edited = !same(fields(original), fields(member));
  const isOpen = open && open.card === card.key && open.key === trainer.key && open.k === k;
  const moves = member.moves.filter(Boolean).map(move => lookup.moves.get(move)?.name || '?').join(' · ');
  const item = member.item ? lookup.items.get(member.item)?.name : '';
  const off = !speciesAvailable(member.species);
  return `<button class="se-tile${shadow ? ' shadow' : ''}${edited ? ' edited' : ''}${isOpen ? ' open' : ''}${off ? ' off' : ''}" type="button" data-k="${k}" aria-expanded="${Boolean(isOpen)}"${off ? ' title="Its generation or pack is off under Settings → Later generations: the disc\'s Pokémon battles in its place"' : ''}>
    ${sprite(member.species)}<span class="se-tile-text"><span class="se-tile-name"><b>${escape(speciesName(member.species))}</b> <small>Lv ${member.level}</small></span>
    ${shadow ? '<span class="badge se-shadow-badge">Shadow</span>' : ''}<span class="se-tile-moves">${escape(moves || 'No moves')}</span>
    ${item ? `<span class="se-tile-item">${escape(item)}</span>` : ''}${edited ? `<span class="se-tile-was">${member.addShadow && same(matchFields(original), matchFields(member)) ? 'made a Shadow Pokémon' : `was ${escape(speciesName(original?.species))} Lv ${original?.level ?? '?'}`}</span>` : ''}</span></button>`;
}

function sharedText(names) {
  const unique = [...new Set(names)];
  return unique.length <= 3 ? unique.join(', ').replace(/, ([^,]*)$/, ' and $1') : `${unique.slice(0, 3).join(', ')} and ${unique.length - 3} more trainers`;
}

function selectHtml(field, list, value, { label, disabled = false, k = null, i = null } = {}) {
  const data = `data-field="${field}"${k !== null ? ` data-k="${k}"` : ''}${i !== null ? ` data-i="${i}"` : ''}`;
  return `<select ${data} aria-label="${escape(label)}"${disabled ? ' disabled' : ''}>${list}</select><!--value:${value ?? ''}-->`;
}

// The fields of the member at `k`: what it is, its moves, and its ability, nature and stats
function memberHtml(trainer, k, { closable = true } = {}) {
  const member = memberOf(trainer, k), original = trainer.team[k];
  const shadow = original?.shadow ? state.data.shadows[original.shadow] : null;
  const edited = !same(fields(originalOf(trainer, k)), fields(member));
  if (!member) return '';
  const species = lookup.species.get(member.species), xd = state.data.game === 'xd', added = Boolean(member.addShadow);
  const abilities = (species?.abilities || []).map((name, i) => name ? `<option value="${i}">${escape(name)}</option>` : '').join('');
  const abilityList = (state.data.abilityRandom ? '<option value="">Random</option>' : '') + (abilities || '<option value="0">—</option>');
  const random = member.nature === null;
  const statInputs = (field, values, max, disabled) => values === null && field === 'ivs'
    ? '' : STAT_SHORT.map((stat, i) => `<label><span>${stat}</span><input type="number" min="0" max="${max}" data-field="${field}" data-k="${k}" data-i="${i}" value="${values ? values[i] : 0}"${disabled ? ' disabled' : ''}></label>`).join('');
  // (a value the lists leave out now, of a generation or pack the settings turn off, stays chosen, marked)
  const kept = (list, map, id, what) => isAvailable(map, id) ? list
    : `<option value="${id}" disabled>${escape(map.get(id)?.name || `#${id}`)} (${what} off)</option>${list}`;
  const moveList = member.moves.some(move => lookup.moves.get(move)?.shadow) ? options.allMoves : options.moves;
  const offMoves = member.moves.filter(move => !isAvailable(lookup.moves, move));
  const movesFor = move => isAvailable(lookup.moves, move) ? moveList : kept(moveList, lookup.moves, move, 'its generation');
  const speciesOff = !speciesAvailable(member.species), itemNeed = member.item ? itemNeeds(lookup.items.get(member.item)) : '';
  const canShadow = !shadow && takesAddedShadow(trainer), used = addedShadows().length, full = !added && used >= addedShadowLimit();
  const shadowNote = !canShadow ? '' : !shadowsTaken() ? 'This version of the game can\'t play Shadow Pokémon you add yet. Update the game (Play page) to play with them.'
    : added ? 'A Shadow Pokémon you add can be snagged like the story\'s: once it is, this trainer battles with it as an ordinary Pokémon.'
      : full ? `All ${addedShadowLimit()} Shadow Pokémon the game has room for are in this version.` : '';
  const battles = shadow ? (lookup.met.get(original.shadow) || []).length : 0;
  return `<section class="se-member${shadow || added ? ' shadow' : ''}${edited ? ' edited' : ''}" data-k="${k}">
    <header>${sprite(member.species, ' big')}<div class="se-member-title"><b>${escape(speciesName(member.species))}</b>
      <small>${shadow ? `Shadow Pokémon #${original.shadow}${battles > 1 ? ` · the same in all ${battles} of its battles and the Snag List` : ' · the same wherever it\'s met, and in the Snag List'}` : added ? `Slot ${k + 1} · a Shadow Pokémon you added` : `Slot ${k + 1}`}</small></div>
      <span class="se-member-actions">
        ${edited ? `<button class="subtle se-small" type="button" data-action="reset-member" data-k="${k}" title="Put back the disc's Pokémon">Undo</button>` : ''}
        ${shadow ? '' : `<button class="subtle se-small" type="button" data-action="remove" data-k="${k}" title="Take this Pokémon out of the team">Remove</button>`}
        ${closable ? '<button class="subtle se-small" type="button" data-action="close" title="Hide these fields">Done</button>' : ''}
      </span></header>
    <div class="se-grid">
      <label class="se-wide"><span>Pokémon</span>${selectHtml('species', speciesOff ? kept(options.species, lookup.species, member.species, species?.pack ? 'its pack' : 'its generation') : options.species, member.species, { label: 'Pokémon', k, disabled: Boolean(shadow?.fixed) })}</label>
      <label><span>Level</span><input type="number" min="1" max="100" data-field="level" data-k="${k}" value="${member.level}"></label>
      <label class="se-wide"><span>Held item</span>${selectHtml('item', options.items, member.item, { label: 'Held item', k })}</label>
    </div>
    ${canShadow ? `<label class="se-check se-shadow-toggle"><input type="checkbox" data-field="addShadow" data-k="${k}"${added ? ' checked' : ''}${(full || !shadowsTaken()) && !added ? ' disabled' : ''}> <span><b>Shadow Pokémon</b> <small>${used} of ${addedShadowLimit()} added in this version</small></span></label>` : ''}
    ${shadowNote ? `<p class="helper se-note">${escape(shadowNote)}</p>` : ''}
    ${speciesOff ? `<p class="helper se-note">${escape(speciesName(member.species))}'s ${species?.pack ? 'pack' : 'generation'} is off under Settings → Later generations, so the disc's Pokémon battles in its place until you turn it on.</p>` : ''}
    ${offMoves.length ? '<p class="helper se-note">Moves marked "off" belong to battle rules turned off under Settings → Later generations: the game leaves them out until they\'re on.</p>' : ''}
    ${itemNeed ? `<p class="helper se-note">${escape(lookup.items.get(member.item).name)} is held in battle with ${escape(itemNeed)}${shadowsTaken() ? ' (Settings → Later generations)' : ''}. Until then this Pokémon holds no item; the version keeps it.</p>` : ''}
    ${shadow?.fixed ? `<p class="helper se-note">${escape(shadow.fixed)}</p>` : ''}
    <div class="se-moves"><span class="se-label">Moves <button class="se-link" type="button" data-action="learnset" data-k="${k}" title="The moves it knows at this level from leveling up">Use level-up moves</button>${state.data.later?.sets?.species[member.species] ? ` <button class="se-link" type="button" data-action="competitive" data-k="${k}" title="The moves Pokémon Showdown's players use most on it, of those it can know at this level, as Difficulty's Competitive movesets give trainers">Use competitive moves</button>` : ''}</span>
      ${member.moves.map((move, i) => selectHtml('moves', movesFor(move), move, { label: `Move ${i + 1}`, k, i })).join('')}</div>
    ${xd && (shadow || added) ? `<div class="se-moves"><span class="se-label">Shadow moves</span>${member.shadowMoves.map((move, i) => selectHtml('shadowMoves', options.shadowMoves, move, { label: `Shadow move ${i + 1}`, k, i })).join('')}</div>` : ''}
    <details class="se-more"><summary>Ability, nature and stats</summary>
      <div class="se-grid">
        <label><span>Ability</span>${selectHtml('ability', abilityList, member.ability, { label: 'Ability', k })}</label>
        <label><span>Nature</span>${selectHtml('nature', options.natures, member.nature, { label: 'Nature', k })}</label>
        <label><span>Gender</span>${selectHtml('gender', options.genders, member.gender, { label: 'Gender', k, disabled: xd && random })}</label>
      </div>
      ${xd && random ? '<p class="helper se-note">With a random nature, XD rolls its gender, IVs and EVs too.</p>' : ''}
      <div class="se-stats"><span class="se-label">IVs ${state.data.ivRandom ? `<label class="se-check"><input type="checkbox" data-field="ivRandom" data-k="${k}"${member.ivs === null ? ' checked' : ''}> Random</label>` : ''}</span>
        <div class="se-stat-row">${member.ivs === null ? `<span class="helper">${xd ? 'Rolled by the game.' : 'Random, as the game rolls them.'}</span>` : statInputs('ivs', member.ivs, 31, xd && random)}</div></div>
      <div class="se-stats"><span class="se-label">EVs</span><div class="se-stat-row">${statInputs('evs', member.evs, state.data.evMax, xd && random)}</div></div>
    </details>
  </section>`;
}

// <select> values go in after the options (one list's HTML is shared by every select)
function fillValues(html) {
  const holder = document.createElement('div');
  holder.innerHTML = html;
  for (const select of holder.querySelectorAll('select')) {
    const marker = select.nextSibling;
    if (marker?.nodeType === Node.COMMENT_NODE && marker.data.startsWith('value:')) {
      const option = [...select.options].find(each => each.value === marker.data.slice(6));
      if (option) option.setAttribute('selected', '');
      marker.remove();
    }
  }
  return holder.innerHTML;
}

// ---- a Shadow Pokémon ----
function shadowHtml(id) {
  const shadow = state.data.shadows[id];
  if (!shadow) return '<div class="se-empty"><p>Choose a Shadow Pokémon to change it.</p><p class="helper">A Shadow Pokémon is one Pokémon wherever it\'s met: a change to it shows in every battle it\'s in, and in the Snag List.</p></div>';
  const met = lookup.met.get(id) || [];
  const holder = met.length ? lookup.trainers.get(met[0].key) : state.data.trainers.find(trainer => trainer.team.some(member => member?.shadow === id));
  const k = holder ? holder.team.findIndex(member => member?.shadow === id) : -1;
  const member = shadowOf(id);
  return `<div class="se-room-head"><div><small class="se-crumb">Shadow Pokémon #${id}</small><h2>${escape(speciesName(member?.species))} <small class="se-level">Lv ${member?.level ?? '?'}</small></h2></div></div>
    ${met.length ? `<div class="se-met"><span class="se-label">Battled by</span>${met.map(each => {
      const where = lookup.cards.get(each.card);
      return `<button class="se-met-card" type="button" data-goto="${escape(where.room.key)}" data-goto-card="${escape(where.card.key)}"><b>${escape(where.card.name)}</b><small>${escape(where.area.name === where.room.name ? where.room.name : `${where.area.name} › ${where.room.name}`)}</small></button>`;
    }).join('')}</div>` : ''}
    ${holder && k >= 0 ? `<article class="se-card se-card-solo" data-key="${escape(holder.key)}"><div class="se-editor" data-key="${escape(holder.key)}">${fillValues(memberHtml(holder, k, { closable: false }))}</div></article>` : ''}`;
}

// ---- a shop ----
function shopHtml(shop, solo = false) {
  if (!shop) return '';
  const items = shopItems(shop), edited = shopEdited(shop), coupons = shop.kind >= 2 && shop.kind <= 4;
  const rows = items.map((id, i) => {
    const item = lookup.items.get(id);
    const price = coupons ? `${item?.coupons ?? 0} coupons` : `₽${item?.price ?? 0}`;
    const free = coupons ? !item?.coupons : !item?.price;
    const need = itemNeeds(item);
    return `<li class="se-shop-item${need ? ' off' : ''}"><span class="se-shop-name">${escape(item?.name || `Item ${id}`)}${need ? ' <small>(not sold yet)</small>' : ''}</span>
      <span class="se-price${free ? ' free' : ''}" title="${free ? 'The disc gives this item no price: it\'s free here' : ''}">${free ? `${escape(price)} · free` : escape(price)}</span>
      <span class="se-shop-buttons"><button class="subtle se-small" type="button" data-action="up" data-i="${i}" aria-label="Move up"${i ? '' : ' disabled'}>↑</button>
      <button class="subtle se-small" type="button" data-action="down" data-i="${i}" aria-label="Move down"${i < items.length - 1 ? '' : ' disabled'}>↓</button>
      <button class="subtle se-small" type="button" data-action="remove-item" data-i="${i}">Remove</button></span></li>`;
  }).join('');
  const area = lookup.shops.get(shop.id), off = items.map(id => lookup.items.get(id)).filter(item => itemNeeds(item));
  const needs = [...new Set(off.map(itemNeeds))], them = off.length === 1 ? 'it' : 'them';
  const offNote = !off.length ? '' : `${off.length === 1 ? `${off[0].name} isn't` : `${off.length} of these items aren't`} sold until the game has ${them}: with ${needs.length === 1 ? needs[0] : 'the battle rules that bring them'}${shadowsTaken() ? ' (Settings → Later generations)' : ''}. The version keeps ${them} in the list.`;
  return `<article class="se-card se-shop-card${edited ? ' edited' : ''}${solo ? ' se-card-solo' : ''}" data-shop="${shop.id}">
    <header class="se-card-head"><div class="se-card-who"><h3>${escape(shop.name)}</h3><small>${shop.kind === 1 ? 'Vending machine' : coupons ? 'Poké Coupons' : 'Poké Dollars'} · ${plural(items.length, 'item')}${solo && area ? ` · ${escape(area.name)}` : ''}</small></div>
      <div class="se-card-tags">${edited ? '<span class="badge se-edited-badge">Edited</span><button class="subtle se-small" type="button" data-action="reset-shop">Reset</button>' : ''}</div></header>
    <ol class="se-shop">${rows || '<li class="helper">This shop sells nothing. Add an item below.</li>'}</ol>
    ${offNote ? `<p class="helper se-note">${escape(offNote)}</p>` : ''}
    <div class="se-shop-add"><select class="se-add-item" aria-label="Item to add to ${escape(shop.name)}">${takesLaterItems(shop) ? options.laterShopItems : options.shopItems}</select>
      <button class="solid" type="button" data-action="add-item"${items.length >= 100 ? ' disabled' : ''}>Add to the shop</button></div>
  </article>`;
}

// ---- changes ----
function teamFor(version, trainer) {
  if (!version.trainers[trainer.key]) version.trainers[trainer.key] = trainer.team.map(member => member?.shadow ? { shadow: member.shadow } : clone(member));
  return version.trainers[trainer.key];
}

// Two paired teams match while every place but the Shadow Pokémon's has the same Pokémon
function teamsMatch(a, b, version = current()) {
  return a.team.every((original, k) => original?.shadow || b.team[k]?.shadow || same(matchFields(memberOf(a, k, version)), matchFields(memberOf(b, k, version))));
}
// The paired team a change at `k` goes to as well (only while the two match, and not for a Shadow Pokémon's place)
function linkedPartner(trainer, k) {
  const pair = lookup.pairs.get(trainer.key);
  if (!pair || unlinked.has(pair.id)) return null;
  const partner = lookup.trainers.get(pair.partner);
  if (trainer.team[k]?.shadow || partner.team[k]?.shadow || !teamsMatch(trainer, partner)) return null;
  return partner;
}
function mirror(trainer, partner, k) {
  if (!partner) return;
  const version = editable(), member = teamFor(version, trainer)[k], was = teamFor(version, partner)[k];
  const copy = member ? clone(member) : null;
  // (a Pokémon made a Shadow Pokémon is so on its own team only: the paired team keeps its own say)
  if (copy) { delete copy.addShadow; delete copy.shadowMoves; if (was?.addShadow) { copy.addShadow = true; copy.shadowMoves = was.shadowMoves; } }
  teamFor(version, partner)[k] = copy;
}

// What it knows at `level` from leveling up: its last four moves learned by then
function levelUpMoves(speciesId, level) {
  const learned = (lookup.species.get(speciesId)?.learnset || []).filter(([at]) => at <= level).map(([, move]) => move);
  const moves = [...new Set(learned.reverse())].slice(0, 4).reverse();
  while (moves.length < 4) moves.push(0);
  return moves;
}

// The moves Showdown's players give it most (main.js storySets), as the game's Competitive movesets pick them
// (competitive-moves.js). In Colosseum, a team with a Shadow Pokémon goes without moves that hit its own partner.
// null: none it can know.
function competitiveMoves(trainer, member) {
  const sets = state.data.later?.sets, list = sets?.species[member.species];
  if (!list) return null;
  return window.coloCompetitiveMoves.pick({ list, level: member.level, own: levelUpMoves(member.species, member.level),
    known: move => lookup.moves.has(move) && isAvailable(lookup.moves, move), attack: new Set(sets.attack), partner: new Set(sets.partner),
    careful: state.data.game !== 'xd' && trainer.team.some((each, k) => each?.shadow || memberOf(trainer, k)?.addShadow) });
}

function newMember(trainer) {
  const levels = trainer.team.map((_, k) => memberOf(trainer, k)).filter(Boolean).map(member => member.level);
  const level = levels.length ? Math.max(...levels) : 10, species = state.data.species[0].id;
  return { species, level, item: 0, moves: levelUpMoves(species, level), ability: 0, nature: state.data.game === 'xd' ? 0 : null, gender: state.data.game === 'xd' ? 0 : null,
    ivs: state.data.ivRandom ? null : Array(6).fill(0), evs: Array(6).fill(0) };
}

// The member at `k` to change: its version's copy (a Shadow Pokémon's is the version's shadows)
function memberToChange(trainer, k) {
  const version = editable(), original = trainer.team[k];
  if (original?.shadow) {
    if (!version.shadows[original.shadow]) version.shadows[original.shadow] = clone(state.data.shadows[original.shadow].member);
    return version.shadows[original.shadow];
  }
  return teamFor(version, trainer)[k];
}

function onTrainerChange(event) {
  const target = event.target, field = target.dataset.field, holder = target.closest('[data-key]');
  if (!field || target.dataset.k === undefined || !holder) return;
  const trainer = lookup.trainers.get(holder.dataset.key), k = Number(target.dataset.k), i = Number(target.dataset.i);
  const partner = linkedPartner(trainer, k), member = memberToChange(trainer, k);
  if (!member) return;
  const number = value => value === '' ? null : Number(value);
  const clamp = (value, low, high) => Math.max(low, Math.min(high, Math.round(Number(value) || 0)));
  let redraw = false;
  switch (field) {
    case 'species': {
      member.species = Number(target.value);
      const abilities = lookup.species.get(member.species)?.abilities || [];
      if (member.ability === 1 && !abilities[1]) member.ability = 0;
      redraw = true;
      break;
    }
    case 'level': member.level = clamp(target.value, 1, 100); target.value = member.level; break;
    case 'item': {
      const needed = itemNeeds(lookup.items.get(member.item));
      member.item = Number(target.value);
      redraw = needed !== itemNeeds(lookup.items.get(member.item));   // (its note comes or goes)
      break;
    }
    case 'moves': member.moves[i] = Number(target.value); break;
    case 'shadowMoves': member.shadowMoves[i] = Number(target.value); break;
    case 'addShadow':
      if (target.checked && takesAddedShadow(trainer) && addedShadows().length < addedShadowLimit()) {
        member.addShadow = true;
        if (state.data.game === 'xd') member.shadowMoves = [state.data.moves.filter(move => move.shadow).sort((a, b) => a.id - b.id)[0]?.id || 0, 0, 0, 0];
      } else { delete member.addShadow; delete member.shadowMoves; }
      redraw = true;
      break;
    case 'ability': member.ability = number(target.value); break;
    case 'nature':
      member.nature = number(target.value);
      if (state.data.game === 'xd') {
        if (member.nature === null) { member.gender = null; member.ivs = null; }
        else { member.gender ??= 0; member.ivs ??= Array(6).fill(0); }
        redraw = true;
      }
      break;
    case 'gender': member.gender = number(target.value); break;
    case 'ivRandom': member.ivs = target.checked ? null : Array(6).fill(31); redraw = true; break;
    case 'ivs': member.ivs[i] = clamp(target.value, 0, 31); target.value = member.ivs[i]; break;
    case 'evs': member.evs[i] = clamp(target.value, 0, state.data.evMax); target.value = member.evs[i]; break;
    default: return;
  }
  mirror(trainer, partner, k);
  refresh(holder, { editor: redraw });
  changed();
}

// Draw a card again after a change: its tiles and head always, its fields only when asked (so typing keeps its focus)
function refresh(holder, { editor = true } = {}) {
  const card = holder.closest('.se-card');
  if (!card) return;
  if (!card.dataset.card) {
    // a Shadow Pokémon's page: its fields, as the only thing on it
    if (editor) renderDetail();
    return;
  }
  const entry = lookup.cards.get(card.dataset.card);
  const keepOpen = card.querySelector('details.se-more')?.open;
  const next = document.createElement('div');
  next.innerHTML = cardHtml(entry.card);
  const fresh = next.firstElementChild;
  if (!editor && card.querySelector('.se-editor') && fresh.querySelector('.se-editor')) fresh.querySelector('.se-editor').replaceWith(card.querySelector('.se-editor'));
  else if (keepOpen && fresh.querySelector('details.se-more')) fresh.querySelector('details.se-more').open = true;
  card.replaceWith(fresh);
  refreshRoomHead();
}

function refreshRoomHead() {
  const head = $('story-detail').querySelector('.se-room-head');
  const entry = view === 'places' && lookup.rooms.get(room);
  if (!head || !entry || entry.room.shops) return;
  const holder = document.createElement('div');
  holder.innerHTML = roomHtml(entry);
  head.replaceWith(holder.querySelector('.se-room-head'));
}

function onTrainerAction(button, holder) {
  const action = button.dataset.action, k = Number(button.dataset.k);
  const trainer = lookup.trainers.get(holder.dataset.key);
  if (!trainer) return;
  const card = holder.closest('.se-card');
  if (action === 'close') { open = null; refresh(holder); return; }
  if (action === 'unlink') { const pair = lookup.pairs.get(trainer.key); if (pair) unlinked.add(pair.id); refresh(holder, { editor: false }); return; }
  const version = editable();
  if (action === 'add') {
    const partner = linkedPartner(trainer, k);
    teamFor(version, trainer)[k] = newMember(trainer);
    mirror(trainer, partner, k);
    open = { card: card?.dataset.card, key: trainer.key, k };
  } else if (action === 'remove') {
    const team = teamFor(version, trainer);
    if (team.filter((member, at) => member && !member.shadow && at !== k).length + trainer.team.filter(member => member?.shadow).length === 0) {
      setStatus('A trainer needs at least one Pokémon.', 'error');
      return;
    }
    const partner = linkedPartner(trainer, k);
    team[k] = null;
    mirror(trainer, partner, k);
    open = null;
  } else if (action === 'reset-member') {
    const original = trainer.team[k], partner = linkedPartner(trainer, k);
    if (original?.shadow) delete version.shadows[original.shadow];
    else { teamFor(version, trainer)[k] = clone(original); mirror(trainer, partner, k); }
  } else if (action === 'reset-trainer') {
    const pair = lookup.pairs.get(trainer.key), partner = pair && !unlinked.has(pair.id) && teamsMatch(trainer, lookup.trainers.get(pair.partner)) ? lookup.trainers.get(pair.partner) : null;
    for (const each of [trainer, partner].filter(Boolean)) delete version.trainers[each.key];
    for (const member of trainer.team) if (member?.shadow) delete version.shadows[member.shadow];
    open = null;
  } else if (action === 'learnset') {
    const partner = linkedPartner(trainer, k), member = memberToChange(trainer, k);
    member.moves = levelUpMoves(member.species, member.level);
    mirror(trainer, partner, k);
  } else if (action === 'competitive') {
    const moves = competitiveMoves(trainer, memberOf(trainer, k));
    if (!moves) { setStatus(`${speciesName(memberOf(trainer, k).species)} has no competitive moves it can know at this level.`, 'error'); return; }
    const partner = linkedPartner(trainer, k), member = memberToChange(trainer, k);
    member.moves = moves;
    mirror(trainer, partner, k);
  } else return;
  refresh(holder);
  changed();
}

function onShopAction(button, holder) {
  const action = button.dataset.action, i = Number(button.dataset.i);
  const shop = state.data.shops.find(each => each.id === Number(holder.dataset.shop));
  if (!shop) return;
  const version = editable(), items = [...shopItems(shop, version)];
  const picker = holder.querySelector('.se-add-item'), adding = picker?.value;
  if (action === 'add-item') {
    const id = Number(adding);
    if (items.includes(id)) { setStatus('The shop already sells that.', 'error'); return; }
    items.push(id);
  } else if (action === 'remove-item') items.splice(i, 1);
  else if (action === 'up' && i > 0) [items[i - 1], items[i]] = [items[i], items[i - 1]];
  else if (action === 'down' && i < items.length - 1) [items[i + 1], items[i]] = [items[i], items[i + 1]];
  else if (action === 'reset-shop') delete version.shops[shop.id];
  else return;
  if (action !== 'reset-shop') version.shops[shop.id] = items;
  const next = document.createElement('div');
  next.innerHTML = shopHtml(shop, holder.classList.contains('se-card-solo'));
  const fresh = next.firstElementChild;
  if (adding) fresh.querySelector('.se-add-item').value = adding;
  holder.replaceWith(fresh);
  changed();
}

function onDetailClick(event) {
  const target = event.target;
  const go = target.closest('[data-goto]');
  if (go) { goTo(go.dataset.goto, go.dataset.gotoCard); return; }
  const shop = target.closest('[data-shop]');
  const button = target.closest('[data-action]');
  if (shop && button) { onShopAction(button, shop); return; }
  const holder = target.closest('[data-key]');
  if (button && holder) { onTrainerAction(button, holder); return; }
  const card = target.closest('.se-card[data-card]');
  if (!card) return;
  const entry = lookup.cards.get(card.dataset.card), s = cardState(entry.card);
  const stage = target.closest('[data-stage]'), after = target.closest('[data-after]'), tile = target.closest('.se-tile[data-k]');
  if (stage) { s.stage = Number(stage.dataset.stage); s.after = false; open = null; }
  else if (after) { s.after = after.dataset.after === '1'; if (open?.card === entry.card.key) open = null; }
  else if (tile) {
    const key = card.dataset.key, k = Number(tile.dataset.k);
    open = open && open.card === entry.card.key && open.key === key && open.k === k ? null : { card: entry.card.key, key, k };
  } else return;
  refresh(card);
  if (tile && open) $('story-detail').querySelector(`.se-card[data-card="${CSS.escape(entry.card.key)}"] .se-editor`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// Show a room, and a card in it
function goTo(key, cardKey = null) {
  if (!lookup.rooms.has(key)) return;
  view = 'places';
  room = key;
  localStorage.setItem(roomKey(), key);
  openAreas = new Set([lookup.rooms.get(key).area.key]);
  open = null;
  renderViews();
  renderList();
  renderDetail();
  const detail = $('story-detail');
  detail.scrollTop = 0;
  if (cardKey) {
    const card = detail.querySelector(`.se-card[data-card="${CSS.escape(cardKey)}"]`);
    if (card) { card.scrollIntoView({ block: 'center' }); card.classList.add('se-flash'); setTimeout(() => card.classList.remove('se-flash'), 1600); }
  }
}

// ---- the bar ----
function selectVersion(id) {
  currentId = id || null;
  open = null;
  renderBar();
  renderList();
  renderDetail();
}

async function flush() { if (saveTimer) await save(); else await saving; }

function wire() {
  $('story-views').addEventListener('click', event => {
    const button = event.target.closest('[data-view]');
    if (!button || !state || button.dataset.view === view) return;
    view = button.dataset.view;
    $('story-search').value = '';
    open = null;
    renderViews();
    renderList();
    renderDetail();
  });
  $('story-search').addEventListener('input', () => renderList());
  $('story-list').addEventListener('click', event => {
    const target = event.target;
    const area = target.closest('[data-area]'), place = target.closest('[data-room]');
    const shadow = target.closest('[data-shadow]'), shop = target.closest('[data-shop-entry]');
    if (area) {
      const key = area.dataset.area;
      if (openAreas.has(key)) openAreas.delete(key);
      else {
        openAreas.add(key);
        const first = (state.data.places || []).find(each => each.key === key)?.rooms[0];
        if (first && lookup.rooms.get(room)?.area.key !== key) { goTo(first.key); return; }
      }
      renderList();
    } else if (place) goTo(place.dataset.room, place.dataset.card || null);
    else if (shadow) { shadowId = Number(shadow.dataset.shadow); renderList(); renderDetail(); $('story-detail').scrollTop = 0; }
    else if (shop) { shopId = Number(shop.dataset.shopEntry); renderList(); renderDetail(); $('story-detail').scrollTop = 0; }
  });
  $('story-detail').addEventListener('change', event => { if (!event.target.closest('[data-shop]')) onTrainerChange(event); });
  $('story-detail').addEventListener('click', onDetailClick);
  $('story-version').addEventListener('change', event => selectVersion(event.target.value));
  $('story-name').addEventListener('input', event => {
    const version = current();
    if (!version) return;
    version.name = event.target.value.slice(0, 40);
    changed({ list: false });
  });
  $('story-name').addEventListener('change', () => renderBar());
  $('story-new').addEventListener('click', () => {
    const version = { id: newId(), name: uniqueName(NEW_NAME), created: Date.now(), updated: Date.now(), trainers: {}, shadows: {}, shops: {} };
    state.versions.push(version);
    selectVersion(version.id);
    changed();
    $('story-name').select();
  });
  $('story-duplicate').addEventListener('click', () => {
    const from = current();
    if (!from) return;
    const { summary, ...copy } = clone(from);
    const version = { ...copy, id: newId(), name: uniqueName(`${from.name} copy`.slice(0, 40)), created: Date.now(), updated: Date.now() };
    state.versions.push(version);
    selectVersion(version.id);
    changed();
  });
  $('story-delete').addEventListener('click', () => {
    const version = current();
    if (!version) return;
    if (!window.confirm(`Delete "${version.name}"? Export it first if you might want it again.`)) return;
    state.versions = state.versions.filter(each => each.id !== version.id);
    if (state.active === version.id) state.active = null;
    selectVersion(state.versions[0]?.id || null);
    changed();
  });
  $('story-play').addEventListener('change', event => {
    const version = current();
    if (!version) return;
    state.active = event.target.checked ? version.id : null;
    renderBar();
    changed({ list: false });
  });
  $('story-export').addEventListener('click', async () => {
    const version = current();
    if (!version) return;
    try {
      await flush();
      const result = await window.colo.storyEditorExport(version.id);
      if (!result?.cancelled) setStatus(`Exported "${version.name}" as ${result.file}.`, 'saved');
    } catch (error) { setStatus(`Couldn't export: ${message(error)}`, 'error'); }
  });
  const importFiles = async paths => {
    try {
      await flush();
      const result = await window.colo.storyEditorImport(paths);
      if (result?.cancelled) return;
      state.versions = result.versions;
      state.active = result.active;
      const id = result.imported?.[result.imported.length - 1];
      selectVersion(id || currentId);
      const version = current();
      setStatus(`Imported "${version?.name}". Turn on Play with this version to play with it.`, 'saved');
    } catch (error) { setStatus(`Couldn't import: ${message(error)}`, 'error'); }
  };
  $('story-import').addEventListener('click', () => importFiles(null));
  const page = $('page-story');
  page.addEventListener('dragover', event => { if (event.dataTransfer?.types?.includes('Files')) { event.preventDefault(); page.classList.add('drag-over'); } });
  page.addEventListener('dragleave', event => { if (event.target === page) page.classList.remove('drag-over'); });
  page.addEventListener('drop', event => {
    page.classList.remove('drag-over');
    const files = [...(event.dataTransfer?.files || [])].map(file => window.colo.droppedPath?.(file)).filter(Boolean);
    if (!files.length) return;
    event.preventDefault();
    importFiles(files);
  });
}

wire();
// Each card's trainer portrait is drawn once it's shown (trainer-portraits.js), however the card came to be drawn
const portraitsDue = new MutationObserver(() => { if (visible && state) fillPortraits($('page-story'), state.game); });
portraitsDue.observe($('page-story'), { childList: true, subtree: true });
window.coloStoryEditor = {
  show() { visible = true; load(); },
  hide() { visible = false; flush(); }
};
