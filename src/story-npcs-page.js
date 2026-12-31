import { createViewer } from './model-viewer.js';
import { shufflePeople } from './story-teams.mjs';

export function npcPage({ escape, editable, current, info, changed, renderList, renderDetail, rememberBatch, finishBatch, cast, paint }) {
  let gallery = 'field';
  let chosen, seed = '', motion, generation = 0;
  const viewers = [];
  function dispose() {
    generation++;
    for (const viewer of viewers.splice(0)) viewer.dispose();
  }
  function reset() {
    dispose();
    chosen = motion = null;
    gallery = 'field';
    seed = '';
  }
  function list(q) {
    const battle = gallery === 'battle', { npcs, trainers } = info();
    const choices = battle ? cast().map(([id, label]) => ({ id, label })) : npcs;
    const edits = (battle ? current()?.palettes : current()?.npcs) || {}, local = current()?.localModels || {};
    const tabs = [['field', 'Field'], ['battle', 'Battle trainers']];
    const switcher = `<div class="se-seg se-gallery" role="group" aria-label="Character models">${tabs.map(([key, label]) =>
      `<button type="button" data-cast-tab="${key}" aria-pressed="${gallery === key}" class="${gallery === key ? 'on' : ''}">${label}</button>`).join('')}</div>`;
    // A single model can represent several named trainers, any of whom can be searched.
    const matches = battle && q ? new Set(trainers.filter(t => `${t.className} ${t.name}`.toLowerCase().includes(q)).map(t => t.model)) : null;
    const rows = choices.filter(row => `${row.label} ${row.id}`.toLowerCase().includes(q) || matches?.has(row.id));
    if (!rows.some(row => row.id === chosen)) { chosen = rows[0]?.id; motion = null; }
    return switcher + (rows.map(row => `<button class="se-room${row.id === chosen ? ' selected' : ''}" type="button" data-npc="${row.id}">
      <span>${escape(row.label)}</span>${local[gallery + ':' + row.id] ? '<small>Local</small>' : edits[row.id] ? '<small>Edited</small>' : ''}</button>`).join('')
      || '<p class="pokedex-empty helper">No characters match.</p>');
  }
  function choose(id, tab = gallery) {
    gallery = tab;
    chosen = id;
    motion = null;
    renderList();
    renderDetail();
  }
  function appearance(id, label) {
    const models = info().imports || [];
    const selected = current()?.localModels?.[gallery + ':' + id];
    const custom = models.find(row => row.id === selected);
    const missing = selected && !custom;
    if (!models.length && !missing) return { html: '<p class="helper">To use your own character, import a model on the Customize page.</p>' };
    const options = models.map(row => `<option value="${escape(row.id)}"${row === custom ? ' selected' : ''}>${escape(row.label)}</option>`);
    const html = `<div class="se-tool-row se-appearance"><label>Appearance for ${escape(label)} <select data-local-model>
      <option value="">Disc model</option>${missing ? '<option disabled selected>Missing import</option>' : ''}${options.join('')}</select></label></div>
      <p class="helper">${missing ? 'Missing import. The disc model will play. ' : ''}This affects every use of this ${gallery === 'field' ? 'field' : 'battle'} model. Imported characters stay on this computer and are left out of exports.</p>`;
    return { html, custom };
  }
  function bindAppearance(root, id) {
    const menu = root.querySelector('[data-local-model]');
    if (!menu) return;
    menu.onchange = () => {
      const local = editable().localModels ||= {}, key = gallery + ':' + id;
      if (menu.value) local[key] = menu.value;
      else delete local[key];
      changed();
      renderDetail();
    };
  }
  async function load(figure, id, index, token) {
    const text = figure.querySelector('p');
    try {
      const data = await window.colo.storyNpcModel(id, index, figure.dataset.custom);
      if (generation !== token || !figure.isConnected) return;
      const viewer = createViewer(figure.querySelector('canvas'));
      viewers.push(viewer);
      viewer.setModel(data.model, data.clip);
      text.hidden = true;
    } catch (error) {
      if (generation === token) text.textContent = figure.dataset.custom ? error.message : 'Could not show this animation. Try another motion.';
    }
  }
  function draw(root) {
    dispose();
    for (const figure of root.querySelectorAll('figure')) {
      const text = figure.querySelector('p');
      text.hidden = false;
      text.textContent = 'Loading…';
      load(figure, Number(figure.dataset.actor), motion, generation);
    }
  }
  async function battleDetail(root) {
    const row = cast().find(([id]) => id === chosen);
    if (!row) { root.innerHTML = '<div class="se-empty">Choose a trainer to preview their battle model.</div>'; return; }
    const [id, label] = row, token = generation;
    const names = new Set(info().trainers.filter(t => t.model === id).map(t => t.name));
    const { html, custom } = appearance(id, label);
    const hues = custom ? {} : current()?.palettes?.[id] || {};
    root.innerHTML = `<div class="se-room-head"><div><small class="se-crumb">Battle trainer · Model ${id}</small>
      <h2>${escape(label)}</h2></div><button type="button" class="subtle" data-battle-paint ${custom ? "hidden" : ""}>Edit battle colors${Object.keys(hues).length ? ' · Edited' : ''}</button></div>
      <p class="helper se-intro">Choose a battle model on a trainer’s card in Places. Colors are shared by everyone using the model.</p>
      <article class="se-card se-npc"><div class="se-tool-row"><label>Preview <select data-motion disabled><option>Loading…</option></select></label></div>
      ${html}<div class="se-npc-models"><figure><canvas aria-label="${escape(custom?.label || label)}"></canvas><p class="helper">Loading…</p></figure></div>
      <p class="helper">Drag to turn the model. Some motions are still poses.</p></article>
      <details class="se-more"><summary>Trainers using this model on disc · ${names.size}</summary><p>${escape([...names].join(', '))}</p></details>`;
    bindAppearance(root, id);
    root.querySelector('[data-battle-paint]').onclick = () => paint(id, label);
    const select = root.querySelector('[data-motion]'), note = root.querySelector('figure p');
    try {
      const { model, clip, idle, selected } = await window.colo.storyTrainerModel(id, motion ?? -1, custom?.id);
      if (token !== generation || !note.isConnected) return;
      select.replaceChildren(...model.animations.flatMap((length, index) =>
        length || index === idle ? [new Option(`Motion ${index + 1}${index === idle ? ' · Idle' : ''}`, index)] : []));
      if (!select.length) select.add(new Option('Still pose'));
      select.disabled = select.length < 2;
      if (selected !== undefined) select.value = selected;
      select.onchange = () => { motion = Number(select.value); renderDetail(); };
      const viewer = createViewer(root.querySelector('canvas'));
      viewers.push(viewer);
      viewer.setModel(model, clip);
      for (const [index, hue] of Object.entries(hues)) {
        const texture = model.textures[index];
        if (texture) viewer.setTexels(Number(index), window.coloTextureHue.rotate(texture.rgba, hue));
      }
      note.hidden = true;
    } catch (error) {
      if (token === generation) note.textContent = custom ? error.message : 'Could not show this trainer motion.';
    }
  }
  function detail(root) {
    if (gallery === 'battle') { battleDetail(root); return; }
    const { npcs, game } = info(), edits = current()?.npcs || {};
    const original = npcs.find(row => row.id === chosen);
    if (!original) { root.innerHTML = '<div class="se-empty">Choose a character to see their field model.</div>'; return; }
    const group = npcs.filter(row => row.motions === original.motions && String(row.slots) === String(original.slots));
    const other = group.find(row => row.id === edits[chosen]) || original;
    const { html, custom } = appearance(other.id, other.label);
    const preview = (label, row, model) => `<figure data-actor="${row.id}"${model ? ` data-custom="${escape(model.id)}"` : ''}>
      <figcaption><small>${label}</small>${escape(model?.label || row.label)}</figcaption>
      <canvas aria-label="${escape(model?.label || row.label)}"></canvas><p class="helper">Loading…</p></figure>`;
    seed ||= crypto.getRandomValues(new Uint32Array(1))[0].toString(16).toUpperCase();
    const defaultMotion = game === 'xd' ? 3 : 1;
    if (!original.slots.includes(motion)) motion = original.slots.includes(defaultMotion) ? defaultMotion : original.slots[0];
    root.innerHTML = `<div class="se-room-head"><div><small class="se-crumb">NPCs · ${Object.keys(edits).length} changed</small>
      <h2>${escape(original.label)}</h2></div><button type="button" class="subtle" data-npc-reset ${original === other ? 'disabled' : ''}>Restore original</button></div>
      <p class="helper se-intro">A field model changes everywhere it appears. This leaves battles, the player, dialogue and story events alone. Choices use the same animation slots as the original. Gestures may differ in scripted scenes.</p>
      <article class="se-card se-npc"><div class="se-tool-row"><label>Use in the field
        <select data-npc-target ${group.length < 2 ? 'disabled' : ''}>${group.map(row => `<option value="${row.id}"${row === other ? ' selected' : ''}>${escape(row.label)}${row === original ? ' (original)' : ''}</option>`).join('')}</select></label>
        <label>Preview <select data-motion>${original.slots.map(i => `<option value="${i}"${i === motion ? ' selected' : ''}>Motion ${i + 1}</option>`).join('')}</select></label></div>
        ${html}<div class="se-npc-models">${original === other && !custom ? '' : preview('On disc', original)}${preview('In your story', other, custom)}</div>
        <p class="helper">${group.length > 1 ? 'Drag a model to turn it. Some motions are still poses.' : 'No other character has these animation slots.'}</p></article>
      <article class="se-card se-npc"><div class="se-tool-row"><label>Seed <input type="text" maxlength="40" data-npc-seed value="${escape(seed)}"></label>
        <button type="button" class="subtle" data-npc-clear ${Object.keys(edits).length ? '' : 'disabled'}>Restore field swaps</button>
        <button type="button" data-npc-shuffle>Shuffle NPCs</button></div>
        <p class="helper">Shuffle all compatible field models, including characters outside this search. Undo batch restores the previous models.</p></article>`;
    bindAppearance(root, other.id);
    const apply = id => {
      const models = editable().npcs ||= {};
      if (id === chosen) delete models[chosen];
      else models[chosen] = id;
      changed();
      renderDetail();
    };
    root.querySelector('[data-npc-reset]').onclick = () => apply(chosen);
    root.querySelector('[data-npc-target]').onchange = e => apply(Number(e.target.value));
    // A disposed viewer releases its WebGL context. Render fresh canvases
    // before starting the selected animation.
    root.querySelector('[data-motion]').onchange = e => { motion = Number(e.target.value); renderDetail(); };
    root.querySelector('[data-npc-seed]').oninput = e => { seed = e.target.value; };
    const changeAll = models => { rememberBatch(); editable().npcs = models; finishBatch(); };
    root.querySelector('[data-npc-clear]').onclick = () => changeAll({});
    root.querySelector('[data-npc-shuffle]').onclick = () => {
      if (!seed.trim()) { root.querySelector('[data-npc-seed]').focus(); return; }
      changeAll(shufflePeople(npcs, seed));
    };
    draw(root);
  }
  return { list, detail, choose, dispose, reset };
}
