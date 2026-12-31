// The Story editor's page: the story's places in the order the player reaches them, each room's trainers with their
// teams as the version chosen at the top changes them, the Shadow Pokémon, and the shops. Every change is saved a moment
// after it's made (the main process checks each value against the disc: story-edits.js normalizeVersion).
//
// A trainer met more than once in a room is one card with a button for each battle. A battle the game plays once its
// Shadow Pokémon is snagged (the same team, another Pokémon in its place) is the same battle's "Already snagged" side,
// and while the two teams match, a change to one goes to the other too. A Shadow Pokémon is one Pokémon wherever it's
// met, so a change to it shows in every battle it's in. The version marked to play with is what the game's story uses.

import { npcPage } from './story-npcs-page.js';
import { planShadows, swapShadows } from './story-shadows-page.js';
import { editTrainerColors } from './story-colors-page.js';
import { openLibrary } from './shared-library-page.js';
import { chooseBatch, speciesBrowser } from './story-batch-page.js';
import { appearances, copyRun, drawFor, evolve, heldOptions, heldRoller, levelFor, ordinary, pickSpecies, randomSize, sizedTeam, transplant } from './story-teams.mjs';
import { balancePage } from './story-balance-page.js';
import { dialoguePage } from './story-dialogue-page.js';
import { storyPolicy } from './story-policy-page.js';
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
let room = null, openAreas = new Set(), shadowId = null, addedShadow = null, shopId = null;
const fieldSelection = { spots: 0, tms: 1, chests: 1 };
const fieldView = () => Object.hasOwn(fieldSelection, view);
let open = null;           // the member whose fields are shown: { card, key, k }
let showing = 'disc';      // the teams shown: 'disc' (the disc's, as the version changes them) or 'run' (the save's run, read-only)
const cardStates = new Map(), unlinked = new Set();
let copyingDisc = false;
let currentId = null, saveTimer = null, saving = Promise.resolve(), statusTimer = null;
let edits = 0;             // changes made: a save's reply replaces the versions only if none came after it was sent
let shopPick = null;       // the item last chosen to add to a shop, chosen again in every shop's list
let options = null;        // the <option> lists, made once per disc
let lookup = null;         // id -> thing maps, and where everything is

const escape = text => String(text ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fields = member => member && { species: member.species, level: member.level, item: member.item, moves: member.moves, ability: member.ability,
  nature: member.nature, gender: member.gender, ivs: member.ivs, evs: member.evs, shiny: member.shiny || undefined, megaWhen: member.megaWhen || undefined, shadowMoves: member.shadowMoves, addShadow: member.addShadow ? true : undefined,
  catchRate: member.catchRate, heart: member.heart, replacement: member.replacement };
// (two paired teams match whether or not one has a Pokémon made a Shadow Pokémon: the team after it's snagged hasn't)
const matchFields = member => member && { ...fields(member), shadowMoves: member.addShadow ? undefined : member.shadowMoves, addShadow: undefined, replacement: undefined, catchRate: undefined, heart: undefined };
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

const full = () => state.versions.length >= state.maxVersions;

function baseStatus() {
  if (!state) return '';
  const version = current();
  if (!version && full()) return `All ${state.maxVersions} versions are in use. Choose one to edit or delete one to start from the disc.`;
  if (!state.takesEdits) return 'This version of the game can\'t play story edits yet. Update the game (Play page) to play with them.';
  if (state.data.later?.tools === false) return 'Update the game on the Play page for the latest Story editor features. Your edits are saved.';
  if (state.data.later?.extras === false) return 'Update the game on the Play page to use battle quotes, shiny opponents, chests, TMs and Poké Spots. Your edits are still saved.';
  if (!version) return 'Your first change starts a version of your own. Until then, the game plays as it does on the disc.';
  const { trainers, shadows, shops, prices } = version.summary || { trainers: 0, shadows: 0, shops: 0, prices: 0 };
  const parts = [trainers && plural(trainers, 'trainer'), shadows && `${shadows} Shadow Pokémon`, shops && plural(shops, 'shop'), prices && plural(prices, 'price')].filter(Boolean);
  for (const [field, label] of [['quotes', 'trainer with quotes'], ['chests', 'chest'], ['tms', 'TM'], ['spots', 'Poké Spot'], ['dialogue', 'message'], ['names', 'name'], ['models', 'battle model'], ['npcs', 'field model'], ['localModels', 'imported model'], ['palettes', 'palette'], ['gifts', 'starter or gift'], ['scents', 'scent'], ['attacks', 'move'], ['growth', 'evolution or growth edit'], ['presets', 'saved team']]) {
    const n = version.summary?.[field];
    if (n) parts.push(field === 'quotes' ? `${plural(n, 'trainer')} with quotes` : plural(n, label));
  }
  const rules = Object.keys(version.rules || {}).length;
  if (rules) parts.push(plural(rules, 'rule'));
  const playing = state.active === version.id ? 'You play with this version, except in online co-op, which plays the disc as it is.' : state.active ? 'You play with another version.' : 'You play without edits: turn on Play with this version to use it.';
  return parts.length ? `${parts.join(', ')} changed. ${playing}` : `No changes yet. ${playing}`;
}

const current = () => state?.versions.find(version => version.id === currentId) || null;

// ---- loading ----
const dialogue = dialoguePage({ escape, message, current, editable, changed, redraw() {
  if (view === 'dialogue' && state) { renderList(); renderDetail(); }
} });
const balanceView = () => view === 'attacks' || view === 'growth';
const balance = balancePage({ escape, sprite, current, editable, changed, renderList, renderDetail,
  info: () => ({ view, lookup, catalog: state.data.balance, later: state.data.later, game: state.game }) });
const npcs = npcPage({ escape, editable, current, changed, renderList, renderDetail, rememberBatch, finishBatch,
  info: () => state.data, cast: () => lookup.cast, paint: paintTrainer });
const policy = storyPolicy({ escape, editable, current, changed, renderDetail, preview: previewRules });
let previewKey = '', previewGeneration = 0;
async function previewRules() {
  const { rules, useRecommendations } = current() || {};
  const key = JSON.stringify([rules || {}, Boolean(useRecommendations)]);
  if (key === previewKey) return;
  previewKey = key;
  const generation = ++previewGeneration;
  try {
    const later = await window.colo.storyEditorPreview(rules, useRecommendations);
    if (!state || generation !== previewGeneration) return;
    state.data.later = later;
    prepare();
    if (view !== 'rules') { renderList(); renderDetail(); }
  } catch (error) {
    if (generation === previewGeneration) { previewKey = ''; setStatus(message(error), 'error'); }
  }
}

async function load() {
  if (loading) return loading;
  loading = (async () => {
    try {
      $('story-loading')?.removeAttribute('hidden');
      const next = await window.colo.storyEditor();
      const sameDisc = state && state.game === next.game && state.data.trainers.length === next.data.trainers.length;
      if (!sameDisc) { dialogue.reset(); npcs.reset(); giftId = courseIndex = slotIndex = 0; }
      state = next;
      previewGeneration++;
      previewKey = JSON.stringify([{}, false]);
      if (view === 'spots' && !state.data.spots.length) view = 'places';
      prepare();   // The same disc can have different packs, moves and items after a settings change.
      if (!sameDisc) { copiedMember = copiedTeam = undoBatch = null; cardStates.clear(); unlinked.clear(); open = null; shadowId = null; addedShadow = null; shopId = null; room = null; }
      const remembered = localStorage.getItem(selectedKey());
      try { showing = localStorage.getItem(showKey()) === 'run' ? 'run' : 'disc'; } catch (_) { showing = 'disc'; }
      currentId = state.versions.some(version => version.id === currentId) ? currentId
        : state.versions.some(version => version.id === remembered) ? remembered : state.active || state.versions[0]?.id || null;
      if (!room || !lookup.rooms.has(room)) {
        const saved = localStorage.getItem(roomKey());
        room = lookup.rooms.has(saved) ? saved : lookup.firstRoom;
      }
      if (room) openAreas.add(lookup.rooms.get(room).area.key);
      await previewRules();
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

// The later games' items (main.js storyLater, storyLaterLists `group`): each group's heading, the settings that put it in the
// game (the game has these items only under them: host/gen4.c colo_gen4_item_row; the mints are only of use with theirs)
const ITEM_GROUPS = [
  ['gen4', 'Generation 4 items', 'Diamond and Pearl (Gen 4) battle rules or later'],
  ['gen6', 'Generation 5 and 6 items', 'X and Y (Gen 6) battle rules or later, or the Gen 6 items rule'],
  ['machines', 'Game Corner TMs', 'an updated game and the move’s generation'],
  ['balls', 'Game Corner Poké Balls', 'an updated game'],
  ['mega', 'Mega Stones', 'X and Y (Gen 6) battle rules or later, or the Mega Evolution rule'],
  ['z', 'Z-Crystals', 'Sun and Moon (Gen 7) battle rules, or the Z-Moves rule'],
  ['gen7', 'Generation 7 items', 'Sun and Moon (Gen 7) battle rules, or the Gen 7 items rule'],
  ['caps', 'Bottle Caps · Hyper Training', 'an updated game'],
  ['mints', 'Nature mints', 'the Nature mints switch (Settings → Gameplay)']
];
// What a later item needs to be held in battle or sold, or '' for one it is now (an older game takes none of them)
function itemNeeds(item) {
  if (!item?.group || item.available !== false) return '';
  if (!shadowsTaken() || item.needsUpdate) return 'an update of the game (Play page)';
  return ITEM_GROUPS.find(([key]) => key === item.group)?.[2] || 'later battle rules';
}
const itemOrder = new Intl.Collator(undefined, { numeric: true });
const sortedItems = list => [...list].sort((a, b) => itemOrder.compare(a.name, b.name));
const itemLabel = item => escape(item.name) + (item.group === 'machines' && !item.available ? ' (off)' : '');
// The Held item list: the disc's items, then the later games' by group, every one of them to choose (one the settings
// leave out now stays in the version and is held once they put it in: compileEdits leaves it out until then)
function itemOptions(discItems, laterItems, chest = false) {
  const optionsOf = list => sortedItems(list).map(item => `<option value="${item.id}">${itemLabel(item)}</option>`).join('');
  const groups = ITEM_GROUPS.map(([key, label]) => [label, laterItems.filter(item => item.group === key)]).filter(([, list]) => list.length);
  const empty = chest ? '' : '<option value="0">No item</option>';
  if (!groups.length) return empty + optionsOf(discItems);
  return `${empty}<optgroup label="${state.data.game === 'xd' ? 'XD' : 'Colosseum'}'s items">${optionsOf(discItems)}</optgroup>`
    + groups.map(([label, list]) => {
      const off = list.every(item => item.available === false);
      return `<optgroup label="${escape(off ? `${label} (available with ${itemNeeds(list[0])})` : label)}">${optionsOf(list)}</optgroup>`;
    }).join('');
}
// The list of items to add to a shop: the disc's, then the later games' by group (one the settings leave out now stays in
// the shop and is sold once they put it in: compileEdits leaves it out until then), each with its price
function shopItemOptions(discItems, laterItems) {
  const optionsOf = list => sortedItems(list).map(item => `<option value="${item.id}">${itemLabel(item)} · ₽${item.price || 0}</option>`).join('');
  const groups = ITEM_GROUPS.map(([key, label]) => [label, laterItems.filter(item => item.group === key)]).filter(([, list]) => list.length);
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
  const cast = new Map();
  for (const row of state.data.trainers) if (row.model && !cast.has(row.model)) cast.set(row.model, `${row.className} ${row.name}`.trim());
  const speciesOptions = list => sorted(list).map(each => `<option value="${each.id}">${escape(each.name)}</option>`).join('');
  const laterGroups = [['Generation 4 Pokémon', each => each.generation === 4], ['Generation 5 and 6 Pokémon', each => each.generation === 6],
    ['Generation 7 Pokémon', each => each.generation === 7], ['Pokémon packs', each => each.pack]]
    .map(([label, test]) => [label, listed(later.species).filter(test)]).filter(([, list]) => list.length);
  options = {
    species: laterGroups.length
      ? `<optgroup label="${state.data.game === 'xd' ? 'XD' : 'Colosseum'}'s Pokémon">${speciesOptions(state.data.species)}</optgroup>`
        + laterGroups.map(([label, list]) => `<optgroup label="${escape(label)}">${speciesOptions(list)}</optgroup>`).join('')
      : speciesOptions(state.data.species),
    visitors: speciesOptions(listed(species).filter(each => each.id !== 413 && each.id !== 414)),
    chestItems: itemOptions(state.data.items.filter(item => [1, 2, 3, 4, 6].includes(item.kind)), later.items, true),
    moves: '<option value="0">—</option>' + sorted(listed(moves).filter(move => !move.shadow)).map(move => `<option value="${move.id}">${escape(move.name)}</option>`).join(''),
    shadowMoves: '<option value="0">—</option>' + sorted(moves.filter(move => move.shadow)).map(move => `<option value="${move.id}">${escape(move.name)}</option>`).join(''),
    items: itemOptions(state.data.items, later.items.filter(item => !item.bagOnly)),
    shopItems: shopItemOptions(state.data.items, later.items),
    natures: '<option value="">Random</option>' + natures.map((nature, i) => `<option value="${i}">${escape(nature)}</option>`).join(''),
    genders: '<option value="">Random</option>' + genders.map((gender, i) => `<option value="${i}">${escape(gender)}</option>`).join('')
  };
  // all moves for a member whose current move is a Shadow move (Colosseum's trainers don't have them)
  options.allMoves = '<option value="0">—</option>' + sorted(listed(moves)).map(move => `<option value="${move.id}">${escape(move.name)}</option>`).join('');

  lookup = { cast: [...cast].sort((a, b) => a[1].localeCompare(b[1])),
    species: new Map(species.map(each => [each.id, each])), moves: new Map(moves.map(each => [each.id, each])),
    items: new Map(items.map(each => [each.id, each])), trainers: new Map(state.data.trainers.map(each => [each.key, each])),
    rooms: new Map(), cards: new Map(), people: new Map(), pairs: new Map(), met: new Map(), shops: new Map(), firstRoom: null
  };
  for (const gift of state.data.gifts) {
    const key = `gift:${gift.id}`;
    lookup.trainers.set(key, { key, name: gift.name, gift: gift.id, team: [gift.member] });
  }
  const places = state.data.places || [];
  places.forEach((area, number) => {
    area.number = area.other ? null : number + 1;
    const shops = state.data.shops.filter(shop => !shop.locked && shop.name.startsWith(area.name));
    if (shops.length && !area.rooms.some(place => place.shops)) area.rooms = [...area.rooms, { key: `${area.key}/#shops`, name: shops.length === 1 ? shops[0].name.slice(area.name.length).trim() || 'Shop' : 'Shops', shops, cards: [] }];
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
  if (trainer.after) return memberOf(trainer.after, trainer.slot, version)?.replacement || trainer.team[0];
  if (trainer.gift !== undefined) return version?.gifts?.[trainer.gift] || trainer.team[0];
  const original = trainer.team[k];
  if (original?.shadow) return shadowOf(original.shadow, version);
  const edited = version?.trainers[trainer.key];
  return edited ? edited[k] : original;
}
function shadowOf(id, version = current()) { return version?.shadows[id] || state.data.shadows[id]?.member || null; }

// ---- Your run: the trainers' Pokémon as the save's run and Difficulty make them in the game (main.js storyRunView) ----
const showKey = () => `orre-story-show-${state?.game}`;
const runOn = () => showing === 'run' && state?.teams?.state === 'ok';
// What a team shows at `k`: the run's member, read-only, or the version's
function shownMember(trainer, k) {
  const run = runOn() ? state.teams.trainers[trainer.key] : null;
  return run ? run[k] || null : memberOf(trainer, k);
}
function shownShadow(id) { return runOn() && state.teams.shadows[id] ? state.teams.shadows[id] : shadowOf(id); }
// The Shadow Pokémon the run has that the disc hasn't (More Shadow Pokémon's, and a version's added ones it played), each
// with the first battle it's in
function runExtraShadows() {
  if (!runOn()) return [];
  const list = [];
  for (const [key, id] of Object.keys(state.teams.shadows).map(id => [id, Number(id)])) {
    if (state.data.shadows[key]) continue;
    const trainer = state.data.trainers.find(each => (state.teams.trainers[each.key] || []).some(member => member?.shadow === id));
    const where = trainer && [...lookup.cards.values()].find(each => each.card.stages.some(stage => stage.keys.includes(trainer.key)));
    if (where) list.push({ id, member: state.teams.shadows[key], where });
  }
  return list.sort((a, b) => a.id - b.id);
}
// How the run's member differs from the disc's: '' for not at all
function runChange(original, member) {
  if (!member) return '';
  if (!original) return 'added';
  if (original.species !== member.species) return `was ${speciesName(original.species)} Lv ${original.level}`;
  return original.level !== member.level ? `was Lv ${original.level}` : '';
}

// ---- Shadow Pokémon a version adds (an extra Shadow id each in the game: host/storyedits.c) ----
const ADDED_SHADOWS = { colosseum: 206, xd: 44 };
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
  return Boolean(version.names?.[trainer.nameId] || version.models?.[trainer.key] || version.quotes?.[trainer.key]) || trainer.team.some((_, k) => !same(fields(originalOf(trainer, k)), fields(memberOf(trainer, k, version))));
}
const cardTrainers = card => card.stages.flatMap(stage => stage.keys).map(key => lookup.trainers.get(key));
const cardEdited = card => cardTrainers(card).some(trainer => trainerEdited(trainer));
const roomEdited = place => place.shops ? place.shops.some(shop => shopEdited(shop)) : place.cards.some(card => cardEdited(card));
function shopItems(shop, version = current()) { return version?.shops[shop.id] || shop.items; }
function shopEdited(shop, version = current()) {
  return (Boolean(version?.shops[shop.id]) && !same(version.shops[shop.id], shop.items)) || shopItems(shop, version).some(id => priceEdited(id, version));
}
// An item's prices as the version has them (story-edits.js itemPrice): its own, or the version's for it, in every shop
function itemPrice(id, version = current()) {
  const item = lookup.items.get(id), own = version?.prices?.[id];
  return { price: own?.price ?? item?.price ?? 0, coupons: own?.coupons ?? item?.coupons ?? 0 };
}
const priceEdited = (id, version = current()) => Boolean(version?.prices?.[id]);
const pricesTaken = () => state.data.later?.prices?.ok !== false;
// A Pokémon's abilities to choose from, [{ slot, name, hidden, off }]: as the player's battle rules play them (main.js
// storyAbilities: Breloom's Poison Heal under generation 4's rules, its hidden Technician), else the disc's or its
// pack's names. Slot 2 is its hidden ability, `off` while the Hidden abilities mechanic is.
function abilitiesOf(species) {
  const ruled = state.data.later?.abilities?.[species];
  if (ruled?.length) return ruled;
  return (lookup.species.get(species)?.abilities || []).map((name, slot) => name ? { slot, name } : null).filter(Boolean);
}
// Why a hidden ability doesn't play now, or '' when it does: the game takes it, and the mechanic is on
function hiddenOff(ability) {
  if (state.data.later?.hidden?.ok === false) return 'game';
  return ability?.off || state.data.later?.hidden?.on === false ? 'rules' : '';
}
const shadowEdited = id => Boolean(current()?.shadows[id]) && !same(fields(state.data.shadows[id]?.member), fields(shadowOf(id)));

// The version to change: the one shown, or a new one made for the first change
function editable() {
  let version = current();
  if (version) return version;
  version = { id: newId(), name: uniqueName(NEW_NAME), created: Date.now(), updated: Date.now(), trainers: {}, shadows: {}, shops: {}, prices: {}, quotes: {}, chests: {}, tms: {}, spots: {} };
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
  edits++;
  $('story-undo-batch').hidden = undoBatch?.id !== currentId || undoBatch.after !== edits;
  if (list) { renderList(); renderViews(); }
  setStatus('Saving…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, SAVE_DELAY);
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const entry = { active: state.active, versions: state.versions.map(({ summary, ...version }) => version) }, sent = edits;
  saving = saving.then(async () => {
    try {
      const next = await window.colo.storyEditorSave(entry);
      // the main process's checked versions, unless something changed after they were sent (an item added to a shop
      // while the save before was on its way): the next save's reply has that
      if (saveTimer || sent !== edits) return;
      state.versions = next.versions;
      state.active = next.active;
      state.teams = next.teams;
      if (!state.versions.some(version => version.id === currentId)) currentId = state.active || state.versions[0]?.id || null;
      renderBar();
      renderList();
      setStatus(`Saved. ${baseStatus()}`, 'saved');
    } catch (error) { setStatus(`Couldn't save: ${message(error)}`, 'error'); return error; }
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
  $('story-disc').disabled = !version || copyingDisc;
  for (const id of ['story-delete', 'story-export']) $(id).disabled = !version;
  for (const id of ['story-new', 'story-duplicate', 'story-import', 'story-copy-run']) {
    $(id).disabled = full() || (id === 'story-duplicate' && !version);
    $(id).title = full() ? `Delete a version to make room. You can keep up to ${state.maxVersions}.`
      : id === 'story-import' ? 'Open a story edits file someone shared' : '';
  }
  $('story-play').checked = Boolean(version) && state.active === version.id;
  $('story-play').disabled = !version;
  $('story-copy-run').hidden = !runOn();
  $('story-undo-batch').hidden = undoBatch?.id !== currentId || undoBatch.after !== edits;
  if (version) localStorage.setItem(selectedKey(), version.id);
  setStatus(baseStatus(), state.takesEdits ? '' : 'warn');
  const note = teamsNote();
  $('story-teams-text').textContent = note;
  $('story-teams-note').hidden = !note;
  for (const button of document.querySelectorAll('#story-show [data-show]')) {
    const on = button.dataset.show === showing;
    button.classList.toggle('on', on);
    button.setAttribute('aria-selected', String(on));
  }
}

// The teams here are the disc's: a save's randomized run and Difficulty give trainers other Pokémon in the game, and a
// version changes only the Pokémon it sets (main.js storyTeamsDiffer). Said above the teams so they aren't taken for the
// game's, with the switch to the run's (Your run, read-only) and why there are none to show yet.
function teamsNote() {
  const { randomized, difficulty, state: runState, decks = [], when } = state.teams || {};
  if (!randomized && !difficulty) return '';
  const why = randomized && difficulty ? 'Your save is a randomized run and Difficulty is on' : randomized ? 'Your save is a randomized run' : 'Difficulty is on';
  if (showing === 'run') {
    if (runState === 'update') return 'Update the game (Play page) to see your run\'s teams here. These are the disc\'s.';
    if (runState !== 'ok') return 'Open your save in the game once, then come back: the game shows your run\'s teams here when it loads your save. These are the disc\'s until then.';
    const day = when ? new Date(when).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
    const missing = state.data.game === 'xd' ? [[2, 'Mt. Battle'], [6, 'the Orre Colosseum']].filter(([kind]) => !decks.includes(kind)).map(([, name]) => name) : [];
    return `Your run: each trainer's Pokémon as your game had them${day ? ` on ${day}` : ''}, from your run, Difficulty and any version you played with. Marked ones differ from the disc. ${missing.length ? `${missing.join(' and ')} show${missing.length === 1 ? 's' : ''} the disc's teams. ` : ''}Edit a copy to make a new version from these teams.`;
  }
  const rest = randomized && difficulty ? 'as your run and Difficulty make them' : randomized ? 'as your run made them' : 'as Difficulty makes them';
  return `${why}, so trainers in your game don't have the Pokémon shown here: these are the teams as they are on the disc. A Pokémon you change or add here takes that place in your game; all the others stay ${rest}.`;
}

function renderViews() {
  const buttons = Array.from($('story-views').querySelectorAll('[data-view]'));
  for (const button of buttons) {
    if (button.dataset.view === 'npcs') button.hidden = !state.data.npcs?.length;
    if (button.dataset.view === 'spots') button.hidden = !state.data.spots.length;
    const on = button.dataset.view === view;
    button.setAttribute('aria-selected', String(on));
    button.classList.toggle('on', on);
  }
  const counts = { npcs: state.data.npcs?.length || 0, presets: current()?.presets?.length || 0, attacks: Object.keys(current()?.attacks || {}).length, growth: Object.keys(current()?.growth || {}).length, gifts: state.data.gifts.length, dialogue: Object.keys(current()?.dialogue || {}).length, rules: Object.keys(current()?.rules || {}).length, chests: state.data.chests.length, spots: state.data.spots.length, tms: state.data.tms.length, places: state.data.places?.reduce((n, area) => n + area.rooms.reduce((m, place) => m + place.cards.length, 0), 0) || 0,
    shadows: Object.keys(state.data.shadows).length + (runOn() ? runExtraShadows().length : addedShadows().length), shops: state.data.shops.filter(shop => !shop.locked).length };
  for (const [name, count] of Object.entries(counts)) { const small = document.querySelector(`#story-views [data-view="${name}"] small`); if (small) small.textContent = count; }
  // When the sidebar is short the same sections and counts live in a single menu.
  $('story-section').replaceChildren(...buttons.filter(button => !button.hidden)
    .map(button => new Option(button.textContent.trim(), button.dataset.view)));
  $('story-section').value = view;
  $('story-search').placeholder = view === 'npcs' ? 'Find a character or model' : view === 'presets' ? 'Find a team, trainer or Pokémon' : view === 'attacks' ? 'Find a move or type' : view === 'growth' ? 'Find a Pokémon or type' : view === 'gifts' ? 'Find starters or gifts' : view === 'dialogue' ? 'Find a phrase, area or number' : view === 'rules' ? 'Find a rule' : view === 'counts' ? 'Find a Pokémon or type' : fieldView() ? { chests: 'Search places or items', tms: 'Search TMs or moves', spots: 'Search spots or Pokémon' }[view] : view === 'places' ? 'Search trainers or Pokémon' : view === 'shadows' ? 'Search Shadow Pokémon' : 'Search shops or items';
}

const speciesName = id => lookup.species.get(id)?.name || '?';
const missingPack = member => member?.pack && lookup.species.get(member.species)?.pack !== member.pack;
const memberName = member => missingPack(member) ? 'Missing pack · ' + member.pack : speciesName(member?.species);
const memberSprite = (member, size) => sprite(missingPack(member) ? 0 : member?.species, size);
function sprite(speciesId, size = '') {
  const species = lookup.species.get(speciesId);
  return species?.sprite ? `<img class="se-sprite${size}" src="${species.sprite}" alt="" loading="lazy" draggable="false">`
    : `<span class="se-sprite${size} se-sprite-none" aria-hidden="true">${escape((species?.name || '?').slice(0, 2))}</span>`;
}
const query = () => $('story-search').value.trim().toLowerCase();
const teamWords = trainer => trainer.team.map((_, k) => shownMember(trainer, k)).filter(Boolean).map(member => memberName(member)).join(' ');

// A preset stores a copy of a party. A course slot points to a real
// trainer, so changes also appear in Places and in local practice.
let courseIndex = 0, slotIndex = 0;
function presetList(q) {
  const courses = state.data.courses;
  if (!courses[courseIndex]) courseIndex = slotIndex = 0;
  const course = courses[courseIndex];
  if (!course) return '';
  const slots = course.slots.map((key, i) => ({ i, trainer: lookup.trainers.get(key) })).filter(({ trainer }) =>
    trainer && (!q || [trainer.name, current()?.names?.[trainer.nameId], teamWords(trainer)].join(' ').toLowerCase().includes(q)));
  if (slots.length && !slots.some(row => slotIndex === row.i)) slotIndex = slots[0].i;
  return `<label class="se-course">Course<select aria-label="Battle course" data-course>
    ${courses.map(({ name }, i) => `<option value="${i}"${i === courseIndex ? ' selected' : ''}>${escape(name)}</option>`).join('')}
    </select></label>
    ${slots.map(({ i, trainer }) => `<button type="button" class="se-room ${slotIndex === i ? 'selected' : ''}" data-preset-slot="${i}">
      <span>${i + 1}. ${escape(current()?.names?.[trainer.nameId] || trainer.name)}${trainerEdited(trainer) ? '<i class="se-dot" title="Edited"></i>' : ''}</span>
      <small>${escape(levels(trainer))}</small></button>`).join('') || '<p class="helper">No matching teams on this course.</p>'}`;
}
function presetDetail() {
  const course = state.data.courses[courseIndex], key = course?.slots[slotIndex];
  const trainer = lookup.trainers.get(key);
  const card = [...lookup.cards.values()].find(row => row.card.stages.some(stage => stage.keys.includes(key)))?.card;
  if (!trainer || !card) return '<p class="helper">Select a team on this course.</p>';
  const s = cardState(card);
  s.stage = card.stages.findIndex(stage => stage.keys.includes(key));
  s.after = card.stages[s.stage].keys[1] === key;
  const saved = current()?.presets || [];
  const shared = state.data.courses.filter(c => c !== course && c.slots.includes(key)).map(c => c.name);
  return `<div class="se-room-head"><div><span class="se-crumb">Battle presets · Team ${slotIndex + 1}</span><h2>${escape(course.name)}</h2></div></div>
    ${shared.length ? `<p class="helper se-note">This team also appears in ${escape(shared.join(', '))}. Changes apply in both places.</p>` : ''}
    ${course.name.startsWith('Battle Now') ? '<p class="helper">The game chooses two of these eight teams. Battle Now removes their held items.</p>' : ''}
    ${runOn() ? '' : `<article class="se-card se-presets">
      <div class="se-tool-row"><label>Preset name<input type="text" data-preset-name maxlength="48" value="${escape((current()?.names?.[trainer.nameId] || trainer.name) + ' · ' + levels(trainer))}"></label>
        <button type="button" class="subtle se-small" data-preset="save" ${saved.length >= 64 ? 'disabled' : ''}>+ Save team</button></div>
      ${saved.length ? `<div class="se-tool-row"><label>Saved teams · ${saved.length} / 64<select data-preset-choice>
        ${saved.map((p, i) => `<option value="${i}">${escape(p.name)}</option>`).join('')}</select></label>
        <button type="button" class="subtle se-small" data-preset="load">Use team</button>
        <button type="button" class="se-link" data-preset="remove">Delete preset</button></div>` : ''}
      <p class="helper">Save a copy in this version to reuse on another course. Choose Use team to replace the selected lineup.</p>
    </article>`}
    <div class="se-cards">${cardHtml(card)}</div>`;
}
function editPreset(action) {
  if (runOn()) return;
  const trainer = lookup.trainers.get(state.data.courses[courseIndex]?.slots[slotIndex]);
  if (!trainer) return;
  const detail = $('story-detail');
  const i = Number(detail.querySelector('[data-preset-choice]')?.value);
  if (action === 'save') {
    const input = detail.querySelector('[data-preset-name]'), name = input.value.trim();
    if (!name) { input.focus(); return; }
    const presets = editable().presets ||= [];
    if (presets.length >= 64) return;
    presets.unshift({ name, team: membersOf(trainer).map(ordinary) });
  } else {
    const preset = current()?.presets?.[i];
    if (!preset) return;
    if (action === 'load') {
      rememberBatch();
      writeTeam(trainer, preset.team);
      finishBatch();
      return;
    }
    if (!confirm(`Delete “${preset.name}” from saved teams? Teams already in play will stay as they are.`)) return;
    current().presets.splice(i, 1);
  }
  changed();
  renderDetail();
}

function renderList() {
  if (!state) return;
  const list = $('story-list'), scroll = list.scrollTop, q = query();
  if (view === 'npcs') list.innerHTML = npcs.list(q);
  else if (view === 'presets') list.innerHTML = presetList(q);
  else if (balanceView()) list.innerHTML = balance.list(q);
  else if (view === 'gifts') list.innerHTML = giftList(q);
  else if (view === 'dialogue') list.innerHTML = dialogue.list(q);
  else if (view === 'counts') list.innerHTML = teamBrowser.list(lookup, q, appearances(lookup.cards.values(), shownMember, lookup.trainers));
  else if (view === 'rules') list.innerHTML = policy.list(state.rulesCatalog, q);
  else if (view === 'places') list.innerHTML = q ? searchHtml(q) : treeHtml();
  else if (view === 'shadows') list.innerHTML = shadowListHtml(q);
  else if (fieldView()) list.innerHTML = fieldListHtml(q);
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
    const name = [card.name, ...cardTrainers(card).map(displayName)].join(' ').toLowerCase();
    const rank = name.startsWith(q) ? 0 : name.includes(q) ? 1 : card.className.toLowerCase().includes(q) ? 2
      : `${cardTrainers(card).map(teamWords).join(' ')} ${place.name} ${area.name}`.toLowerCase().includes(q) ? 3 : -1;
    if (rank >= 0) found.push({ card, place, area, rank, order: found.length });
  }
  const results = found.sort((a, b) => a.rank - b.rank || a.order - b.order).slice(0, RESULTS);
  if (!results.length) return '<p class="helper pokedex-empty">No trainers match.</p>';
  return `<p class="se-list-label">${plural(found.length, 'match')}${found.length > RESULTS ? ` (first ${RESULTS})` : ''} · Enter opens first</p>` + results.map(({ card, place, area }) => {
    const trainer = lookup.trainers.get(card.stages[0].keys[0]);
    const team = trainer.team.map((_, k) => shownMember(trainer, k)).filter(Boolean).slice(0, 6).map(member => memberSprite(member, ' small')).join('');
    return `<button class="se-result" type="button" data-room="${escape(place.key)}" data-card="${escape(card.key)}">${trainerPortrait(trainer, 'small')}
      <span class="se-result-name"><b>${escape(displayName(trainer))}</b>${cardEdited(card) ? '<i class="se-dot" title="Edited"></i>' : ''}<small>${escape(card.className)}</small></span>
      <small class="se-result-where">${escape(area.name)} › ${escape(place.name)}</small><span class="se-result-team">${team}</span></button>`;
  }).join('');
}

// Match the save by identity, since removing an unplayed encounter can
// change all subsequent ids. XD remembers the trainer's displayed name.
function savedAdditions() {
  const unused = Object.entries(state.extraShadows || {});
  return addedShadows().map(entry => {
    const { trainer, member, k } = entry;
    const found = unused.findIndex(([, saved]) => saved.species === member.species &&
      (saved.trainer ? saved.trainer === trainer.index && (saved.slot == null || saved.slot === k)
        : saved.name && [trainer.name, displayName(trainer)].some(name => name.toLowerCase() === saved.name.toLowerCase())));
    const id = found < 0 ? 0 : Number(unused.splice(found, 1)[0][0]);
    return { ...entry, id };
  });
}

function shadowListHtml(q) {
  const ids = Object.keys(state.data.shadows).map(Number).sort((a, b) => a - b).filter(id => {
    if (!q) return true;
    const member = shownShadow(id), met = (lookup.met.get(id) || []).map(each => lookup.cards.get(each.card)?.card.name).join(' ');
    return `${memberName(member)} ${met} ${id} ${state.caught.includes(id) ? 'caught snagged' : 'missing'}`.toLowerCase().includes(q);
  });
  // the ones this version adds, after the story's (Your run: the ones the run has that the disc hasn't): each opens its
  // trainer's card
  const run = runOn();
  const added = (run ? runExtraShadows() : savedAdditions().map(entry => {
    const where = [...lookup.cards.values()].find(each => each.card.stages.some(stage => stage.keys.includes(entry.trainer.key)));
    return where && { ...entry, where };
  })).filter(entry => entry && (!q || `${speciesName(entry.member.species)} ${entry.where.card.name} ${state.caught.includes(entry.id) ? 'caught snagged' : 'missing'}`.toLowerCase().includes(q)));
  const addedHtml = added.length ? `<p class="se-list-label">${run ? 'More Shadow Pokémon in your run' : 'Added in this version'}</p>` + added.map(({ id, member, trainer, k, where }) => {
    const on = !run && addedShadow && addedShadow.key === trainer.key && addedShadow.k === k;
    const attrs = run
      ? `data-room="${escape(where.room.key)}" data-card="${escape(where.card.key)}"`
      : `data-added-shadow="${escape(trainer.key)}" data-added-k="${k}" aria-selected="${on}"`;
    return `<button class="pokedex-entry se-entry${on ? ' selected' : ''}" type="button" ${attrs}>
      ${memberSprite(member)}<span class="pokedex-entry-label"><span>${escape(memberName(member))} <small class="se-level">Lv ${member.level}</small></span>
      <small>${state.caught.includes(id) ? 'Snagged · ' : ''}${escape(where.card.name)} · ${escape(where.area.name)}</small></span></button>`;
  }).join('') : '';
  if (!ids.length && !added.length) return '<p class="helper pokedex-empty">No Shadow Pokémon match.</p>';
  return (added.length && ids.length ? '<p class="se-list-label">The story\'s</p>' : '') + ids.map(id => {
    const member = shownShadow(id), met = lookup.met.get(id) || [], on = id === shadowId;
    const who = met.length ? lookup.cards.get(met[0].card)?.card.name : 'Not in a battle';
    return `<button class="pokedex-entry se-entry${on ? ' selected' : ''}" type="button" data-shadow="${id}" aria-selected="${on}">
      ${memberSprite(member)}<span class="pokedex-entry-label"><span>${escape(memberName(member))} <small class="se-level">Lv ${member?.level ?? '?'}</small>${shadowEdited(id) ? '<i class="se-dot" title="Edited"></i>' : ''}</span>
      <small>#${id} · ${state.caught.includes(id) ? 'Snagged · ' : ''}${escape(who)}${met.length > 1 ? ` · ${plural(met.length, 'battle')}` : ''}</small></span></button>`;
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

// The three field lists use the same navigation and reset. A spot without an edit uses
// the player's normal draw, which may include more than the disc's three visitors.
const fieldOriginal = entry => view === 'spots' ? entry.species.map(species => ({ species }))
  : view === 'chests' ? { item: entry.item, count: entry.count } : entry.move;
const visitorName = pick => pick.pack && lookup.species.get(pick.species)?.pack !== pick.pack ? 'Missing pack' : speciesName(pick.species);
function fieldLabel(value) {
  if (view === 'spots') return value.map(visitorName).join(', ');
  if (view === 'chests') return `${lookup.items.get(value.item)?.name || 'Unavailable item'} × ${value.count}`;
  return lookup.moves.get(value)?.name || 'Unavailable move';
}
const fieldTitle = entry => view === 'chests' ? `${entry.name} · #${entry.id}` : entry.name;

function fieldListHtml(q) {
  return state.data[view].map(entry => {
    const edit = current()?.[view]?.[entry.id], original = fieldLabel(fieldOriginal(entry));
    const title = fieldTitle(entry), label = edit ? fieldLabel(edit) : view === 'spots' ? 'Usual visitors' : original;
    if (q && !`${title} ${original} ${label}`.toLowerCase().includes(q)) return '';
    const on = entry.id === fieldSelection[view];
    return `<button class="pokedex-entry se-entry${on ? ' selected' : ''}" type="button" data-field-entry="${entry.id}" aria-selected="${on}">
      <span class="pokedex-entry-label"><span>${escape(title)}${edit ? '<i class="se-dot" title="Edited"></i>' : ''}</span>
      <small>${escape(label)}</small></span></button>`;
  }).join('') || '<p class="helper pokedex-empty">No matches.</p>';
}

function fieldHtml() {
  const entry = state.data[view].find(each => each.id === fieldSelection[view]);
  if (!entry) return '';
  const edit = current()?.[view]?.[entry.id], original = fieldOriginal(entry), value = edit || original;
  const control = (field, label, list, id, available) =>
    `<label><span class="se-label">${label}</span><select data-field-change="${field}">
      ${available ? '' : `<option value="${id}">${escape(fieldLabel(value))} (off)</option>`}${list}</select><!--value:${id}--></label>`;
  let body;
  if (view === 'spots') {
    const picks = edit || [];
    body = `<p class="helper">Each Pokémon you add has an equal chance to visit, even with More Poké Spot Pokémon off. Bonsly and Munchlax keep their special visits. Changes apply to the next draw.</p>
      <ul class="se-shop">${picks.map((pick, i) => `<li class="se-shop-item">${sprite(pick.species)}
        <span class="se-shop-name">${escape(visitorName(pick))}${speciesAvailable(pick.species) ? '' : ' (off)'}</span>
        <button type="button" class="subtle se-small" data-field-action="remove" data-index="${i}">Remove</button></li>`).join('')}</ul>
      <div class="se-shop-add"><select aria-label="Visitor to add" data-visitor>${options.visitors}</select>
        <button type="button" data-field-action="add"${picks.length >= 32 ? ' disabled' : ''}>Add visitor</button></div>
      <p class="helper">${picks.length} of 32 visitors selected. Without an enabled visitor, this spot uses your usual settings.</p>`;
  } else if (view === 'chests') {
    const used = new Set(Object.entries(current()?.chests || {}).filter(([id, box]) => box.bonusKey && Number(id) !== entry.id).map(([, box]) => box.item));
    const keys = sortedItems(state.data.items.filter(item => item.kind === 5 && !used.has(item.id)));
    const choices = keys.map(item => `<option value="${item.id}"${value.bonusKey && value.item === item.id ? ' selected' : ''}>${escape(item.name)} · ${item.id}</option>`).join('');
    body = `<p class="helper">Only unopened chests change. Story keys stay in their original places.</p>
      ${value.bonusKey ? '' : `${control('item', 'Item', options.chestItems, value.item, lookup.items.has(value.item))}
        <label><span class="se-label">Quantity</span><input type="number" min="1" max="99" value="${value.count}" data-field-change="count"></label>`}
      ${isAvailable(lookup.items, value.item) ? '' : `<p class="helper">This chest keeps its original contents until you have ${escape(itemNeeds(lookup.items.get(value.item)))}.</p>`}
      ${keys.length ? `<details class="se-more se-wide"${value.bonusKey ? ' open' : ''}><summary>Extra key item${value.bonusKey ? ' · Edited' : ''}</summary>
        <p class="helper se-note">Replaces this chest’s contents with one copy. Getting a key early can skip events or block progress. Use a separate save.</p>
        <label><span class="se-label">Key item</span><select data-field-change="bonusKey"><option value="">Use ordinary items</option>${choices}</select></label></details>` : ''}`;
  } else {
    const enabled = lookup.moves.has(value) && isAvailable(lookup.moves, value);
    body = `<p class="helper">Changing TM01–50 affects every copy and keeps the same learners. TM51–184 have fixed moves. Add them under Shops or Chests.</p>
      ${control('move', 'Move taught', options.moves.replace('<option value="0">—</option>', ''), value, enabled)}
      ${enabled ? '' : '<p class="helper">Enable this move’s generation to replace the original move.</p>'}`;
  }
  return fillValues(`<article class="se-card${edit ? ' edited' : ''}">
    <header class="se-card-head"><div class="se-card-who"><h3>${escape(fieldTitle(entry))}</h3>
      <small>On the disc · ${escape(fieldLabel(original))}</small></div>
      ${edit ? '<button class="subtle se-small" type="button" data-field-action="reset">Reset</button>' : ''}</header>
    <div class="se-member se-field">${body}</div></article>`);
}

function changeField(target) {
  const id = fieldSelection[view], entry = state.data[view].find(each => each.id === id);
  const action = target.dataset.fieldAction, original = fieldOriginal(entry);
  let value = current()?.[view]?.[id];
  if (action === 'reset') value = null;
  else if (view === 'spots') {
    value = [...(value || [])];
    if (action === 'add') {
      const species = Number($('story-detail').querySelector('[data-visitor]').value), pack = lookup.species.get(species)?.pack;
      if (!species || value.length >= 32) return;
      if (value.some(pick => pick.species === species && (pick.pack || null) === (pack || null))) {
        setStatus('That Pokémon is already on the visitor list.', 'warn');
        return;
      }
      value.push(pack ? { species, pack } : { species });
    } else value.splice(Number(target.dataset.index), 1);
    if (!value.length) value = null;
  } else if (view === 'chests') {
    if (target.dataset.fieldChange === 'bonusKey') {
      value = target.value ? { item: Number(target.value), count: 1, bonusKey: true } : null;
    } else {
      value = { ...(value || original), [target.dataset.fieldChange]: Math.round(Number(target.value)) };
      value.count = Math.max(1, Math.min(99, value.count));
    }
  } else value = Number(target.value);
  const entries = editable()[view];
  if (!value || (view !== 'spots' && same(value, original))) delete entries[id];
  else entries[id] = value;
  renderDetail();
  changed();
}

let giftId = 0;
function giftList(q) {
  return state.data.gifts.map(gift => {
    const changed = current()?.gifts?.[gift.id], shown = changed || gift.member;
    const title = speciesName(shown.species);
    if (q && !`${gift.name} ${title} ${speciesName(gift.member.species)}`.toLowerCase().includes(q)) return '';
    return `<button class="pokedex-entry se-entry${giftId === gift.id ? ' selected' : ''}" type="button" data-gift="${gift.id}">
      ${sprite(shown.species)}<span class="pokedex-entry-label"><span>${escape(title)} · Lv ${shown.level}${changed ? '<i class="se-dot" title="Edited"></i>' : ''}</span>
      <small>${escape(gift.name)}</small></span></button>`;
  }).join('') || '<p class="helper pokedex-empty">No matches.</p>';
}

function giftHtml() {
  let trainer = lookup.trainers.get(`gift:${giftId}`);
  if (!trainer) { giftId = 0; trainer = lookup.trainers.get('gift:0'); }
  const member = memberOf(trainer, 0);
  return `<div class="se-room-head"><div><small class="se-crumb">Starters and gifts · ${escape(speciesName(trainer.team[0].species))}</small>
    <h2>${escape(trainer.name)}</h2></div></div>
    <p class="helper se-intro">${giftId < 2 ? 'Start a new game to receive this starter.' : 'Changes apply the next time you receive this Pokémon.'} An edit overrides randomization for this slot. Pokémon already in your save stay as they are.</p>
    <article class="se-card" data-key="${trainer.key}">
      ${fillValues(memberHtml(trainer, 0, { closable: false }))}
      ${member.evs.reduce((sum, n) => sum + n, 0) > 510 ? '<p class="helper se-note">Reduce the EV total to 510 or less for the game to use these EVs.</p>' : ''}
    </article>`;
}

function renderDetail() {
  if (!state) return;
  const detail = $('story-detail');
  npcs.dispose();
  if (view === 'npcs') npcs.detail(detail);
  else if (view === 'presets') detail.innerHTML = presetDetail();
  else if (balanceView()) detail.innerHTML = balance.detail();
  else if (view === 'gifts') detail.innerHTML = giftHtml();
  else if (view === 'dialogue') detail.innerHTML = dialogue.detail();
  else if (view === 'counts') detail.innerHTML = teamBrowser.detail(lookup);
  else if (view === 'rules') detail.innerHTML = policy.detail(state.rulesCatalog, query());
  else if (view === 'places') detail.innerHTML = roomHtml(lookup.rooms.get(room));
  else if (view === 'shadows') detail.innerHTML = (runOn() ? '' : scentHtml()) + (addedShadow && !runOn() ? addedShadowHtml(addedShadow) : shadowHtml(shadowId));
  else if (fieldView()) detail.innerHTML = fieldHtml();
  else detail.innerHTML = shopId === null ? `<div class="se-empty"><p>Choose a shop to change what it sells and what each item costs.</p><p class="helper">${escape(PRICE_NOTE)}</p></div>`
    : shopHtml(state.data.shops.find(shop => shop.id === shopId), true);
  protectOriginal(detail);
}

function protectOriginal(detail) {
  // With no free version the original still browses normally. A first
  // edit would otherwise start a version the store has no room to keep.
  if (full() && !current()) for (const field of detail.querySelectorAll('input, select, textarea, button')) {
    if (!field.matches('[data-stage], [data-after], .se-tile[data-k]:not([data-action]), [data-goto], [data-motion], [data-snag-stage]')) field.disabled = true;
  }
}

// ---- a room ----
function roomHtml(entry) {
  if (!entry) return '<div class="se-empty"><p>Choose a place on the left.</p></div>';
  const { area, room: place } = entry;
  if (place.shops) {
    return `<div class="se-room-head"><div><small class="se-crumb">${escape(area.name)}</small><h2>${escape(place.name === 'Shops' ? `Shops in ${area.name}` : `${area.name} ${place.name}`)}</h2></div></div>
      <p class="helper se-intro">${escape(PRICE_NOTE)}</p>
      <div class="se-cards">${place.shops.map(shop => shopHtml(shop)).join('')}</div>`;
  }
  const shadows = new Set(place.cards.flatMap(card => cardTrainers(card).flatMap(trainer => trainer.team.map((_, k) => runOn() ? shownMember(trainer, k) : trainer.team[k])
    .filter(member => member?.shadow).map(member => member.shadow))));
  const edited = runOn() ? 0 : place.cards.filter(cardEdited).length;
  // XD's places are a town's trainers, named for the town
  const title = place.name === 'Trainers' ? `${area.name} trainers` : place.name;
  return `<div class="se-room-head"><div><small class="se-crumb">${area.number ? `${area.number} · ` : ''}${escape(area.name)}</small><h2>${escape(title)}</h2></div>
    <div class="se-badges">${runOn() ? '' : '<button type="button" class="subtle se-small" data-randomize>Randomize trainers…</button>'}<span class="badge">${plural(place.cards.length, 'trainer')}</span>${shadows.size ? `<span class="badge se-shadow-badge">${shadows.size} Shadow Pokémon</span>` : ''}${edited ? `<span class="badge se-edited-badge">${edited} edited</span>` : ''}</div></div>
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
  const list = trainer.team.map((_, k) => shownMember(trainer, k)).filter(Boolean).map(member => member.level);
  if (!list.length) return '';
  const low = Math.min(...list), high = Math.max(...list);
  return low === high ? `Lv ${low}` : `Lv ${low}–${high}`;
}

function cardHtml(card) {
  const s = cardState(card), stage = card.stages[s.stage], key = shownKey(card), trainer = lookup.trainers.get(key);
  const run = runOn(), edited = !run && cardEdited(card);
  const before = lookup.trainers.get(stage.keys[0]), shadowMember = before.team.find(member => member?.shadow);
  const pairName = shadowMember ? speciesName(shownShadow(shadowMember.shadow)?.species) : '';
  const others = (lookup.people.get(card.name) || []).filter(other => other !== card.key).map(other => lookup.cards.get(other));
  const shadowIds = run ? cardTrainers(card).flatMap(each => each.team.map((_, k) => shownMember(each, k)).filter(member => member?.shadow).map(member => member.shadow))
    : cardTrainers(card).flatMap(each => each.team.filter(member => member?.shadow).map(member => member.shadow));
  const shadowTags = [...new Set(shadowIds)].map(id => `<span class="badge se-shadow-badge">Shadow ${escape(speciesName(shownShadow(id)?.species))}</span>`).join('');
  let linked = '';
  if (stage.keys[1] && !run) {
    const pair = lookup.pairs.get(stage.keys[0]), together = !unlinked.has(pair.id) && teamsMatch(before, lookup.trainers.get(stage.keys[1]));
    const differ = !teamsMatch(before, lookup.trainers.get(stage.keys[1]), null);
    linked = together ? `<span class="se-linked">A change goes to both teams. <button class="se-link" type="button" data-action="unlink">Edit them separately</button></span>`
      : `<span class="se-linked">${differ ? 'The disc gives these two teams different Pokémon, so each is changed on its own.' : 'Each team is changed on its own.'}</span>`;
  }
  const tiles = trainer.team.map((_, k) => run ? runTileHtml(trainer, k) : tileHtml(trainer, k, card)).join('');
  const firstEmpty = run ? -1 : trainer.team.findIndex((_, k) => !memberOf(trainer, k));
  const editor = !run && open && open.card === card.key && open.key === key ? `<div class="se-editor" data-key="${escape(key)}">${fillValues(memberHtml(trainer, open.k))}</div>` : '';
  return `<article class="se-card${edited ? ' edited' : ''}" data-card="${escape(card.key)}" data-key="${escape(key)}">
    <header class="se-card-head"><div class="se-card-ident">${trainerPortrait(trainer)}<div class="se-card-who"><h3>${escape(displayName(trainer))}</h3><small>${escape(card.className)}${stage.with?.length ? ` · with ${escape(stage.with.join(' and '))}` : ''}</small></div></div>
      <div class="se-card-tags">${shadowTags}${edited ? '<span class="badge se-edited-badge">Edited</span>' : ''}
      ${!run && trainerEdited(trainer) ? '<button class="subtle se-small" type="button" data-action="reset-trainer" title="Put back the disc\'s team for this battle">Reset</button>' : ''}</div></header>
    ${card.stages.length > 1 ? `<div class="se-switch"><span class="se-switch-label">Battle</span><div class="se-seg" role="tablist">${card.stages.map((each, i) =>
      `<button type="button" role="tab" data-stage="${i}" aria-selected="${i === s.stage}"${i === s.stage ? ' class="on"' : ''}>${ordinal(i + 1)} <small>${escape(levels(lookup.trainers.get(each.keys[0])))}</small></button>`).join('')}</div></div>` : ''}
    ${stage.keys[1] ? `<div class="se-switch"><span class="se-switch-label">Shadow ${escape(pairName)}</span><div class="se-seg" role="tablist">
      <button type="button" role="tab" data-after="0" aria-selected="${!s.after}"${!s.after ? ' class="on"' : ''}>Not snagged yet</button>
      <button type="button" role="tab" data-after="1" aria-selected="${s.after}"${s.after ? ' class="on"' : ''}>Already snagged</button></div>${linked}</div>` : ''}
    ${!run && trainer.sharedWith?.length ? `<p class="se-shared">${escape(sharedText(trainer.sharedWith))} ${new Set(trainer.sharedWith).size === 1 ? 'has' : 'have'} the same team on the disc. Only this trainer’s battle changes here.</p>` : ''}
    ${others.length ? `<p class="se-also">${escape(card.name)} is also battled in ${others.map(other => `<button class="se-link" type="button" data-goto="${escape(other.room.key)}" data-goto-card="${escape(other.card.key)}">${escape(other.area.name === other.room.name ? other.room.name : `${other.area.name} › ${other.room.name}`)}</button>`).join(', ')}.</p>` : ''}
    <div class="se-tiles">${tiles}${firstEmpty >= 0 ? `<button class="se-tile se-tile-add" type="button" data-action="add" data-k="${firstEmpty}">+ Add a Pokémon</button>` : ''}</div>
    ${editor}
    ${run ? '' : `<div class="se-tool-row se-team-actions">
      <button type="button" class="se-link" data-action="practice">Test battle…</button>
      <button type="button" class="se-link" data-action="copy-team">Copy team</button>
      ${copiedTeam ? '<button type="button" class="se-link" data-action="paste-team">Paste team</button>' : ''}
      ${copiedMember && firstEmpty >= 0 ? `<button type="button" class="se-link" data-action="paste-member" data-k="${firstEmpty}">Add ${escape(speciesName(copiedMember.species))}</button>` : ''}
      ${card.stages.length > 1 || stage.keys.length > 1 || others.length ? '<button type="button" class="se-link" data-action="apply-team">Apply to all battles…</button>' : ''}
    </div>`}
    ${run ? '' : castHtml(trainer) + quotesHtml(trainer)}
  </article>`;
}


const displayName = trainer => (!runOn() && current()?.names?.[trainer.nameId]) || trainer.name;
const displayModel = trainer => (!runOn() && current()?.models?.[trainer.key]) || trainer.model;
function localActor(id) {
  const local = !runOn() && current()?.localModels?.['battle:' + id];
  return local && state.data.imports?.find(actor => actor.id === local);
}
function trainerPortrait(trainer, extra) {
  const id = displayModel(trainer);
  return portraitHtml(state.game, id, extra, !runOn() && current()?.palettes?.[id], localActor(id)?.id);
}
function paintTrainer(id, label) {
  editTrainerColors($('page-story'), id, label, current()?.palettes?.[id], hues => {
    const palettes = editable().palettes ||= {};
    if (Object.keys(hues).length) palettes[id] = hues;
    else delete palettes[id];
    renderDetail();
    changed();
  }).catch(error => setStatus(message(error), 'error'));
}

function castHtml(trainer) {
  if (!trainer.model && !trainer.nameId) return '';
  const name = current()?.names?.[trainer.nameId], model = current()?.models?.[trainer.key];
  const actor = localActor(displayModel(trainer));
  return `<details class="se-more se-quotes se-cast"><summary>Trainer name and appearance${name || model ? ' · Edited' : ''}</summary>
    ${trainer.nameId ? `<label><span>Trainer name</span><input type="text" class="pokedex-search" data-cast="name" maxlength="12" value="${escape(name)}" placeholder="${escape(trainer.name)}"></label>
      <p class="helper">Every battle using this name on the disc shares the change. Clear it to restore ${escape(trainer.name)}.</p>` : ''}
    ${trainer.model ? `<label><span>Battle model</span><select data-search data-cast="model"><option value="">Original · ${escape(trainer.name)}</option>${lookup.cast.map(([id, label]) =>
      `<option value="${id}"${id === model ? ' selected' : ''}>${escape(label)} · ${id}</option>`).join('')}</select></label>
      ${actor ? `<p class="helper">This model uses ${escape(actor.label)} from NPCs → Battle trainers.</p>` :
        `<button type="button" class="subtle se-small" data-action="paint">Edit battle colors${current()?.palettes?.[displayModel(trainer)] ? ' · Edited' : ''}</button>`}
      <p class="helper">The model changes in this battle only. The character in the field keeps their usual appearance.</p>` : ''}
  </details>`;
}

function changeCast(target) {
  const holder = target.closest('[data-key]'), trainer = lookup.trainers.get(holder.dataset.key), version = editable();
  const name = target.dataset.cast === 'name', key = name ? trainer.nameId : trainer.key;
  const edits = name ? version.names ||= {} : version.models ||= {};
  const value = name ? target.value.replace(/[^ -~À-ÿ’“”…]|[{}\\]/g, '').trim() : Number(target.value);
  if (value && value !== (name ? trainer.name : trainer.model)) edits[key] = value;
  else delete edits[key];
  const opened = holder.dataset.card;
  if (name) renderDetail();
  else refresh(holder);
  const details = [...$('story-detail').querySelectorAll('.se-card')].find(row => row.dataset.card === opened)?.querySelector('.se-cast');
  if (details) details.open = true;
  changed();
}

function quotesHtml(trainer) {
  const lines = current()?.quotes?.[trainer.key];
  return `<details class="se-more se-quotes"><summary>Battle quotes${lines ? ' · Edited' : ''}</summary>
    <p class="helper">Use up to 28 characters per line. Leave a line blank for the original dialogue. Some battles skip these scenes.</p>
    ${['Before battle', 'Trainer wins', 'Trainer loses'].map((label, slot) =>
      `<label><span>${label}</span><input class="pokedex-search" type="text" data-quote="${slot}" maxlength="28" value="${escape(lines?.[slot] || '')}" placeholder="Original dialogue"></label>`).join('')}
    </details>`;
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
    ${memberSprite(member)}<span class="se-tile-text"><span class="se-tile-name"><b>${escape(memberName(member))}</b> <small>Lv ${member.level}</small></span>
    ${shadow ? '<span class="badge se-shadow-badge">Shadow</span>' : member.shiny ? '<span class="badge">★ Shiny</span>' : ''}<span class="se-tile-moves">${escape(moves || 'No moves')}</span>
    ${item ? `<span class="se-tile-item">${escape(item)}</span>` : ''}${edited ? `<span class="se-tile-was">${member.addShadow && same(matchFields(original), matchFields(member)) ? 'made a Shadow Pokémon' : `was ${escape(speciesName(original?.species))} Lv ${original?.level ?? '?'}`}</span>` : ''}</span></button>`;
}

// A run's member (Your run): what it is now, and what the disc had there; never opened to change
function runTileHtml(trainer, k) {
  const member = shownMember(trainer, k);
  if (!member) return '';
  const change = runChange(originalOf(trainer, k), member);
  const moves = member.moves.filter(Boolean).map(move => lookup.moves.get(move)?.name || '?').join(' · ');
  const item = member.item ? lookup.items.get(member.item)?.name : '';
  return `<div class="se-tile run${member.shadow ? ' shadow' : ''}${change ? ' changed' : ''}">
    ${memberSprite(member)}<span class="se-tile-text"><span class="se-tile-name"><b>${escape(memberName(member))}</b> <small>Lv ${member.level}</small></span>
    ${member.shadow ? '<span class="badge se-shadow-badge">Shadow</span>' : ''}<span class="se-tile-moves">${escape(moves || 'No moves')}</span>
    ${item ? `<span class="se-tile-item">${escape(item)}</span>` : ''}${change ? `<span class="se-tile-was">${change === 'added' ? 'added to the team' : escape(change)}</span>` : ''}</span></div>`;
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
  const missing = missingPack(member);
  const species = missing ? null : lookup.species.get(member.species), xd = state.data.game === 'xd', added = Boolean(member.addShadow);
  const abilityChoices = missing ? [] : abilitiesOf(member.species), hiddenAbility = abilityChoices.find(each => each.slot === 2);
  const abilities = abilityChoices.map(each => `<option value="${each.slot}">${escape(each.name)}${each.slot === 2 ? ` (Hidden${hiddenOff(each) ? ', off' : ''})` : ''}</option>`).join('')
    // (a slot the list leaves out, kept as the row has it)
    + (member.ability !== null && !abilityChoices.some(each => each.slot === member.ability) ? `<option value="${member.ability}">${member.ability === 2 ? 'Hidden ability' : `Ability ${member.ability + 1}`}</option>` : '');
  const gift = trainer.gift !== undefined;
  const abilityList = (gift || state.data.abilityRandom ? '<option value="">Random</option>' : '') + (abilities || '<option value="0">—</option>');
  const hiddenNote = member.ability !== 2 ? '' : hiddenOff(hiddenAbility) === 'game'
    ? 'This version of the game can\'t give trainers\' Pokémon their hidden ability yet. Update the game (Play page) to play with it; until then it has its first ability.'
    : hiddenOff(hiddenAbility) || !hiddenAbility
      ? `${hiddenAbility ? `${hiddenAbility.name} is ${memberName(member)}'s hidden ability: it has it` : 'It has its hidden ability'} with Hidden abilities on (Settings → Later generations → Customize rules). Until then it has its first ability; the version keeps it.`
      : '';
  const random = !gift && member.nature === null;
  const statInputs = (field, values, max, disabled) => values === null && field === 'ivs'
    ? '' : STAT_SHORT.map((stat, i) => `<label><span>${stat}</span><input type="number" min="0" max="${max}" data-field="${field}" data-k="${k}" data-i="${i}" value="${values ? values[i] : 0}"${disabled ? ' disabled' : ''}></label>`).join('');
  // (a value the lists leave out now, of a generation or pack the settings turn off, stays chosen, marked)
  const kept = (list, map, id, what) => isAvailable(map, id) ? list
    : `<option value="${id}" disabled>${escape(map.get(id)?.name || `#${id}`)} (${what} off)</option>${list}`;
  const moveList = member.moves.some(move => lookup.moves.get(move)?.shadow) ? options.allMoves : options.moves;
  const offMoves = member.moves.filter(move => !isAvailable(lookup.moves, move));
  const movesFor = move => current()?.packMoves?.[move] && !lookup.moves.has(move)
    ? `<option value="${move}" disabled>Missing pack · ${escape(current().packMoves[move])}</option>${moveList}`
    : isAvailable(lookup.moves, move) ? moveList : kept(moveList, lookup.moves, move, 'its generation');
  const speciesOff = !speciesAvailable(member.species), itemNeed = member.item ? itemNeeds(lookup.items.get(member.item)) : '';
  const canShadow = !trainer.after && !gift && !shadow && takesAddedShadow(trainer), used = addedShadows().length, full = !added && used >= addedShadowLimit();
  const shadowNote = !canShadow ? '' : !shadowsTaken() ? 'This version of the game can\'t play Shadow Pokémon you add yet. Update the game (Play page) to play with them.'
    : used >= 48 && state.data.game === 'colosseum'
      ? 'Colosseum lists the first 48 additions on the P★DA. Track the rest here. Keep this save on a game version that supports the extra slots.'
      : added ? 'After a snag, this trainer uses the same Pokémon without its Shadow status unless you choose a replacement.'
      : full ? `All ${addedShadowLimit()} Shadow Pokémon the game has room for are in this version.` : '';
  const battles = shadow ? (lookup.met.get(original.shadow) || []).length : 0;
  return `<section class="se-member${shadow || added ? ' shadow' : ''}${edited ? ' edited' : ''}" data-k="${k}">
    <header>${memberSprite(member, ' big')}<div class="se-member-title"><b>${escape(memberName(member))}</b>
      <small>${shadow ? `Shadow Pokémon #${original.shadow}${battles > 1 ? ` · the same in all ${battles} of its battles and the Snag List` : ' · the same wherever it\'s met, and in the Snag List'}` : added ? `Slot ${k + 1} · a Shadow Pokémon you added` : gift ? escape(trainer.name) : `Slot ${k + 1}`}</small></div>
      <span class="se-member-actions">
        <button class="subtle se-small" type="button" data-action="copy-member" data-k="${k}">Copy</button>
        ${copiedMember ? `<button class="subtle se-small" type="button" data-action="paste-member" data-k="${k}">Paste</button>` : ''}
        ${edited ? `<button class="subtle se-small" type="button" data-action="reset-member" data-k="${k}" title="Put back the disc's Pokémon">Undo</button>` : ''}
        ${shadow || gift || trainer.after ? '' : `<button class="subtle se-small" type="button" data-action="remove" data-k="${k}" title="Take this Pokémon out of the team">Remove</button>`}
        ${closable ? '<button class="subtle se-small" type="button" data-action="close" title="Hide these fields">Done</button>' : ''}
      </span></header>
    <div class="se-grid">
      <label class="se-wide"><span>Pokémon</span>${selectHtml('species', missing ? `<option value="${member.species}" disabled>Missing pack · ${escape(member.pack)}</option>${options.species}` : speciesOff ? kept(options.species, lookup.species, member.species, species?.pack ? 'its pack' : 'its generation') : options.species, member.species, { label: 'Pokémon', k, disabled: Boolean(shadow?.fixed) })}</label>
      <label><span>Level</span><input type="number" min="1" max="100" data-field="level" data-k="${k}" value="${member.level}"></label>
      <label class="se-wide"><span>Held item</span>${selectHtml('item', current()?.packItems?.[member.item] && !lookup.items.has(member.item)
        ? `<option value="${member.item}" disabled>Missing pack · ${escape(current().packItems[member.item])}</option>${options.items}`
        : options.items, member.item, { label: 'Held item', k })}</label>
    </div>
    ${showHeldChoices(member, k, !shadow && !added && !gift && !trainer.after)}
    ${!shadow && !added ? `<label class="se-check se-shadow-toggle"><input type="checkbox" data-field="shiny" data-k="${k}"${member.shiny ? ' checked' : ''}> <b>Shiny</b></label>` : ''}
    ${canShadow ? `<label class="se-check se-shadow-toggle"><input type="checkbox" data-field="addShadow" data-k="${k}"${added ? ' checked' : ''}${(full || !shadowsTaken()) && !added ? ' disabled' : ''}> <span><b>Shadow Pokémon</b> <small>${used} of ${addedShadowLimit()} added in this version</small></span></label>` : ''}
    ${shadow || added ? shadowOptions(member, shadow, k) : ''}
    ${shadowNote ? `<p class="helper se-note">${escape(shadowNote)}</p>` : ''}
    ${missing ? '<p class="helper se-note">Enable this pack to use this Pokémon. The original team slot stays in play until then.</p>' : speciesOff ? `<p class="helper se-note">${escape(memberName(member))}'s ${species?.pack ? 'pack' : 'generation'} is off under Settings → Later generations, so the disc's Pokémon battles in its place until you turn it on.</p>` : ''}
    ${offMoves.length ? '<p class="helper se-note">Moves marked "off" belong to battle rules turned off under Settings → Later generations: the game leaves them out until they\'re on.</p>' : ''}
    ${itemNeed ? `<p class="helper se-note">${escape(lookup.items.get(member.item).name)} is held in battle with ${escape(itemNeed)}${shadowsTaken() ? ' (Settings → Later generations)' : ''}. Until then this Pokémon holds no item; the version keeps it.</p>` : ''}
    ${shadow?.fixed ? `<p class="helper se-note">${escape(shadow.fixed)}</p>` : ''}
    ${state.game === 'xd' && shadow?.id === 81 ? '<p class="helper se-note">Hordel gives you this Shadow Pokémon. If you change its species, his trade accepts this same Pokémon after purification, even if it evolves.</p>' : ''}
    <div class="se-moves"><span class="se-label">Moves <button class="se-link" type="button" data-action="learnset" data-k="${k}" title="The moves it knows at this level from leveling up">Use level-up moves</button>${state.data.later?.sets?.species[member.species] ? ` <button class="se-link" type="button" data-action="competitive" data-k="${k}" title="The moves Pokémon Showdown's players use most on it, of those it can know at this level, as Difficulty's Competitive movesets give trainers">Use competitive moves</button>` : ''}</span>
      ${member.moves.map((move, i) => selectHtml('moves', movesFor(move), move, { label: `Move ${i + 1}`, k, i })).join('')}</div>
    ${xd && (shadow || added) ? `<div class="se-moves"><span class="se-label">Shadow moves</span>${member.shadowMoves.map((move, i) => selectHtml('shadowMoves', options.shadowMoves, move, { label: `Shadow move ${i + 1}`, k, i })).join('')}</div>` : ''}
    <details class="se-more"><summary>Ability, nature and stats</summary>
      <div class="se-grid">
        <label><span>Ability</span>${selectHtml('ability', abilityList, member.ability, { label: 'Ability', k })}</label>
        <label><span>Nature</span>${selectHtml('nature', options.natures, member.nature, { label: 'Nature', k })}</label>
        <label><span>Gender</span>${selectHtml('gender', options.genders, member.gender, { label: 'Gender', k, disabled: xd && random })}</label>
      </div>
      ${hiddenNote ? `<p class="helper se-note">${escape(hiddenNote)}</p>` : ''}
      ${xd && random ? '<p class="helper se-note">With a random nature, XD rolls its gender, IVs and EVs too.</p>' : ''}
      ${ivShortcuts(member, k, gift)}
      <div class="se-stats"><span class="se-label">IVs ${gift || state.data.ivRandom ? `<label class="se-check"><input type="checkbox" data-field="ivRandom" data-k="${k}"${member.ivs === null ? ' checked' : ''}> Random</label>` : ''}</span>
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

// ---- a move slot's list ----
// The page's own list with a search, in place of the <select>'s: that one takes every key while it's open, so
// Backspace never reached the page. Backspace on an empty search empties the slot (its "—"). The <select> keeps the value.
const MOVE_SLOT = 'select[data-field="moves"], select[data-field="shadowMoves"]';
const PICKER = MOVE_SLOT + ', select[data-field="species"], select[data-field="item"], select[data-visitor], select[data-field-change], select.se-add-item, select[data-search]';
let movePicker = null;   // { select, box }
function closeMovePicker(refocus = true) {
  if (!movePicker) return;
  const { select, box } = movePicker;
  movePicker = null;
  box.remove();
  if (refocus) select.focus();
}
function setMoveSlot(select, value) {
  closeMovePicker();
  if (select.value === value) return;
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}
function openMovePicker(select) {
  closeMovePicker(false);
  const box = document.createElement('div');
  box.className = 'se-move-list';
  const category = select.matches(MOVE_SLOT) || select.dataset.fieldChange === 'move' ? 'moves'
    : select.matches('[data-visitor], [data-field="species"]') ? 'Pokémon' : select.dataset.search || 'items';
  box.innerHTML = `<input class="pokedex-search" type="text" role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="se-move-rows" placeholder="Search ${escape(category)}" spellcheck="false" autocomplete="off" aria-label="Search ${escape(select.getAttribute('aria-label') || category)}"><div id="se-move-rows" role="listbox"></div>`;
  const search = box.firstElementChild, rows = box.lastElementChild;
  const choices = [...select.options].filter(option => !option.disabled).map(option => ({ option, name: option.text.toLowerCase() }));
  let shown = [], active = 0;
  const highlight = i => {
    rows.children[active]?.classList.remove('active');
    active = i;
    const row = rows.children[i];
    row?.classList.add('active');
    row?.scrollIntoView({ block: 'nearest' });
    if (row?.id) search.setAttribute('aria-activedescendant', row.id); else search.removeAttribute('aria-activedescendant');
  };
  // (the moves starting with the search first, then those with it further in)
  const render = () => {
    const q = search.value.trim().toLowerCase(), matches = choices.filter(choice => choice.name.includes(q));
    shown = [...matches.filter(choice => choice.name.startsWith(q)), ...matches.filter(choice => !choice.name.startsWith(q))].map(choice => choice.option);
    rows.innerHTML = shown.length ? shown.map((option, i) => `<div class="tb-list-row" id="se-move-${i}" role="option" data-i="${i}">${escape(option.text)}</div>`).join('')
      : '<p class="helper tb-empty">Nothing matches that.</p>';
    active = 0;
    highlight(q ? 0 : Math.max(0, shown.indexOf(select.selectedOptions[0])));
  };
  const rowAt = event => event.target.closest('.tb-list-row')?.dataset.i;
  search.addEventListener('input', render);
  search.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const step = event.key === 'ArrowDown' ? 1 : -1;
      highlight(Math.max(0, Math.min(shown.length - 1, active + step)));
    } else if (event.key === 'Enter' && shown[active]) setMoveSlot(select, shown[active].value);
    // (a fresh press: one held to wipe the search repeats into the empty search)
    else if (event.key === 'Backspace' && !event.repeat && !search.value && select.matches(MOVE_SLOT)) setMoveSlot(select, '0');
    else if (event.key === 'Escape') closeMovePicker();
    else return;
    event.preventDefault();
  });
  // (a press on the list keeps the focus here, so a blur is a click or Tab elsewhere)
  search.addEventListener('blur', () => { if (movePicker?.box === box) closeMovePicker(false); });
  box.addEventListener('mousedown', event => {
    if (event.target === search) return;
    event.preventDefault();
    const i = rowAt(event);
    if (event.button === 0 && i !== undefined) setMoveSlot(select, shown[i].value);
  });
  rows.addEventListener('mousemove', event => {
    const i = rowAt(event);
    if (i !== undefined && Number(i) !== active) highlight(Number(i));
  });
  // Under the slot, or over it where there's more room above
  const slot = select.getBoundingClientRect(), below = innerHeight - slot.bottom - 12, above = slot.top - 12, under = below >= 240 || below >= above;
  box.style.left = `${Math.max(4, Math.min(slot.left, innerWidth - Math.max(slot.width, 240) - 8))}px`;
  box.style.width = `${Math.max(slot.width, 240)}px`;
  box.style.maxHeight = `${Math.min(340, under ? below : above)}px`;
  if (under) box.style.top = `${slot.bottom + 4}px`;
  else box.style.bottom = `${innerHeight - slot.top + 4}px`;
  $('story-detail').append(box);
  movePicker = { select, box };
  render();
  search.focus();
}

// ---- a Shadow Pokémon ----
function scentHtml() {
  const remaining = addedShadowLimit() - addedShadows().length;
  const allowSwap = !addedShadow && shadowId && !state.data.shadows[shadowId]?.fixed;
  return `<div class="se-tool-row se-shadow-actions">
    <button type="button" class="subtle se-small" data-plan-shadows ${remaining > 0 ? '' : 'disabled'}>Place extra Shadows…</button>
    ${allowSwap ? '<button type="button" class="subtle se-small" data-swap-shadows>Swap Pokémon…</button>' : ''}
    <small>${remaining} extra slots free</small></div><details class="se-more se-scents"><summary>Purification scents${current()?.scents ? ' · Edited' : ''}</summary>
    <p class="helper">Set how many heart points each scent removes before Fast Purification. Clear a field for the usual effect based on nature.</p>
    <div class="se-grid">${state.data.scents.map(row => `<label><span>${escape(row.name)}</span>
      <input type="number" min="1" max="65535" data-scent="${row.id}" value="${current()?.scents?.[row.id] || ''}" placeholder="By nature"></label>`).join('')}</div></details>`;
}

function shadowOptions(member, shadow, k) {
  const step = state.game === 'xd' ? 1 : 100;
  return `<div class="se-grid se-gauge">
    <label><span>Catch rate</span><input type="number" min="1" max="255" data-k="${k}" data-field="catchRate" value="${member.catchRate || ''}" placeholder="${shadow?.catchRate || 'By level'}"></label>
    <label><span>Heart gauge</span><input type="number" min="${step}" max="${step === 1 ? 65535 : 65500}" step="${step}" data-k="${k}" data-field="heart" value="${member.heart || ''}" placeholder="${shadow?.heart || 'By level'}"></label>
    ${member.addShadow ? `<button type="button" class="subtle se-small" data-action="after" data-k="${k}">After snag · ${escape(speciesName(member.replacement?.species || member.species))} →</button>` : ''}
    </div><p class="helper">Higher catch rates make snagging easier. A larger gauge takes longer to open.${step === 100 ? ' The gauge changes in hundreds.' : ''} Snagged Pokémon keep their progress.</p>`;
}

function shadowHtml(id) {
  const shadow = state.data.shadows[id];
  if (!shadow && runOn()) return '<div class="se-empty"><p>Choose a Shadow Pokémon to see it as your run has it.</p><p class="helper">The ones More Shadow Pokémon adds to your run are listed after the story\'s: each opens its trainer\'s battle.</p></div>';
  if (!shadow) return '<div class="se-empty"><p>Choose a Shadow Pokémon to change it.</p><p class="helper">A Shadow Pokémon is one Pokémon wherever it\'s met: a change to it shows in every battle it\'s in, and in the Snag List.</p></div>';
  const met = lookup.met.get(id) || [];
  const holder = met.length ? lookup.trainers.get(met[0].key) : state.data.trainers.find(trainer => trainer.team.some(member => member?.shadow === id));
  const k = holder ? holder.team.findIndex(member => member?.shadow === id) : -1;
  const run = runOn(), member = shownShadow(id), change = run ? runChange(shadow.member, member) : '';
  return `<div class="se-room-head"><div><small class="se-crumb">Shadow Pokémon #${id}${state.caught.includes(id) ? ' · Snagged' : ''}${change ? ` · ${escape(change)}` : ''}</small><h2>${escape(memberName(member))} <small class="se-level">Lv ${member?.level ?? '?'}</small></h2></div></div>
    ${met.length ? `<div class="se-met"><span class="se-label">Battled by</span>${met.map(each => {
      const where = lookup.cards.get(each.card);
      return `<button class="se-met-card" type="button" data-goto="${escape(where.room.key)}" data-goto-card="${escape(where.card.key)}"><b>${escape(where.card.name)}</b><small>${escape(where.area.name === where.room.name ? where.room.name : `${where.area.name} › ${where.room.name}`)}</small></button>`;
    }).join('')}</div>` : ''}
    ${run ? `<p class="helper se-intro">${escape(member?.moves.filter(Boolean).map(move => lookup.moves.get(move)?.name || '?').join(' · ') || 'No moves')}</p>` : holder && k >= 0 ? `<article class="se-card se-card-solo" data-key="${escape(holder.key)}"><div class="se-editor" data-key="${escape(holder.key)}">${fillValues(memberHtml(holder, k, { closable: false }))}</div></article>` : ''}`;
}

function addedShadowHtml(sel) {
  const trainer = sel && lookup.trainers.get(sel.key), member = trainer && memberOf(trainer, sel.k);
  if (!trainer || !member?.addShadow) {
    addedShadow = null;
    return shadowHtml(shadowId);
  }
  const where = [...lookup.cards.values()].find(each => each.card.stages.some(stage => stage.keys.includes(trainer.key)));
  const after = { key: `after:${trainer.key}:${sel.k}`, name: trainer.name, after: trainer, slot: sel.k, team: [ordinary(member)] };
  lookup.trainers.set(after.key, after);
  const shown = sel.after ? after : trainer;
  const caught = state.caught.includes(savedAdditions().find(entry => entry.trainer === trainer && entry.k === sel.k)?.id);
  return `<div class="se-room-head"><div><small class="se-crumb">Added Shadow Pokémon · Slot ${sel.k + 1}${caught ? ' · Snagged' : ''}</small><h2>${escape(memberName(member))} <small class="se-level">Lv ${member.level}</small></h2></div></div>
    ${where ? `<div class="se-met"><span class="se-label">Battled by</span><button class="se-met-card" type="button" data-goto="${escape(where.room.key)}" data-goto-card="${escape(where.card.key)}"><b>${escape(where.card.name)}</b><small>${escape(where.area.name === where.room.name ? where.room.name : `${where.area.name} › ${where.room.name}`)}</small></button></div>` : ''}
    <div class="se-switch"><span class="se-switch-label">Battle</span><div class="se-seg" role="tablist">
      <button type="button" data-snag-stage="0" role="tab" aria-selected="${!sel.after}" class="${sel.after ? '' : 'on'}">Not snagged yet</button>
      <button type="button" data-snag-stage="1" role="tab" aria-selected="${!!sel.after}" class="${sel.after ? 'on' : ''}">Already snagged</button></div>
      ${sel.after ? `<span class="helper">${member.replacement ? 'Uses this replacement.' : 'Follows the original until you make a change.'}</span>` : ''}</div>
    <article class="se-card se-card-solo" data-key="${escape(shown.key)}"><div class="se-editor" data-key="${escape(shown.key)}">${fillValues(memberHtml(shown, sel.after ? 0 : sel.k, { closable: false }))}</div></article>`;
}

// ---- a shop ----
const PRICE_NOTE = 'A price is the item\'s own: change it here and it costs that in every shop that sells it, and selling it pays half. An item at 0 is free.';
// A shop item's price field, in the shop's money: Poké Dollars, or Poké Coupons at a Poké Coupon exchange
function priceState(id, field) {
  const value = itemPrice(id)[field], item = lookup.items.get(id), own = item?.[field] || 0, edited = value !== own;
  const title = edited ? `${field === 'coupons' ? `${own} coupons` : `₽${own}`} on the disc` : value ? '' : 'This item has no price on the disc, so it\'s free. Give it one here.';
  return { value, edited, title, free: !value };
}
function priceHtml(id, coupons) {
  const field = coupons ? 'coupons' : 'price', { value, edited, title, free } = priceState(id, field), item = lookup.items.get(id);
  return `<label class="se-price${free ? ' free' : ''}${edited ? ' edited' : ''}" title="${escape(title)}">${coupons ? '' : '<span>₽</span>'}<input class="se-price-input" type="number" min="0" max="65535" step="1" inputmode="numeric" value="${value}" data-price-item="${id}" data-price-field="${field}" aria-label="${escape(`${item?.name || `Item ${id}`} price${coupons ? ' in Poké Coupons' : ''}`)}"${pricesTaken() ? '' : ' disabled'}>${coupons ? '<span>coupons</span>' : ''}<b class="se-free">free</b></label>`;
}
const shopTagsHtml = shop => shopEdited(shop) ? '<span class="badge se-edited-badge">Edited</span><button class="subtle se-small" type="button" data-action="reset-shop">Reset</button>' : '';
const BULK_EVO_RE = /(?:Stone|Shard|Metal Coat|King's Rock|Dragon Scale|Up-Grade|Dubious Disc|Protector|Electirizer|Magmarizer|Reaper Cloth|Razor Claw|Razor Fang|Prism Scale|Deep Sea|Sachet|Whipped Dream)$/i;
function shopBulkCategory(item) {
  const name = item?.name || '';
  if (item?.group === 'machines' || /^TM\d+/i.test(name)) return 'tms';
  if (item?.group === 'z') return 'zmoves';
  if (item?.group === 'mega') return 'megas';
  if (/Ball$/i.test(name)) return 'balls';
  if (BULK_EVO_RE.test(name)) return 'evo';
  return 'other';
}

function shopBulkHtml(shop, existing) {
  const have = new Set(existing);
  const all = sortedItems([...state.data.items, ...(state.data.later?.items || [])]).filter(item => !have.has(item.id));
  const checks = all.map(item => {
    const cat = shopBulkCategory(item), need = itemNeeds(item);
    return `<label class="se-bulk-row" data-cat="${cat}" data-name="${escape(item.name.toLowerCase())}">
      <input type="checkbox" data-bulk-item="${item.id}">
      <span>${escape(item.name)}${need ? ` <small>(${escape(need)})</small>` : ''}</span>
      <small>₽${item.price || 0}</small></label>`;
  }).join('');
  return `<details class="se-shop-bulk"><summary>Add multiple items…</summary>
    <div class="se-bulk-tools">
      <input class="pokedex-search se-bulk-search" type="search" placeholder="Filter items…" aria-label="Filter items to add">
      <div class="se-bulk-cats">
        <button class="subtle se-small" type="button" data-bulk-select="visible">All shown</button>
        <button class="subtle se-small" type="button" data-bulk-select="megas">Mega Stones</button>
        <button class="subtle se-small" type="button" data-bulk-select="zmoves">Z-Crystals</button>
        <button class="subtle se-small" type="button" data-bulk-select="tms">TMs</button>
        <button class="subtle se-small" type="button" data-bulk-select="balls">Poké Balls</button>
        <button class="subtle se-small" type="button" data-bulk-select="evo">Evo items</button>
        <button class="subtle se-small" type="button" data-bulk-select="none">Clear</button>
      </div>
    </div>
    <div class="se-bulk-list">${checks || '<p class="helper">Every item is already in this shop.</p>'}</div>
    <div class="se-bulk-foot"><span class="helper se-bulk-count">0 selected</span><button class="solid se-small" type="button" data-action="add-bulk" disabled>Add selected</button></div>
  </details>`;
}

function shopHtml(shop, solo = false) {
  if (!shop) return '';
  const items = shopItems(shop), edited = shopEdited(shop), coupons = shop.kind >= 2 && shop.kind <= 4;
  const rows = items.map((id, i) => {
    const item = lookup.items.get(id), need = itemNeeds(item);
    return `<li class="se-shop-item${need ? ' off' : ''}"><span class="se-shop-name">${escape(item?.name || `Item ${id}`)}${need ? `<small>Sold with ${escape(need)}${shadowsTaken() && item.group !== 'mints' ? ' (Settings → Later generations)' : ''}</small>` : ''}</span>
      ${priceHtml(id, coupons)}
      <span class="se-shop-buttons"><button class="subtle se-small" type="button" data-action="up" data-i="${i}" aria-label="Move up"${i ? '' : ' disabled'}>↑</button>
      <button class="subtle se-small" type="button" data-action="down" data-i="${i}" aria-label="Move down"${i < items.length - 1 ? '' : ' disabled'}>↓</button>
      <button class="subtle se-small" type="button" data-action="remove-item" data-i="${i}">Remove</button></span></li>`;
  }).join('');
  const area = lookup.shops.get(shop.id);
  return `<article class="se-card se-shop-card${edited ? ' edited' : ''}${solo ? ' se-card-solo' : ''}" data-shop="${shop.id}">
    <header class="se-card-head"><div class="se-card-who"><h3>${escape(shop.name)}</h3><small>${shop.kind === 1 ? 'Vending machine' : coupons ? 'Poké Coupons' : 'Poké Dollars'} · ${plural(items.length, 'item')}${solo && area ? ` · ${escape(area.name)}` : ''}</small></div>
      <div class="se-card-tags">${shopTagsHtml(shop)}</div></header>
    ${pricesTaken() ? '' : '<p class="helper se-note">This version of the game can\'t play the prices you give items yet. Update the game (Play page) to change them.</p>'}
    <ol class="se-shop">${rows || '<li class="helper">This shop sells nothing. Add an item below.</li>'}</ol>
    <div class="se-shop-add"><select class="se-add-item" aria-label="Item to add to ${escape(shop.name)}">${shopPick ? options.shopItems.replace(`<option value="${shopPick}">`, `<option value="${shopPick}" selected>`) : options.shopItems}</select>
      <button class="solid" type="button" data-action="add-item"${items.length >= 100 ? ' disabled' : ''}>Add to the shop</button></div>
    ${items.length < 100 ? shopBulkHtml(shop, items) : ''}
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
  if (copy) {
    for (const field of ['addShadow', 'shadowMoves', 'heart', 'catchRate', 'replacement']) {
      delete copy[field];
      if (was?.addShadow && was[field] !== undefined) copy[field] = was[field];
    }
    if (copy.addShadow) delete copy.shiny;
  }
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
  if (trainer.after) return memberToChange(trainer.after, trainer.slot).replacement ||= clone(original);
  if (trainer.gift !== undefined) return (version.gifts ||= {})[trainer.gift] ||= clone(original);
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
      delete member.megaWhen;
      const identity = lookup.species.get(member.species)?.pack;
      if (identity) member.pack = identity;
      else delete member.pack;
      // (an ability slot the new Pokémon hasn't is its first)
      if (member.ability !== null && !abilitiesOf(member.species).some(each => each.slot === member.ability)) member.ability = 0;
      redraw = true;
      break;
    }
    case 'heart':
    case 'catchRate': {
      if (!target.value) delete member[field];
      else {
        const step = Number(target.step) || 1;
        member[field] = Math.round(clamp(target.value, Number(target.min), Number(target.max)) / step) * step;
        target.value = member[field];
      }
      break;
    }
    case 'level': member.level = clamp(target.value, 1, 100); target.value = member.level; break;
    case 'item': {
      member.item = Number(target.value);
      delete member.megaWhen;
      redraw = true;
      break;
    }
    case 'moves': member.moves[i] = Number(target.value); redraw = true; break;
    case 'hiddenPower':
      if (target.value) fixIvs(member, window.coloTeamSets.hiddenPowerIvs(target.value), trainer);
      redraw = true;
      break;
    case 'shadowMoves': member.shadowMoves[i] = Number(target.value); break;
    case 'megaWhen':
      if (Number(target.value)) member.megaWhen = Number(target.value); else delete member.megaWhen;
      redraw = true;
      break;
    case 'megaHp':
      member.megaWhen = clamp(target.value, 1, 99);
      target.value = member.megaWhen;
      break;
    case 'shiny':
      if (target.checked) member.shiny = true; else delete member.shiny;
      break;
    case 'addShadow':
      if (target.checked && takesAddedShadow(trainer) && addedShadows().length < addedShadowLimit()) {
        makeShadow(member);
      } else { delete member.addShadow; delete member.shadowMoves; delete member.catchRate; delete member.heart; delete member.replacement; }
      redraw = true;
      break;
    case 'ability': member.ability = number(target.value); redraw = true; break;   // (the hidden ability's note comes or goes)
    case 'nature':
      member.nature = number(target.value);
      if (state.data.game === 'xd' && trainer.gift === undefined) {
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
    if (editor || view === 'gifts' || addedShadow?.after) {
      const stats = card.querySelector('.se-member details.se-more')?.open;
      renderDetail();
      if (stats) $('story-detail').querySelector('.se-member details.se-more')?.setAttribute('open', '');
    }
    return;
  }
  const entry = lookup.cards.get(card.dataset.card);
  const keepOpen = card.querySelector('.se-editor details.se-more')?.open;
  const next = document.createElement('div');
  next.innerHTML = cardHtml(entry.card);
  protectOriginal(next);
  const fresh = next.firstElementChild;
  if (!editor && card.querySelector('.se-editor') && fresh.querySelector('.se-editor')) fresh.querySelector('.se-editor').replaceWith(card.querySelector('.se-editor'));
  else if (keepOpen && fresh.querySelector('.se-editor details.se-more')) fresh.querySelector('.se-editor details.se-more').open = true;
  if (fresh.dataset.key === card.dataset.key) for (const selector of ['.se-cast', '.se-quotes:not(.se-cast)'])
    if (card.querySelector(selector)?.open && fresh.querySelector(selector)) fresh.querySelector(selector).open = true;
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

function practiceDialog(trainer) {
  const dialog = document.createElement('dialog');
  dialog.className = 'se-dialog';
  const entries = [...lookup.cards.values()].map(({ card, area }) =>
    `<option value="${escape(shownKey(card))}">${escape(card.name)} · ${escape(area.name)} · ${escape(levels(lookup.trainers.get(shownKey(card))))}</option>`);
  dialog.innerHTML = `<form><small class="se-crumb">Practice battle</small><h2>Face ${escape(displayName(trainer))}</h2>
    <label>Your team <select name="player"><option value="mirror">Mirror this team</option><option value="save">My saved party</option>
      <optgroup label="Use another trainer’s team">${entries.join('')}</optgroup></select></label>
    <p class="helper">Practice uses this version’s teams and rules in a local battle. Both sides need two Pokémon for doubles. Shadows use regular moves. Random IVs use 15, and a random nature uses Hardy.</p>
    <p class="helper">Your save stays untouched. Your saved party can include installed packs. Eggs, Shadows and unavailable species sit out.</p>
    <div class="se-tool-row"><button type="button" class="subtle">Cancel</button><button type="submit">Start practice</button></div></form>`;
  document.getElementById('page-story').append(dialog);
  dialog.querySelector('button').onclick = () => dialog.close();
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.querySelector('form').onsubmit = async event => {
    event.preventDefault();
    const choice = { id: currentId, opponent: trainer.key, player: event.target.elements.player.value };
    dialog.close();
    try {
      await flush();
      setStatus('Starting a local practice battle…');
      await window.colo.storyPractice(choice);
      setStatus('Practice finished. Your save is unchanged.', 'saved');
    } catch (error) { setStatus(message(error), 'error'); }
  };
  dialog.showModal();
}

function onTrainerAction(button, holder) {
  const action = button.dataset.action, k = Number(button.dataset.k);
  const trainer = lookup.trainers.get(holder.dataset.key);
  if (!trainer) return;
  const card = holder.closest('.se-card');
  if (action === 'after') {
    addedShadow = { key: trainer.key, k, after: true };
    view = 'shadows';
    $('story-search').value = '';
    renderAll();
    $('story-detail').scrollTop = 0;
    return;
  }
  if (action === 'close') { open = null; refresh(holder); return; }
  if (action === 'unlink') { const pair = lookup.pairs.get(trainer.key); if (pair) unlinked.add(pair.id); refresh(holder, { editor: false }); return; }
  if (action === 'practice') { practiceDialog(trainer); return; }
  if (action === 'paint') { paintTrainer(displayModel(trainer), displayName(trainer)); return; }
  if (action === 'copy-member' || action === 'copy-team') {
    if (action === 'copy-member') copiedMember = clone(memberOf(trainer, k));
    else copiedTeam = membersOf(trainer).map(ordinary);
    renderDetail();
    setStatus(action === 'copy-member' ? 'Copied this Pokémon.' : 'Copied the team. Pasting keeps the destination’s Shadow slots.', 'saved');
    return;
  }
  if (action === 'apply-team') { batchTeams(lookup.cards.get(card.dataset.card).card, trainer); return; }
  const version = editable();
  if (action === 'paste-team' && copiedTeam) {
    rememberBatch();
    writeTeam(trainer, copiedTeam);
    finishBatch();
    return;
  } else if (action === 'paste-member' && copiedMember) {
    const partner = linkedPartner(trainer, k), id = trainer.team[k]?.shadow;
    const copy = transplant(copiedMember, memberOf(trainer, k), id && state.data.shadows[id].fixed);
    if (id) {
      delete copy.shiny;
      if (state.game === 'xd') copy.shadowMoves = [...memberOf(trainer, k).shadowMoves];
      version.shadows[id] = copy;
    } else if (trainer.after) memberToChange(trainer.after, trainer.slot).replacement = copy;
    else if (trainer.gift !== undefined) (version.gifts ||= {})[trainer.gift] = copy;
    else { teamFor(version, trainer)[k] = copy; mirror(trainer, partner, k); }
  } else if (action === 'max-ivs' || action === 'hold') {
    const partner = linkedPartner(trainer, k), member = memberToChange(trainer, k);
    if (action === 'hold') { member.item = Number(button.dataset.item); delete member.megaWhen; }
    else fixIvs(member, Array(6).fill(31), trainer);
    mirror(trainer, partner, k);
  } else if (action === 'add') {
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
    if (trainer.after) delete memberToChange(trainer.after, trainer.slot).replacement;
    else if (trainer.gift !== undefined) delete version.gifts?.[trainer.gift];
    else if (original?.shadow) delete version.shadows[original.shadow];
    else { teamFor(version, trainer)[k] = clone(original); mirror(trainer, partner, k); }
  } else if (action === 'reset-trainer') {
    const pair = lookup.pairs.get(trainer.key), partner = pair && !unlinked.has(pair.id) && teamsMatch(trainer, lookup.trainers.get(pair.partner)) ? lookup.trainers.get(pair.partner) : null;
    for (const each of [trainer, partner].filter(Boolean)) delete version.trainers[each.key];
    delete version.quotes[trainer.key];
    if (version.models) delete version.models[trainer.key];
    if (version.names) delete version.names[trainer.nameId];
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
    shopPick = id;
    if (items.includes(id)) { setStatus('The shop already sells that.', 'error'); return; }
    items.push(id);
  } else if (action === 'add-bulk') {
    const picked = [...holder.querySelectorAll('[data-bulk-item]:checked')].map(el => Number(el.dataset.bulkItem)).filter(id => !items.includes(id));
    if (!picked.length) return;
    const room = Math.max(0, 100 - items.length);
    const added = picked.slice(0, room);
    items.push(...added);
    if (picked.length > room) setStatus(`Added ${added.length} items (shop limit is 100).`, 'warn');
  } else if (action === 'remove-item') items.splice(i, 1);
  else if (action === 'up' && i > 0) [items[i - 1], items[i]] = [items[i], items[i - 1]];
  else if (action === 'down' && i < items.length - 1) [items[i + 1], items[i]] = [items[i], items[i + 1]];
  else if (action === 'reset-shop') {
    delete version.shops[shop.id];
    for (const id of shop.items) delete version.prices?.[id];   // (and its items' prices: the disc's shop as it is)
  }
  else return;
  if (action !== 'reset-shop') version.shops[shop.id] = items;
  const next = document.createElement('div');
  next.innerHTML = shopHtml(shop, holder.classList.contains('se-card-solo'));
  const fresh = next.firstElementChild;
  if (adding) fresh.querySelector('.se-add-item').value = adding;
  holder.replaceWith(fresh);
  changed();
}

// An item's price, from a shop's field: the item's in every shop, so each field for it shown changes too (in place, so
// the field the player tabs to keeps its focus)
function onPriceChange(input) {
  const id = Number(input.dataset.priceItem), field = input.dataset.priceField === 'coupons' ? 'coupons' : 'price';
  const value = Math.max(0, Math.min(65535, Math.round(Number(input.value) || 0)));
  const version = editable(), item = lookup.items.get(id), prices = version.prices ||= {};
  const next = { ...itemPrice(id, version), [field]: value };
  if (next.price === (item?.price || 0) && next.coupons === (item?.coupons || 0)) delete prices[id];
  else prices[id] = next;
  for (const each of $('story-detail').querySelectorAll(`[data-price-item="${id}"]`)) {
    const shown = priceState(id, each.dataset.priceField), label = each.closest('.se-price');
    if (Number(each.value) !== shown.value || each === input) each.value = shown.value;
    label.classList.toggle('free', shown.free);
    label.classList.toggle('edited', shown.edited);
    label.title = shown.title;
    const card = each.closest('[data-shop]'), shop = state.data.shops.find(one => one.id === Number(card?.dataset.shop));
    if (!shop) continue;
    card.classList.toggle('edited', shopEdited(shop, version));
    card.querySelector('.se-card-tags').innerHTML = shopTagsHtml(shop);
  }
  changed();
}

function updateBulkCount(bulk) {
  if (!bulk) return;
  const count = bulk.querySelectorAll('[data-bulk-item]:checked').length;
  const label = bulk.querySelector('.se-bulk-count');
  const btn = bulk.querySelector('[data-action="add-bulk"]');
  if (label) label.textContent = `${count} selected`;
  if (btn) btn.disabled = count === 0;
}

function makeShadow(member) {
  delete member.shiny;
  delete member.megaWhen;
  member.addShadow = true;
  if (state.data.game === 'xd') member.shadowMoves = [state.data.moves.filter(move => move.shadow).sort((a, b) => a.id - b.id)[0]?.id || 0, 0, 0, 0];
}

function placeExtras() {
  const taken = addedShadows();
  const locations = new Map();
  for (const { card, area } of lookup.cards.values())
    for (const stage of card.stages) for (const key of stage.keys)
      if (!locations.has(key)) locations.set(key, area.name);
  const candidates = state.data.trainers.filter(t => t.shadowCandidate != null && locations.has(t.key))
    .sort((a, b) => a.shadowCandidate - b.shadowCandidate)
    .map(trainer => ({ trainer, team: membersOf(trainer), area: locations.get(trainer.key) }));
  const reserved = Object.keys(state.data.shadows).map(id => shadowOf(id)?.species).concat(taken.map(row => row.member.species));
  planShadows({ escape, candidates, species: lookup.species, growth: current()?.growth, reserved,
    limit: addedShadowLimit() - taken.length, apply(plan) {
      rememberBatch();
      for (const { trainer, k } of plan) makeShadow(teamFor(editable(), trainer)[k]);
      shadowId = null;
      addedShadow = { key: plan[0].trainer.key, k: plan[0].k };
      $('story-search').value = '';
      finishBatch();
      $('story-list').querySelector('[data-added-shadow][aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
    }
  });
}

function swapSlots() {
  const here = shadowId, original = shadowOf(here);
  if (!original || state.data.shadows[here].fixed) return;
  const entries = Object.values(state.data.shadows).filter(row => !row.fixed && row.id !== here).map(({ id }) => {
    const met = lookup.met.get(id)?.[0];
    const name = met && lookup.cards.get(met.card)?.card.name;
    return { id, description: `#${id} · ${memberName(shadowOf(id))}${name ? ' · ' + name : ''}` };
  });
  swapShadows({ escape, entries, name: memberName(original), apply(id) {
    const other = shadowOf(id);
    if (!other || state.data.shadows[id].fixed) return;
    rememberBatch();
    const shadows = editable().shadows;
    shadows[here] = { ...transplant(other, original), level: original.level, shadow: here };
    shadows[id] = { ...transplant(original, other), level: other.level, shadow: id };
    finishBatch();
  } });
}

function onDetailClick(event) {
  if (view === 'npcs') return;
  if (event.target.closest('[data-plan-shadows]')) return placeExtras();
  if (event.target.closest('[data-swap-shadows]')) return swapSlots();
  const preset = event.target.closest('[data-preset]');
  if (preset) return editPreset(preset.dataset.preset);
  if (balanceView()) {
    const button = event.target.closest('button');
    if (button) balance.handle(button);
    return;
  }
  if (event.target.matches('[data-snag-stage]') && addedShadow) {
    addedShadow.after = event.target.dataset.snagStage === '1';
    renderDetail();
    return;
  }
  if (event.target.closest('[data-randomize]')) { batchTeams(); return; }
  if (view === 'dialogue') { dialogue.handle(event.target); return; }
  if (view === 'rules') { policy.click(event.target, state.rulesCatalog, query()); return; }
  const target = event.target;
  const bulkSelect = target.closest('[data-bulk-select]');
  if (bulkSelect) {
    const bulk = bulkSelect.closest('.se-shop-bulk'), mode = bulkSelect.dataset.bulkSelect;
    for (const row of bulk.querySelectorAll('.se-bulk-row')) {
      const box = row.querySelector('[data-bulk-item]');
      if (mode === 'none') box.checked = false;
      else if (mode === 'visible') { if (!row.hidden) box.checked = true; }
      else if (row.dataset.cat === mode) box.checked = true;
    }
    updateBulkCount(bulk);
    return;
  }
  const action = target.closest('[data-field-action]');
  if (action) { changeField(action); return; }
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
  previewRules();
  renderViews();
  renderBar();
  renderList();
  renderDetail();
}

// A failed autosave must never fall back to exporting, sharing or playing
// the previous version. Wait for edits made while an earlier save was running.
async function flush() {
  for (;;) {
    const pending = saveTimer ? save() : saving;
    const error = await pending;
    if (pending !== saving || saveTimer) continue;
    if (error) throw error;
    return;
  }
}

// The clipboards stay on this page, and are dropped when changing games.
let copiedMember = null, copiedTeam = null, undoBatch = null;
const membersOf = trainer => trainer.team.map((_, k) => memberOf(trainer, k));
const teamBrowser = speciesBrowser({ escape, sprite, renderList, renderDetail });

function editRun() {
  if (!runOn()) return;
  if (full()) { setStatus('Delete a version to make room for a copy of your run.', 'error'); return; }
  const { trainers, shadows, skipped } = copyRun(state.data, state.teams, (a, b) => same(fields(a), fields(b)), addedShadowLimit());
  if (skipped && !confirm(`${skipped} extra Shadow Pokémon cannot be added as Shadows. Copy them as ordinary Pokémon?`)) return;
  const now = Date.now();
  const version = { trainers, shadows, shops: {}, prices: {}, quotes: {}, spots: {}, chests: {}, tms: {},
    id: newId(), name: uniqueName('My run'), created: now, updated: now };
  state.versions.push(version);
  showing = 'disc';
  localStorage.setItem(showKey(), showing);
  selectVersion(version.id);
  changed();
  setStatus('Copied the teams recorded by the game. Your save and active version are unchanged.', 'saved');
}

function showHeldChoices(member, k, opponent) {
  const later = state.data.later || {};
  const { megas, crystals } = heldOptions(member, lookup.species, lookup.moves, later);
  const buttons = (rows, label, mechanic) => {
    const items = rows.map(row => lookup.items.get(row.item)).filter(Boolean);
    if (!items.length) return '';
    const title = later.mechanics?.includes(mechanic) ? '' : ' · Enable ' + (mechanic === 'zMoves' ? 'Z-Moves' : 'Mega Evolution') + ' in Rules to use it';
    const button = item => `<button type="button" class="subtle se-small" data-action="hold" data-k="${k}" data-item="${item.id}"
      ${member.item === item.id ? 'disabled' : ''} title="${escape(item.name + title)}">${escape(label)} · ${escape(item.name)}</button>`;
    return items.length < 3 ? items.map(button).join('') : `<details class="se-held"><summary>${escape(label)} · ${items.length} choices</summary><div class="se-tool-row">${items.map(button).join('')}</div></details>`;
  };
  const html = buttons(megas, megas[0]?.primal ? 'Primal Reversion' : 'Mega Evolve', 'megaEvolution') + buttons(crystals, 'Add Z-Move', 'zMoves');
  const timing = opponent && megas.some(row => member.item === row.item && !row.primal);
  const when = member.megaWhen || 0, byHp = when > 0 && when < 100;
  const choices = ['As soon as possible', 'At or below HP', 'With a super effective move', 'Never'];
  const selected = byHp ? 1 : when === 100 ? 2 : when === 101 ? 3 : 0;
  const controls = timing ? `<label class="se-mega-when"><span>Mega Evolve</span>
    <select data-field="megaWhen" data-k="${k}">${choices.map((text, i) => `<option value="${[0, 50, 100, 101][i]}"${selected === i ? ' selected' : ''}>${text}</option>`).join('')}</select></label>
    ${byHp ? `<label class="se-mega-when"><input type="number" min="1" max="99" data-k="${k}" data-field="megaHp" value="${when}">% HP</label>` : ''}` : '';
  return html ? `<div class="se-tool-row se-item-shortcuts">${html}${controls}</div>` : '';
}

function ivShortcuts(member, k, gift) {
  const sets = window.coloTeamSets;
  const type = member.ivs && sets.hiddenPower(member.ivs).type;
  return `<div class="se-tool-row se-ivs"><button type="button" class="subtle se-small" data-action="max-ivs" data-k="${k}">Max IVs</button>
    <label>Hidden Power <select data-field="hiddenPower" data-k="${k}"><option value="">${type || 'Random'} · Set IVs…</option>
    ${sets.HIDDEN_POWER_TYPES.map(name => `<option>${name}</option>`).join('')}</select></label>
    ${!gift && state.game === 'xd' && member.nature === null ? '<small>Setting IVs also selects a fixed nature and gender in XD.</small>' : ''}</div>`;
}

function fixIvs(member, values, trainer) {
  member.ivs = values;
  if (trainer.gift === undefined && state.game === 'xd') { member.nature ??= 0; member.gender ??= 0; }
}

function rememberBatch() {
  const version = editable();
  undoBatch = { id: version.id, trainers: clone(version.trainers), shadows: clone(version.shadows), models: clone(version.models || {}),
    npcs: clone(version.npcs || {}), after: edits + 1 };
}

function finishBatch() {
  open = null;
  changed();
  renderBar();
  renderDetail();
}

// Keep each battle's original Shadow ids and the alternate Pokémon that
// replaces a snag. A paste can change an individual Shadow explicitly.
function writeTeam(trainer, team, source = null) {
  const target = teamFor(editable(), trainer);
  const pair = lookup.pairs.get(trainer.key);
  const other = pair && lookup.trainers.get(pair.partner);
  for (let k = 0; k < TEAM; k++) {
    if (trainer.team[k]?.shadow || target[k]?.addShadow) continue;
    if (source?.team[k]?.shadow && other?.team[k]?.shadow) continue;
    target[k] = ordinary(team[k]);
  }
  if (!target.some(Boolean)) target[0] = ordinary(team.find(Boolean));
}

function rematches(card, source) {
  return (lookup.people.get(card.name) || []).flatMap(id => {
    const entry = lookup.cards.get(id);
    return cardTrainers(entry.card).filter(trainer => trainer.key !== source.key).map(trainer => ({ ...entry, trainer }));
  });
}

function batchTeams(card = null, source = null) {
  const { area, room: place } = lookup.rooms.get(room);
  const targets = card && rematches(card, source);
  const available = [...lookup.species.values()].filter(each => each.available !== false && each.strength > 0);
  const types = [...new Set(available.flatMap(each => each.types))].filter(Boolean).sort();
  const areas = state.data.places.filter(each => each.rooms.some(r => r.cards.length));
  chooseBatch({ escape, area, room: place, name: card?.name, areas, targets, types, difficulty: state.data.later.difficulty,
    apply: choice => {
      const rooms = choice.scope === 'room' ? [place] : choice.scope === 'area' ? area.rooms : areas.filter(each => choice.scope === 'all' || choice.areas.includes(each.key)).flatMap(each => each.rooms);
      const trainers = targets ? targets.map(entry => entry.trainer) : rooms.flatMap(r => r.cards.flatMap(cardTrainers));
      const pool = available.filter(each => !choice.type || each.types.includes(choice.type));
      if (!trainers.length || (!targets && !pool.length && choice.change !== 'models')) { setStatus('No trainers or Pokémon match.', 'error'); return; }
      const draw = drawFor(choice.seed), changes = new Map(), pairs = new Map();
      const sizes = new Map(), shadowItems = new Map();
      const roll = choice.held && choice.held !== 'keep' && heldRoller(lookup, state.data.later, draw);
      const copied = source && membersOf(source);
      const unique = [...new Set(trainers)];
      for (const trainer of unique) {
        if (choice.change === 'models') break;
        const used = new Set(), pair = lookup.pairs.get(trainer.key);
        let input = copied || membersOf(trainer);
        if (choice.size) {
          const partner = pair && !unlinked.has(pair.id) && lookup.trainers.get(pair.partner);
          const key = partner ? pair.id : trainer.key;
          if (!sizes.has(key)) sizes.set(key, randomSize(input, partner && membersOf(partner), draw));
          input = sizedTeam(input, sizes.get(key));
        }
        const team = input.map((member, k) => {
          const shadow = trainer.team[k]?.shadow, existing = memberOf(trainer, k);
          if (shadow || existing?.addShadow) {
            if (choice.held === 'all' && existing) {
              const id = shadow || `${trainer.key}/${k}`;
              if (!shadowItems.has(id)) shadowItems.set(id, { trainer, k, shadow, next: { ...existing, item: roll(existing, true) } });
            }
            return existing;
          }
          if (!member) return null;
          const shared = !copied && pair && !unlinked.has(pair.id) && linkedPartner(trainer, k) && pair.id + ':' + k;
          if (shared && pairs.has(shared)) {
            used.add(pairs.get(shared).species);
            return pairs.get(shared);
          }
          const next = ordinary(member);
          if (choice.increase !== 'keep') next.level = levelFor(member, k, trainer.team, Number(choice.increase));
          if (!copied) next.species = pickSpecies(pool, lookup.species.get(member.species), used, choice.similar, draw).id;
          if (choice.evolve) next.species = evolve(next.species, next.level, lookup.species, draw);
          if (next.species !== member.species) {
            delete next.pack;
            delete next.megaWhen;
            next.ability = 0;
          }
          used.add(next.species);
          if (choice.moves !== 'keep') {
            const competitive = choice.moves === 'competitive' && competitiveMoves(trainer, next);
            next.moves = competitive || levelUpMoves(next.species, next.level);
            if (!next.moves.some(Boolean)) next.moves = member.moves;
          }
          if (roll) {
            next.item = roll(next);
            if (next.item !== member.item) delete next.megaWhen;
          }
          if (shared) pairs.set(shared, next);
          return next;
        });
        changes.set(trainer, team);
      }
      rememberBatch();
      for (const [trainer, team] of changes) writeTeam(trainer, team, source);
      for (const { trainer, k, shadow, next } of shadowItems.values()) {
        delete next.megaWhen;
        if (shadow) editable().shadows[shadow] = next;
        else teamFor(editable(), trainer)[k] = next;
      }
      if (choice.change === 'models' || choice.change === 'both') {
        const models = editable().models ||= {};
        const options = lookup.cast.map(([id]) => id);
        const picked = new Map();
        for (const trainer of unique) {
          if (!trainer.model || options.length < 2) continue;
          if (!picked.has(trainer.model)) {
            const alternatives = options.filter(id => id !== trainer.model);
            picked.set(trainer.model, alternatives[draw(alternatives.length)]);
          }
          models[trainer.key] = picked.get(trainer.model);
          changes.set(trainer, true);
        }
      }
      finishBatch();
      setStatus(`Updated ${plural(changes.size, 'battle')}. Undo is available until the next edit.`, 'saved');
    }
  });
}

function wire() {
  $('story-copy-run').addEventListener('click', editRun);
  $('story-undo-batch').addEventListener('click', () => {
    if (!current() || undoBatch?.id !== currentId || undoBatch.after !== edits) return;
    current().trainers = undoBatch.trainers;
    current().shadows = undoBatch.shadows;
    current().models = undoBatch.models;
    current().npcs = undoBatch.npcs;
    undoBatch = null;
    finishBatch();
  });
  $('story-list').addEventListener('change', event => {
    if (event.target.matches('[data-course]')) {
      courseIndex = Number(event.target.value); slotIndex = 0; open = null;
      $('story-search').value = '';
      renderList(); renderDetail(); $('story-detail').scrollTop = 0;
    } else if (view === 'dialogue') dialogue.handle(event.target);
    else teamBrowser.handle(event.target);
  });
  function selectSection(next) {
    if (!next || !state || next === view) return;
    view = next;
    $('story-search').value = '';
    open = null;
    renderViews();
    renderList();
    renderDetail();
  }
  $('story-views').addEventListener('click', event => selectSection(event.target.closest('[data-view]')?.dataset.view));
  $('story-section').addEventListener('change', event => selectSection(event.target.value));
  $('story-search').addEventListener('input', event => { if (view === 'dialogue') return dialogue.handle(event.target, true); renderList(); if (balanceView() || view === 'rules' || view === 'presets' || view === 'counts' || view === 'npcs') renderDetail(); });
  $('story-search').addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    const first = $('story-list').querySelector('button[data-room], button[data-shadow], button[data-added-shadow], button[data-shop-entry], button[data-field-entry], button[data-line], button[data-preset-slot], button[data-balance-id]');
    if (first) { event.preventDefault(); first.click(); }
  });
  $('story-show').addEventListener('click', event => {
    const button = event.target.closest('[data-show]');
    if (!button || !state || button.dataset.show === showing) return;
    showing = button.dataset.show === 'run' ? 'run' : 'disc';
    try { localStorage.setItem(showKey(), showing); } catch (_) { /* kept for this visit */ }
    open = null;
    renderBar();
    renderList();
    renderDetail();
  });
  $('story-list').addEventListener('click', event => {
    const target = event.target;
    if (balanceView()) { if (target.closest('button')) balance.handle(target); return; }
    if (view === 'npcs') {
      const button = target.closest('[data-npc]'), mode = target.closest('[data-cast-tab]');
      if (mode) {
        $('story-search').value = '';
        npcs.choose(null, mode.dataset.castTab);
        $('story-list').scrollTop = 0;
      } else if (button) npcs.choose(Number(button.dataset.npc));
      $('story-detail').scrollTop = 0;
      return;
    }
    if (view === 'dialogue') { if (target.closest('button')) dialogue.handle(target); return; }
    if (view === 'presets') {
      const button = target.closest('[data-preset-slot]');
      if (button) { slotIndex = Number(button.dataset.presetSlot); open = null; renderList(); renderDetail(); $('story-detail').scrollTop = 0; }
      return;
    }
    if (target.closest('[data-gift]')) {
      giftId = Number(target.closest('[data-gift]').dataset.gift);
      renderList();
      renderDetail();
      $('story-detail').scrollTop = 0;
      return;
    }
    const occurrence = target.closest('[data-count-id]');
    if (occurrence) { teamBrowser.handle(occurrence); return; }
    const category = target.closest('[data-rule-group]');
    if (category) {
      policy.click(category);
      renderList();
      renderDetail();
      $('story-detail').scrollTop = 0;
      return;
    }
    const area = target.closest('[data-area]'), place = target.closest('[data-room]');
    const shadow = target.closest('[data-shadow]'), addedBtn = target.closest('[data-added-shadow]'), shop = target.closest('[data-shop-entry]');
    const entry = target.closest('[data-field-entry]');
    if (entry) {
      fieldSelection[view] = Number(entry.dataset.fieldEntry);
      renderList();
      renderDetail();
      $('story-detail').scrollTop = 0;
    } else if (area) {
      const key = area.dataset.area;
      if (openAreas.has(key)) openAreas.delete(key);
      else {
        openAreas.add(key);
        const first = (state.data.places || []).find(each => each.key === key)?.rooms[0];
        if (first && lookup.rooms.get(room)?.area.key !== key) { goTo(first.key); return; }
      }
      renderList();
    } else if (place) goTo(place.dataset.room, place.dataset.card || null);
    else if (addedBtn) { shadowId = null; addedShadow = { key: addedBtn.dataset.addedShadow, k: Number(addedBtn.dataset.addedK) }; renderList(); renderDetail(); $('story-detail').scrollTop = 0; }
    else if (shadow) { addedShadow = null; shadowId = Number(shadow.dataset.shadow); renderList(); renderDetail(); $('story-detail').scrollTop = 0; }
    else if (shop) { shopId = Number(shop.dataset.shopEntry); renderList(); renderDetail(); $('story-detail').scrollTop = 0; }
  });
  $('story-detail').addEventListener('input', event => {
    const input = event.target;
    if (view === 'dialogue') { dialogue.input(input); return; }
    if (input.matches('.se-bulk-search')) {
      const q = input.value.trim().toLowerCase();
      for (const row of input.closest('.se-shop-bulk').querySelectorAll('.se-bulk-row'))
        row.hidden = Boolean(q && !row.dataset.name.includes(q));
      return;
    }
    if (!input.matches('[data-quote]')) return;
    const key = input.closest('[data-key]').dataset.key, version = editable();
    input.value = input.value.replace(/[^ -~À-ÿ’“”…]/g, '');
    const wasEdited = Boolean(version.quotes[key]);
    const lines = version.quotes[key] ||= ['', '', ''];
    lines[Number(input.dataset.quote)] = input.value.trim();
    if (!lines.some(Boolean)) delete version.quotes[key];
    const card = input.closest('.se-card');
    if (wasEdited !== Boolean(version.quotes[key])) {
      const fresh = document.createElement('div');
      fresh.innerHTML = cardHtml(lookup.cards.get(card.dataset.card).card);
      card.classList.toggle('edited', fresh.firstElementChild.classList.contains('edited'));
      card.querySelector('.se-card-tags').replaceWith(fresh.querySelector('.se-card-tags'));
      card.querySelector('.se-quotes:not(.se-cast) summary').textContent = version.quotes[key] ? 'Battle quotes · Edited' : 'Battle quotes';
      refreshRoomHead();
    }
    changed();
  });
  $('story-detail').addEventListener('change', event => {
    if (balanceView()) { balance.handle(event.target); return; }
    if (view === 'npcs') return;
    if (view === 'rules') { policy.handleChange(event.target, state.rulesCatalog); return; }
    if (event.target.matches('[data-scent]')) {
      const input = event.target, scents = editable().scents ||= {};
      if (!input.value) delete scents[input.dataset.scent];
      else input.value = scents[input.dataset.scent] = Math.max(1, Math.min(65535, Math.round(Number(input.value))));
      input.closest('details').querySelector('summary').textContent = 'Purification scents' + (Object.keys(scents).length ? ' · Edited' : '');
      changed();
      return;
    }
    if (event.target.matches('[data-cast]')) { changeCast(event.target); return; }
    if (event.target.matches('[data-bulk-item]')) { updateBulkCount(event.target.closest('.se-shop-bulk')); return; }
    if (event.target.matches('[data-field-change]')) { changeField(event.target); return; }
    if (event.target.matches('[data-price-item]')) onPriceChange(event.target);
    else if (event.target.matches('.se-add-item')) shopPick = Number(event.target.value);
    else if (!event.target.closest('[data-shop]')) onTrainerChange(event);
  });
  // Search long lists with the same popover as move slots.
  $('story-detail').addEventListener('mousedown', event => {
    const select = event.button === 0 && event.target.closest(PICKER);
    if (!select) return;
    event.preventDefault();
    if (movePicker?.select === select) { closeMovePicker(); return; }
    select.focus();
    openMovePicker(select);
  });
  $('story-detail').addEventListener('keydown', event => {
    if (!event.target.matches(PICKER)) return;
    // The keys that open a <select>'s own list: on a Mac, Up and Down do without Alt
    const arrows = event.altKey || navigator.platform.startsWith('Mac') ? ['ArrowUp', 'ArrowDown'] : [];
    const typed = event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey && event.key !== ' ';
    if (typed) {
      event.preventDefault();
      openMovePicker(event.target);
      const input = movePicker.box.firstElementChild;
      input.value = event.key;
      input.dispatchEvent(new Event('input'));
      return;
    }
    if (![' ', 'Enter', 'F4', ...arrows].includes(event.key)) return;
    event.preventDefault();
    openMovePicker(event.target);
  });
  $('story-detail').addEventListener('scroll', () => closeMovePicker(false));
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
    if (full()) return;
    const version = { id: newId(), name: uniqueName(NEW_NAME), created: Date.now(), updated: Date.now(), trainers: {}, shadows: {}, shops: {}, prices: {}, quotes: {}, chests: {}, tms: {}, spots: {} };
    state.versions.push(version);
    selectVersion(version.id);
    changed();
    $('story-name').select();
  });
  $('story-duplicate').addEventListener('click', () => {
    const from = current();
    if (!from || full()) return;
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
  $('story-disc').addEventListener('click', async () => {
    const version = current();
    if (!version || copyingDisc) return;
    copyingDisc = true;
    $('story-disc').disabled = true;
    try {
      await flush();
      setStatus('Checking which changes fit on your disc. Keep the launcher open until the copy finishes…');
      const result = await window.colo.storyEditorDisc(version.id);
      setStatus(result?.cancelled ? baseStatus() : `Saved and verified ${result.file}. Your original disc is unchanged.`, 'saved');
    } catch (error) { setStatus(`Couldn't make a disc copy: ${message(error)}`, 'error'); }
    finally { copyingDisc = false; $('story-disc').disabled = !current(); }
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
      if (version?.rules) {
        view = 'rules';
        $('story-search').value = '';
        renderAll();
      }
      setStatus(`Imported "${version?.name}". Turn on Play with this version to play with it.`, 'saved');
    } catch (error) { setStatus(`Couldn't import: ${message(error)}`, 'error'); }
  };
  $('story-import').addEventListener('click', () => importFiles(null));
  $('story-shared').addEventListener('click', async () => {
    if (!state) return;
    try {
      await flush();
      const version = current();
      const sharedEntry = await openLibrary($('page-story'), { kind: 'story', game: state.game, source: version?.id, title: version?.name });
      if (sharedEntry) await importFiles({ sharedEntry });
    } catch (error) { setStatus(message(error), 'error'); }
  });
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
  hide() { visible = false; npcs.dispose(); if (saveTimer) save(); }
};
