// The editor previews a batch's scope before changing anything. Dismissing the
// dialog leaves the version (and the list of versions) completely untouched.
export function chooseBatch({ escape, area, room, areas, name, targets, types, difficulty, apply }) {
  const dialog = document.createElement('dialog');
  const random = !targets;
  const byArea = new Map();
  for (const target of targets || []) {
    const label = target.area.name + ' › ' + target.room.name;
    byArea.set(label, (byArea.get(label) || 0) + 1);
  }
  const check = (key, label, on) => `<label class="se-check"><input type="checkbox" name="${key}"${on ? ' checked' : ''}> ${escape(label)}</label>`;
  dialog.className = 'se-dialog';
  dialog.innerHTML = `<form>
    <small class="se-crumb">${random ? 'Randomize trainers' : 'Apply to rematches'}</small>
    <h2>${escape(random ? area.name : name)}</h2>
    ${random ? `<fieldset><legend>Where to change teams</legend>
      <label class="se-check"><input name="scope" type="radio" value="room" checked> Only ${escape(room.name)}</label>
      <label class="se-check"><input name="scope" type="radio" value="area"> All of ${escape(area.name)}</label>
      <label class="se-check"><input name="scope" type="radio" value="all"> All areas</label>
      <label class="se-check"><input name="scope" type="radio" value="selected"> Selected areas</label>
      <div class="se-scope">${areas.map(each => `<label class="se-check">
        <input name="areas" value="${escape(each.key)}" type="checkbox"${area === each ? ' checked' : ''}>${escape(each.name)}</label>`).join('')}</div>
      </fieldset>
      <label>Change <select name="change">
        <option value="teams">Teams only</option><option value="models">Battle models only</option>
        <option value="both">Teams and battle models</option></select></label>
      <div class="se-tool-row"><label>Type <select name="type"><option value="">Any type</option>${types.map(type => `<option>${escape(type)}</option>`).join('')}</select></label>
      <label>Seed <input type="text" name="seed" required maxlength="40" value="${crypto.getRandomValues(new Uint32Array(1))[0].toString(16).toUpperCase()}"></label></div>
      ${check('similar', 'Prefer similar base stat totals', true)}
      ${check('size', 'Random team size (1–6, keeping every Shadow slot)', false)}
      <label>Held items <select name="held">
        <option value="keep">Keep current items</option>
        <option value="ordinary">Roll for ordinary Pokémon</option>
        <option value="all">Roll for all, including Shadows</option>
      </select></label>
      <p class="helper se-held-help" hidden>Replaces held items. Each 10 levels gives a 5% chance, plus 15% for Shadows. Favors species items, matching Mega Stones, Z-Crystals and ability combinations. A Shadow changes wherever it appears.</p>`
      : `<p>Copy to ${targets.length} other ${targets.length === 1 ? 'battle' : 'battles'} with this trainer’s name, including the teams after a snag.</p>
        <div class="se-scope">${[...byArea].map(([place, n]) => `<small>${escape(place)} · ${n}</small>`).join('')}</div>`}
    <fieldset><legend>How to build each team</legend>
      <label>Levels <select name="increase">
        <option value="keep"${random ? ' selected' : ''}>Keep ${random ? 'current' : 'copied'} levels</option>
        ${[0, 10, 20, 30, 50].map(n => `<option value="${n}"${!random && n === difficulty.levels ? ' selected' : ''}>Original battle${n ? ' +' + n + '%' : ''}</option>`).join('')}</select></label>
      ${check('evolve', 'Evolve at each level', difficulty.evolve)}
      <label>Moves <select name="moves">${random ? '' : '<option value="keep">Keep copied moves</option>'}
      <option value="level">Level-up moves</option>
      <option value="competitive"${difficulty.sets ? ' selected' : ''}>Competitive when available</option></select></label>
    </fieldset>
    <p class="helper">Changes are saved in this version. Existing Shadow slots stay in place. Levels use each battle’s original team, independent of a player’s party.</p>
    <div class="se-tool-row"><button type="button" class="subtle" data-cancel>Cancel</button><button type="submit">${random ? 'Randomize teams' : 'Apply to all battles'}</button></div></form>`;
  document.getElementById('page-story').append(dialog);
  if (random) {
    const change = dialog.querySelector('[name=change]');
    const held = dialog.querySelector('[name=held]');
    held.onchange = () => { dialog.querySelector('.se-held-help').hidden = held.disabled || held.value === 'keep'; };
    change.onchange = () => {
      for (const field of dialog.querySelectorAll('[name=type],[name=similar],[name=increase],[name=moves],[name=evolve],[name=size],[name=held]')) field.disabled = change.value === 'models';
      held.onchange();
      dialog.querySelector('[type=submit]').textContent = change.value === 'models' ? 'Shuffle models' : change.value === 'both' ? 'Shuffle both' : 'Randomize teams';
    };
  }
  dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.querySelector('form').onsubmit = event => {
    event.preventDefault();
    const data = new FormData(event.target), choice = Object.fromEntries(data.entries());
    if (choice.scope === 'selected' && !data.has('areas')) {
      dialog.querySelector('[name="areas"]').focus();
      return;
    }
    dialog.close();
    apply({ ...choice, areas: data.getAll('areas') });
  };
  dialog.showModal();
}

export function speciesBrowser({ escape, sprite, go, renderList, renderDetail }) {
  let selected = null, type = '', order = 'battles', rows;
  function list(lookup, q, counts) {
    rows = counts;
    const types = [...new Set([...lookup.species.values()].flatMap(each => each.types || []))].sort();
    if (!types.includes(type)) type = '';
    const entries = [...lookup.species.values()].filter(each => (each.available !== false || rows.bySpecies.has(each.id))
      && (!type || each.types?.includes(type)) && (each.name + ' ' + each.types?.join(' ')).toLowerCase().includes(q));
    const count = ({ id }) => rows.bySpecies.get(id);
    const value = each => order === 'battles' ? count(each)?.battles || 0 : order === 'shadows' ? count(each)?.shadows.size || 0 : 0;
    entries.sort((a, b) => value(b) - value(a) || (order === 'type' ? String(a.types?.[0]).localeCompare(String(b.types?.[0])) : 0) || a.name.localeCompare(b.name));
    if (!entries.some(each => each.id === selected)) selected = entries[0]?.id;
    const options = (values, active) => values.map(([key, text]) => `<option value="${escape(key)}"${active === key ? ' selected' : ''}>${escape(text)}</option>`).join('');
    return `<div class="se-tool-row se-species-filter"><select data-count-filter="type" aria-label="Filter by type">${options([['', 'All types'], ...types.map(t => [t, t])], type)}</select>
      <select data-count-filter="order" aria-label="Sort species">${options([['battles', 'Most battles'], ['shadows', 'Most Shadows'], ['type', 'Type'], ['name', 'Name']], order)}</select></div>
      <p class="se-list-label">${entries.filter(count).length} of ${entries.length} species appear</p>
      ${entries.map(each => `<button type="button" data-count-id="${each.id}" class="pokedex-entry se-entry${selected === each.id ? ' selected' : ''}">
        ${sprite(each.id)}<span class="pokedex-entry-label"><span>${escape(each.name)}</span>
        <small>${escape(each.types?.join(' / '))} · ${count(each)?.battles || 0} battles · ${count(each)?.shadows.size || 0} Shadow</small></span>
      </button>`).join('')}`;
  }
  function detail(lookup) {
    const each = lookup.species.get(selected), row = rows?.bySpecies.get(selected);
    if (!each) return '<div class="se-empty">No Pokémon match.</div>';
    return `<div class="se-room-head"><div><small class="se-crumb">${rows.bySpecies.size} species · ${rows.battles} battles · ${rows.shadows} Shadow Pokémon</small>
      <h2>${escape(each.name)}</h2></div>${sprite(each.id, ' big')}</div>
      <p class="helper se-intro">${escape(each.types?.join(' / '))} · ${row?.battles || 0} battles · ${row?.shadows.size || 0} Shadow Pokémon. A battle before and after a snag counts once.</p>
      <div class="se-cards">${[...(row?.places || [])].map(({ card, area, room }) =>
        `<button type="button" class="se-card se-occurrence" data-goto="${escape(room.key)}" data-goto-card="${escape(card.key)}">
        <b>${escape(card.name)}</b><small>${escape(area.name)} › ${escape(room.name)}</small></button>`).join('') || '<p>This Pokémon does not appear in a trainer’s team.</p>'}</div>`;
  }
  function handle(input) {
    if (input.dataset.countId) selected = Number(input.dataset.countId);
    else if (input.dataset.countFilter === 'type') type = input.value;
    else if (input.dataset.countFilter === 'order') order = input.value;
    else return;
    renderList();
    renderDetail();
  }
  return { list, detail, handle };
}
