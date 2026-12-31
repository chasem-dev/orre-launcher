// Species-wide Story overrides. Keep the selected section when comparing Pokémon.
const types = ['Normal','Fighting','Flying','Poison','Ground','Rock','Bug','Ghost','Steel','','Fire','Water','Grass','Electric','Psychic','Ice','Dragon','Dark','Fairy'];
const stats = ['HP', 'Attack', 'Defense', 'Sp. Atk', 'Sp. Def', 'Speed'];
const sections = ['Overview', 'Level-up moves', 'Egg Moves', 'TMs'];
let selection = 0, section = 0;
export function speciesEditor({ data, lookup, current, editable, changed, renderDetail, sprite, escape, setStatus }) {
  const later = data.later || {};
  const base = id => later.profiles?.[id] || lookup.species.get(id)?.profile;
  const editKey = id => {
    const pack = lookup.species.get(id)?.pack;
    return pack ? 'pack:' + pack : id;
  };
  const edits = id => {
    const record = current()?.species?.[editKey(id)];
    return record && (record.pack || null) === (lookup.species.get(id)?.pack || null) ? record : null;
  };
  const effective = id => ({ eggs: [], ...base(id), ...edits(id) });
  const roster = [...lookup.species.values()].filter(s => s.available !== false && base(s.id))
    .sort((a,b) => (a.national || 9999) - (b.national || 9999));
  if (!roster.some(s => s.id === selection)) selection = roster[0]?.id;
  const names = { ...later.abilityNames, ...data.abilityNames };
  const active = new Set([...Object.keys(data.abilityNames || {}).map(Number), ...(later.activeAbilities || [])]);
  const abilities = Object.entries(names).filter(([id]) => active.has(+id)).sort((a,b) => a[1].localeCompare(b[1]));
  const typeOptions = types.map((name,i) => [i,name]).filter(([i,name]) => name && (i !== 18 || later.fairy));
  const number = s => s.national ? '#' + String(s.national).padStart(3,'0') : 'Pack';
  const typeNames = id => [...new Set(effective(id).types)].map(t => types[t]).join(' / ');
  function list(q) {
    return roster.filter(s => `${number(s)} ${s.name} ${typeNames(s.id)}`.toLowerCase().includes(q)).map(s =>
      `<button class="pokedex-entry se-entry${selection === s.id ? ' selected' : ''}" type="button" data-species-entry="${s.id}" aria-selected="${selection === s.id}">
        ${sprite(s.id)}<span class="pokedex-entry-label"><span>${escape(s.name)}${edits(s.id) ? '<i class="se-dot" title="Edited"></i>' : ''}</span>
        <small>${number(s)} · ${typeNames(s.id)}</small></span></button>`).join('') || '<p class="helper">No Pokémon match your search.</p>';
  }
  const option = (id, name, v) => `<option value="${id}"${Number(id) === v ? ' selected' : ''}>${escape(name)}</option>`;
  const attrs = (key, label) => `data-sp="${key}" aria-label="${label}"`;
  const select = (key, label, v, choices) => `<select ${attrs(key,label)}>${choices.some(([id]) => +id === v) ? '' : option(v, (names[v] && ['hidden','abilities'].includes(key.split('.')[0]) ? names[v] : '#' + v) + ' (off)', v)}${choices.map(([id,name]) => option(id,name,v)).join('')}</select>`;
  const numeric = (key,label,value,max) => `<input type="number" min="1" max="${max}" ${attrs(key,label)} value="${value}">`;
  const move = (key,v) => `<select data-species-move ${attrs(key,'Move')}>${option(v,lookup.moves.get(v)?.name || 'Move #' + v,v)}</select>`;
  const action = (key,text,disabled = false) => `<button type="button" class="se-link" data-sp-action="${key}" ${disabled ? 'disabled' : ''}>${text}</button>`;
  const title = (name,field,hint = '') => `<div class="sp-title"><h3>${name}</h3><small>${hint}</small>${Object.hasOwn(edits(selection) || {},field) ? action('reset.' + field,'Reset') : ''}</div>`;
  const labelled = (label,html) => `<label><span>${label}</span>${html}</label>`;
  function overview(p) {
    const none = [[0,'None'], ...abilities];
    const total = p.stats.reduce((a,b) => a+b,0);
    return `<div class="se-card">${title('Base stats','stats',`Total <b id="sp-total">${total}</b>`)}
      ${p.stats.map((v,i) => `<div class="sp-stat"><span>${stats[i]}</span><progress max="255" value="${v}" aria-label="${stats[i]}"></progress>${numeric('stats.'+i,stats[i],v,255)}</div>`).join('')}
      </div><div class="se-card">${title('Typing','types',later.fairy ? '' : 'Fairy requires Gen 6 types')}
      <div class="sp-grid">${labelled('Primary',select('types.0','Primary type',p.types[0],typeOptions))}
      ${labelled('Secondary',select('types.1','Secondary type',p.types[1] === p.types[0] ? -1 : p.types[1],[[-1,'None'], ...typeOptions.filter(([id]) => id !== p.types[0])]))}</div></div>
      <div class="se-card">${title('Abilities','abilities',Object.hasOwn(edits(selection) || {}, 'hidden') ? action('reset.hidden','Reset hidden') : '')}
      <div class="sp-grid">${labelled('First',select('abilities.0','First ability',p.abilities[0],abilities))}
      ${labelled('Second',select('abilities.1','Second ability',p.abilities[1],none))}
      ${labelled('Hidden',select('hidden','Hidden ability',p.hidden,none))}</div>
      ${later.hidden?.on ? '' : '<small>Enable Hidden abilities in your battle rules to use the hidden slot.</small>'}</div>`;
  }
  function moves(p) {
    return `<div class="se-card">${title('Level-up moves','learnset',p.learnset.length + ' / 60')}
      <small>Sorted by level. Existing Pokémon keep their four current moves.</small>
      ${p.learnset.map(([lv,id],i) => `<div class="sp-line"><span>Lv.</span>${numeric('learnset.'+i+'.0','Level',lv,100)}
        ${move('learnset.'+i+'.1',id)}${action('remove.learnset.'+i,'Remove',p.learnset.length === 1)}</div>`).join('')}
      <div class="sp-line">${action('add.learnset','+ Add move',p.learnset.length >= 60)}</div></div>`;
  }
  function eggMoves(p) {
    return `<div class="se-card">${title('Egg Moves','eggs',p.eggs.length + ' / 32')}
      <small>At Mt. Battle, the Move Reminder offers every move here that this Pokémon doesn’t already know.</small>
      ${p.eggs.map((id,i) => `<div class="sp-line">${move('eggs.'+i,id)}${action('remove.eggs.'+i,'Remove')}</div>`).join('')}
      ${p.eggs.length ? '' : '<p class="helper">No Egg Moves for this species.</p>'}
      <div class="sp-line">${action('add.eggs','+ Add move',p.eggs.length >= 32)}</div></div>`;
  }
  let tmQuery = '';
  const extra = (later.items || []).filter(item => item.id >= 1200 && item.id < 1334 && item.group === 'machines');
  const taught = tm => lookup.moves.get(current()?.tms?.[tm.id] || tm.move);
  function learns(move) {
    const species = lookup.species.get(selection);
    let n = species.national;
    if (!n || n > 807) return false;
    if (later.historicalTms) {
      // Form indices in host/tms.c use Colosseum row numbers.
      const id = data.game === 'xd' && selection >= 415 ? selection - 2 : selection;
      if (id >= 748 && id <= 791) n = 808 + id - 748;
      if (id >= 878 && id <= 887) n = 852 + id - 878;
    }
    return Boolean(later.tmLearners?.[move]?.[n >>> 5] & (1 << (n & 31)));
  }
  function regularDefaults() {
    const flags = [...base(selection).compat];
    if (!later.historicalTms || lookup.species.get(selection).pack) return flags;
    for (const tm of data.tms) {
      // When an assigned move is off, the game retains the disc assignment.
      const move = taught(tm)?.available === false ? tm.move : current()?.tms?.[tm.id] || tm.move;
      const offset = data.game === 'xd' ? 20 : 3;
      if (move >= 355 && (move < 355 + offset || (data.game !== 'xd' && move >= 800 && move <= 817))) continue;
      if (learns(move < 355 ? move : move - offset)) flags[tm.id - 1] = 1;
    }
    return flags;
  }
  function searchTms(input) {
    tmQuery = input.value;
    input.nextElementSibling.innerHTML = tmResults(effective(selection));
  }
  function machines(p) {
    return `<input type="search" class="pokedex-search" data-sp-search placeholder="Search by TM number or move name" aria-label="Search by TM number or move name" value="${escape(tmQuery)}">
      <div class="sp-tm-results">${tmResults(p)}</div>`;
  }
  function tmResults(p) {
    const q = tmQuery.trim().toLowerCase().replace(/[\s-]+/g, '');
    const number = q.match(/^(?:tm)?(\d+)$/);
    const edit = edits(selection), flags = regularDefaults();
    edit?.regular?.forEach((choice, i) => { if (choice) flags[i] = choice === 1; });
    const rows = data.tms.map(tm => ({ id: tm.id, name: taught(tm)?.name || '—', off: taught(tm)?.available === false,
      field: 'regular.' + (tm.id - 1), checked: flags[tm.id - 1] }));
    for (const item of extra) {
      const i = item.id - 1200, choice = p.machines[i];
      rows.push({ id: 51 + i, name: item.moveName, off: !item.available, field: 'machines.' + i,
        checked: choice ? choice === 1 : learns(item.national) });
    }
    const matches = rows.filter(row => number ? row.id === Number(number[1])
      : ('tm' + String(row.id).padStart(2, '0') + row.name).toLowerCase().replace(/[\s-]+/g, '').includes(q));
    if (!matches.length) return '<p role="status" class="helper">No TMs match your search.</p>';
    return `<div class="se-card"><div class="sp-title"><h3>TM Learning</h3><small>${rows.filter(row => row.checked).length} / ${rows.length}</small>
      ${edit?.regular || edit?.machines ? action('reset.tms','Reset') : ''}</div>
      <div class="sp-machines">${matches.map(row => `<label><input type="checkbox" data-sp="${row.field}" ${row.checked ? 'checked' : ''}>
        <b>TM${String(row.id).padStart(2, '0')}</b> ${escape(row.name)}${row.off ? ' (off)' : ''}</label>`).join('')}</div></div>`;
  }
  function detail() {
    const s = lookup.species.get(selection);
    if (!s) return '<p class="helper">Choose a species.</p>';
    const p = effective(selection);
    return `<div class="sp-editor"><div class="se-room-head">${sprite(selection,' big')}<div><span class="se-crumb">${number(s)} · ${typeNames(selection)}</span>
      <h2>${escape(s.name)}</h2></div>${action('reset','Reset species',!edits(selection))}</div>
      <p class="helper">Applies to your team and opponents in this story version.</p>
      ${later.speciesEdits === false ? '<p class="helper">Update the game to play with species changes. Edits are still saved.</p>' : ''}
      <div class="se-views sp-tabs">${sections.map((name,i) => `<button type="button" class="${section === i ? 'on' : ''}" aria-pressed="${section === i}" data-sp-action="tab.${i}">${name}</button>`).join('')}</div>
      ${[overview,moves,eggMoves,machines][section](p)}</div>`;
  }
  function update(field,value) {
    const version = editable(), book = version.species ||= {};
    const key = editKey(selection);
    const edit = book[key] = edits(selection) || {};
    const defaults = field === 'regular' ? Array(50).fill(0) : base(selection)[field];
    if (value === undefined || JSON.stringify(value) === JSON.stringify(defaults)) delete edit[field];
    else edit[field] = value;
    if (!Object.keys(edit).some(k => k !== 'pack')) delete book[key];
    else if (lookup.species.get(selection).pack) edit.pack = lookup.species.get(selection).pack;
    changed();
  }
  function refresh(focus) {
    const detail = document.getElementById('story-detail'), scroll = detail.scrollTop;
    renderDetail();
    detail.scrollTop = scroll;
    if (focus) detail.querySelector(`[data-sp="${focus}"]`)?.focus({ preventScroll: true });
  }
  // Keep the input in the DOM during typing so a blur doesn't eat the
  // next click or move focus back to the field the player just left.
  function stat(input) {
    const i = Number(input.dataset.sp.split('.')[1]);
    const values = [...effective(selection).stats];
    if (!input.value || !input.validity.valid) return;
    values[i] = Number(input.value);
    if (values[i] !== effective(selection).stats[i]) update('stats',values);
    const card = input.closest('.se-card');
    input.closest('.sp-stat').querySelector('progress').value = values[i];
    card.querySelector('.sp-title').outerHTML = title('Base stats','stats',
      `Total <b id="sp-total">${values.reduce((a,b) => a+b,0)}</b>`);
    document.querySelector('[data-sp-action="reset"]').disabled = !edits(selection);
  }
  function change(input) {
    const path = input.dataset.sp;
    if (!path) return;
    const [field,index,key] = path.split('.');
    const p = effective(selection);
    let value = structuredClone(p[field]), n = input.type === 'checkbox' ? Number(input.checked) : Number(input.value);
    if (field === 'regular' || field === 'machines') {
      // 0 follows the current game settings, 1 allows, 2 blocks.
      const learned = field === 'regular' ? regularDefaults()[index]
        : learns(extra.find(item => item.id === 1200 + Number(index)).national);
      value ??= Array(50).fill(0);
      n = Boolean(n) === Boolean(learned) ? 0 : n ? 1 : 2;
    }
    if (input.type === 'number') n = Math.min(Number(input.max),Math.max(1,Math.round(n || 1)));
    if (field === 'stats') { input.value = n; stat(input); return; }
    if (!Number.isInteger(n) || (input.hasAttribute('data-species-move') && !n)) { refresh(); return; }
    if (field === 'types') {
      if (+index === 0 && value[0] === value[1]) value[1] = n;
      value[index] = n === -1 ? value[0] : n;
    } else if (field === 'eggs' && value.some((id,i) => i !== +index && id === n)) {
      refresh(); setStatus('That Egg Move is already on the list.', 'error'); return;
    } else if (key !== undefined) {
      const entry = value[index];
      entry[key] = n;
      if (value.some((e,i) => i !== +index && JSON.stringify(e) === JSON.stringify(entry))) {
        refresh(); setStatus('That entry already exists. Choose another move or level.', 'error'); return;
      }
      value.sort((a,b) => a[0]-b[0]);
    } else if (index !== undefined) value[index] = n;
    else value = n;
    update(field,value);
    refresh(path);
  }
  function click(button) {
    const [op,field,index] = button.dataset.spAction.split('.');
    if (op === 'tab') { section = Number(field); refresh(); return; }
    if (op === 'reset') {
      if (field === 'tms') {
        const edit = edits(selection);
        delete edit.regular;
        update('machines');
      } else if (field) update(field);
      else { delete current().species[editKey(selection)]; changed(); }
    } else {
      const rows = structuredClone(effective(selection)[field]);
      if (op === 'remove') rows.splice(+index,1);
      else if (field === 'eggs') {
        if (rows.length >= 32) return;
        const next = [...lookup.moves.values()].find(m => m.id && !m.shadow && m.available !== false && !rows.includes(m.id));
        if (!next) return;
        rows.push(next.id);
      } else {
        const level = Math.min(100, (rows.at(-1)?.[0] || 0) + 1);
        const next = [...lookup.moves.values()].find(m => m.id && !m.shadow && m.available !== false && !rows.some(e => e[0] === level && e[1] === m.id));
        if (!next) return;
        rows.push([level,next.id]);
      }
      update(field,rows);
    }
    refresh();
    if (op === 'add') {
      const el = document.querySelector('.sp-editor [data-sp-action="add.'+field+'"]');
      el?.scrollIntoView({ block: 'nearest' });
      el?.closest('.sp-line').previousElementSibling?.querySelector('input,select')?.focus();
    }
  }
  function abilityChoices(id) {
    const edit = edits(id);
    if (!edit || later.speciesEdits === false) return null;
    // The game accepts the two regular slots together, and the hidden slot
    // independently. Keep disabled choices in the species editor only.
    const regular = edit.abilities?.every(n => !n || active.has(n));
    const hidden = edit.hidden !== undefined && later.hidden?.on !== false && (!edit.hidden || active.has(edit.hidden));
    if (!regular && !hidden) return null;
    const original = base(id);
    if (!original) return null;
    const slots = regular ? edit.abilities : original.abilities;
    const hiddenSlot = later.hidden?.on === false ? 0 : hidden ? edit.hidden : original.hidden;
    return [...slots, hiddenSlot].map((n,slot) => n ? { slot, name: names[n] || 'Ability #' + n, hidden: slot === 2 } : null)
      .filter((a,i,all) => a && (i !== 1 || a.name !== all[0]?.name));
  }
  function learnset(id) {
    // The compiler skips an entire learnset if any of its moves is off.
    // Select the playable list before picking a trainer's last four moves.
    const rows = edits(id)?.learnset;
    const playable = ([, move]) => {
      const entry = lookup.moves.get(move);
      return entry && !entry.shadow && entry.available !== false;
    };
    if (later.speciesEdits !== false && rows?.every(playable)) return rows;
    return (base(id)?.learnset || lookup.species.get(id)?.learnset || []).filter(playable);
  }
  return { list, detail, change, stat, click, searchTms, abilityChoices, learnset, count: roster.length,
    select(id) { selection = id; } };
}
