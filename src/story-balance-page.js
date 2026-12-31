// The move and evolution views share search, selection and per-field resets.
// The saved version contains differences only. Never mutate the disc tables.
export function balancePage({ escape, sprite, current, editable, changed, renderList, renderDetail, info }) {
  const selected = { attacks: 33, growth: 133 };
  const chosen = () => info().lookup[info().view === 'attacks' ? 'moves' : 'species'].get(selected[info().view]);
  const edits = () => current()?.[info().view]?.[selected[info().view]];
  const option = (id, text, active) => `<option value="${id}"${String(active) === String(id) ? ' selected' : ''}>${escape(text)}</option>`;
  const select = (attr, label, list, active, search = '') => `<label>${escape(label)}
    <select ${attr}${search ? ` data-search="${escape(search)}"` : ''}>${list.map(([id, value]) => option(id, value, active)).join('')}</select></label>`;
  const numeric = (attr, label, value, min, max) => `<label>${label}<input type="number" ${attr} value="${value}" min="${min}" max="${max}"></label>`;
  const labelOf = row => row.name + (row.available === false ? ' · off' : '');
  const byName = rows => [...rows].sort((a, b) => a.name.localeCompare(b.name));
  const available = rows => byName(rows).filter(row => row.available !== false);
  const pairs = rows => rows.map(row => [row.id, labelOf(row)]);
  const small = (attrs, label) => `<button type="button" class="subtle se-small" ${attrs}>${label}</button>`;

  function list(q) {
    const { view, lookup, catalog } = info(), moves = view === 'attacks';
    const changes = current()?.[view] || {};
    const rows = byName((moves ? lookup.moves : lookup.species).values()).filter(row => {
      if (row.available === false && !changes[row.id]) return false;
      const label = moves ? catalog.types[changes[row.id]?.typeId ?? row.typeId] : row.types.join(' ');
      return !q || `${row.id} ${row.name} ${label} ${changes[row.id] ? 'edited' : ''}`.toLowerCase().includes(q);
    });
    if (!rows.some(row => row.id === selected[view])) selected[view] = rows[0]?.id || 0;
    return rows.map(row => {
      const delta = changes[row.id], on = selected[view] === row.id;
      const sub = moves ? `${catalog.types[delta?.typeId ?? row.typeId] || row.type} · ${delta?.power ?? row.power} power · ${delta?.pp ?? row.pp} PP`
        : `${row.types.join(' / ')} · ${catalog.curves[delta?.curve ?? row.curve] || 'Original'}`;
      return `<button class="pokedex-entry se-entry${on ? ' selected' : ''}" type="button" data-balance-id="${row.id}" aria-selected="${on}">
        ${moves ? '' : sprite(row.id)}<span class="pokedex-entry-label"><span>${escape(labelOf(row))}${delta ? '<i class="se-dot" title="Edited"></i>' : ''}</span>
        <small>${escape(sub)}</small></span></button>`;
    }).join('') || '<p class="helper pokedex-empty">No matches.</p>';
  }

  function attack(row, delta) {
    const { catalog, lookup, later } = info();
    const defaults = { ...row, ...later.moveDefaults?.[row.id] };
    const values = { ...defaults, ...delta };
    const number = (field, name) => numeric(`data-attack="${field}"`, name, values[field], ...catalog.ranges[field]);
    const menu = (field, label, choices, search) => select(`data-attack="${field}"`, label, choices, values[field] ?? '', search);
    const targets = ['Selected target', 'Depends on effect', 'Whole field', 'Random foe', 'Both foes', 'User', 'Everyone else', 'Opposing side'];
    const types = catalog.types.map((name, id) => [id, name]).filter(([id]) => id !== 9);
    const moves = pairs(available(lookup.moves.values()).filter(move => move.id <= 354 && move.id !== row.id));
    const bool = field => [[1, field === 'contact' ? 'Makes contact' : 'Blocked by Protect'], [0, field === 'contact' ? 'No contact' : 'Bypasses Protect']];
    const reset = (key, title) => Object.hasOwn(delta, key) ? small(`data-attack-reset="${key}"`, `Reset ${title}`) : '';
    return `<div class="se-balance-card se-card">
      <span class="se-label">Stats</span>
      <div class="se-grid">${number('power', 'Power')}${number('pp', 'PP')}${number('accuracy', 'Accuracy %')}
        ${menu('typeId', 'Type', types)}${number('priority', 'Priority')}${number('chance', 'Effect chance %')}</div>
      <p class="helper">An accuracy of 0 skips the usual accuracy roll. Fixed damage moves can ignore the power field.</p>
      <span class="se-label">Battle behavior</span>
      <div class="se-grid">${menu('category', 'Damage category', [['', 'Use battle rules'], [1, 'Physical'], [2, 'Special']])}
        ${menu('target', 'Target', targets.map((name, i) => [i, name]))}
        ${menu('effectOf', 'Effect from', [['', 'Original effect'], ...moves], 'moves')}
        ${menu('contact', 'Contact', bool('contact'))}${menu('protect', 'Protect', bool('protect'))}
        ${defaults.recoil ? small('data-no-recoil', 'Remove recoil') : ''}</div>
      <p class="helper">Copying an effect keeps the original animation and name. Move-specific rules can still apply.${values.effectOf === 33 ? ' Tackle gives this move a plain hit with no recoil.' : ''}
      ${values.typeId === 18 ? ' Turn on Fairy type for this change.' : ''}</p>
      <div class="se-tool-row">${Object.entries({ power: 'power', pp: 'PP', accuracy: 'accuracy', typeId: 'type', priority: 'priority',
        chance: 'chance', target: 'target', category: 'category', effectOf: 'effect', contact: 'contact', protect: 'Protect' }).map(([id, label]) => reset(id, label)).join('')}</div>
    </div>`;
  }

  function growth(row, delta) {
    const { catalog, lookup, game } = info();
    const species = pairs(available(lookup.species.values()).filter(other => row.id !== other.id));
    const items = available(lookup.items.values()).filter(item => !item.bagOnly);
    const types = Object.entries(catalog.methods).map(([id, [label]]) => [id, label]);
    const branch = (slot, base) => {
      const edited = Object.hasOwn(delta.slots || {}, slot), saved = edited ? delta.slots[slot] : base;
      const attr = `data-evo-slot="${slot}"`;
      if (!saved) return edited && base ? `<div class="se-branch"><span class="helper">Removed ${escape(lookup.species.get(base.to)?.name || 'evolution')}</span>
        ${small(`data-restore ${attr}`, 'Restore')}</div>` : '';
      const method = game === 'xd' && saved.kind === 16 && !edited ? null : catalog.methods[saved.kind], type = method?.[1];
      const to = lookup.species.get(saved.to), missing = saved.pack && saved.pack !== to?.pack;
      const choices = missing || !to || to.available === false ? [['', 'Unavailable Pokémon'], ...species] : species;
      const field = key => `${attr} data-evo="${key}"`;
      const condition = type === 'level' ? numeric(field('value'), 'Minimum level', saved.value, 1, 100)
        : type === 'beauty' ? numeric(field('value'), 'Beauty', saved.value, 0, 255)
        : type === 'move' ? select(field('value'), 'Move', pairs(available(lookup.moves.values()).filter(m => !m.shadow)), saved.value, 'moves')
        : type === 'species' ? select(field('value'), 'Other Pokémon', species, saved.value, 'Pokémon')
        : type === 'item' || type === 'stone' ? select(field('value'), 'Item', pairs(type === 'stone' ? items.filter(i => catalog.stones.includes(i.id)) : items), saved.value, 'items')
        : '';
      const original = { 2: 'Day friendship', 3: 'Night friendship', 14: 'Alongside', 16: game === 'xd' ? 'Sun or Moon Shard' : 'Knows move' };
      return `<article class="se-card se-branch">
        <div class="se-tool-row">${missing ? '' : sprite(saved.to, ' small')}<b>${escape(missing ? 'Missing pack' : to?.name || 'Evolution')}</b>
          ${edited ? small(`data-restore ${attr}`, 'Reset') : ''}${small(`data-remove ${attr}`, 'Remove')}</div>
        <div class="se-grid">${select(field('to'), 'Evolves into', choices, missing ? '' : saved.to, 'Pokémon')}
          ${select(field('kind'), 'When', !method ? [['', original[saved.kind] || 'Original method'], ...types] : types, method ? saved.kind : '')}
          ${condition}${saved.kind === 20 ? numeric(field('min'), 'Minimum level', saved.min || 1, 1, 100) : ''}</div>
      </article>`;
    };
    const typeList = catalog.types.map((name, i) => [i, name]).filter(([i]) => i !== 9);
    const forms = row.pack ? [] : catalog.megas.filter(m => m.national === row.national);
    const megaCards = forms.map(m => {
      const original = m.types.map(type => catalog.types.indexOf(type));
      const pair = delta.megaTypes?.[m.item] || [original[0], original[1] ?? original[0]];
      return `<article class="se-card se-balance-card">
        <div class="se-tool-row"><b>${escape(m.name)}</b>${delta.megaTypes?.[m.item] ? small(`data-reset-mega="${m.item}"`, 'Reset types') : ''}</div>
        <div class="se-grid">
          ${select(`data-mega-type="0" data-stone="${m.item}"`, 'First type', typeList, pair[0])}
          ${select(`data-mega-type="1" data-stone="${m.item}"`, 'Second type', [['', 'None'], ...typeList.filter(([id]) => id !== pair[0])], pair[1] === pair[0] ? '' : pair[1])}
        </div>
        <p class="helper">These types apply in battle after the form changes.${pair.includes(18) ? ' Turn on Fairy type to use this change.' : ''}</p>
      </article>`;
    }).join('');
    const slots = Array.from({ length: 5 }, (_, i) => row.branches?.find(b => b.slot === i));
    const free = slots.findIndex((base, k) => !(Object.hasOwn(delta.slots || {}, k) ? delta.slots[k] : base));
    return `<article class="se-card se-balance-card"><div class="se-tool-row">
      ${select('data-curve', 'Experience curve', catalog.curves.map((v, i) => [i, v]), delta.curve ?? row.curve)}
      ${delta.curve != null ? small('data-reset-curve', 'Reset curve') : ''}</div>
      <p class="helper">The curve controls how much experience it takes to level up. Existing Pokémon keep their experience.</p></article>
      ${megaCards}
      <div class="se-room-head"><h3>Evolutions</h3>${free >= 0 ? small(`data-add-branch="${free}"`, '+ Add evolution') : '<small>Five slots used</small>'}</div>
      ${slots.map((base, k) => branch(k, base)).join('') || '<p class="helper">No evolution set. Add one to choose a target and method.</p>'}
      <p class="helper">These slots take priority over generation and pack evolutions. Unedited slots keep following your rules.</p>`;
  }

  function detail() {
    const { view } = info(), row = chosen();
    if (!row) return '<p class="helper">Choose an entry to edit.</p>';
    const isMove = view === 'attacks', edit = edits();
    return `<div class="se-balance"><div class="se-room-head"><div><small class="se-crumb">${isMove ? 'Move' : 'Evolution & growth'} · #${row.id}</small>
      <h2>${escape(row.name)}</h2></div>${edit ? small('data-reset-entry', 'Reset changes') : ''}</div>
      ${isMove ? attack(row, edit || {}) : growth(row, edit || {})}</div>`;
  }

  function handle(target) {
    const { view, catalog, lookup } = info();
    const pick = target.closest('[data-balance-id]');
    if (pick) {
      selected[view] = Number(pick.dataset.balanceId);
      renderList();
      renderDetail();
      document.getElementById('story-detail').scrollTop = 0;
      return;
    }
    const row = chosen();
    if (!row || !target.matches('[data-attack],[data-curve],[data-evo],[data-mega-type],button')) return;
    const group = editable()[view] ||= {}, edit = group[row.id] ||= {};
    const value = target.value === '' ? null : Math.min(Number(target.max || 65535), Math.max(Number(target.min || -100), Math.round(Number(target.value))));
    const d = target.dataset;
    if (target.hasAttribute('data-reset-entry')) delete group[row.id];
    else if (view === 'attacks') {
      const key = d.attack ?? d.attackReset;
      if (target.hasAttribute('data-no-recoil')) edit.effectOf = 33;
      else if (d.attackReset || value === null) delete edit[key];
      else if (Object.hasOwn(catalog.ranges, key)) edit[key] = value;
    } else if (target.hasAttribute('data-curve')) edit.curve = value;
    else if (target.hasAttribute('data-reset-curve')) delete edit.curve;
    else if (d.megaType !== undefined || d.resetMega !== undefined) {
      const key = d.stone ?? d.resetMega, changes = edit.megaTypes ||= {};
      const defaults = catalog.megas.find(m => String(m.item) === key && m.national === row.national).types.map(t => catalog.types.indexOf(t));
      const original = [defaults[0], defaults[1] ?? defaults[0]], next = [...(changes[key] || original)];
      if (d.megaType === '0' && next[1] === next[0]) next[1] = value;
      if (d.megaType !== undefined) next[Number(d.megaType)] = value ?? next[0];
      if (d.resetMega !== undefined || next.every((type, i) => type === original[i])) delete changes[key];
      else changes[key] = next;
      if (!Object.keys(changes).length) delete edit.megaTypes;
    }
    else {
      const slot = Number(d.evoSlot ?? d.addBranch), base = row.branches?.find(b => b.slot === slot);
      const slots = edit.slots ||= {};
      const first = available(lookup.species.values()).find(candidate => candidate.id !== row.id);
      if (target.hasAttribute('data-restore')) delete slots[slot];
      else if (target.hasAttribute('data-remove')) { if (base) slots[slot] = null; else delete slots[slot]; }
      else if (d.addBranch != null) slots[slot] = { kind: 4, to: first.id, value: 20, ...(first.pack && { pack: first.pack }) };
      else if (d.evo && value != null) {
        let branch = { ...(slots[slot] || base) };
        if (d.evo === 'kind') {
          const type = catalog.methods[value]?.[1];
          branch = { to: branch.to, pack: branch.pack, kind: value };
          if (type) branch.value = { level: 20, beauty: 170, item: 13, stone: 93, species: first.id, move: 33 }[type];
        } else branch[d.evo] = value;
        if (d.evo === 'to') branch.pack = lookup.species.get(value)?.pack;
        if (d.evo === 'value' && catalog.methods[branch.kind]?.[1] === 'species') branch.withPack = lookup.species.get(value)?.pack;
        slots[slot] = branch;
      }
      if (!Object.keys(slots).length) delete edit.slots;
    }
    if (!Object.keys(edit).some(key => key !== 'pack')) delete group[row.id];
    else if (row.pack) edit.pack = row.pack;
    changed();
    renderDetail();
  }
  return { list, detail, handle };
}
