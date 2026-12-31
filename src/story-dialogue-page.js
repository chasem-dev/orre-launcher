// Keep the field archive out of the initial page load. A draft only becomes
// part of the version when every numbered control still has its place.
export function dialoguePage({ escape, message, current, editable, changed, redraw }) {
  let loading, rows, error, selected, generation = 0;
  let area = '', edited = false, limit = 100;
  function reset() {
    generation++;
    loading = rows = error = selected = null;
    area = '';
    edited = false;
    limit = 100;
  }
  function read() {
    if (rows || loading || error) return;
    const request = generation;
    loading = window.colo.storyDialogue().then(data => {
      if (request === generation) rows = data;
    }).catch(reason => {
      if (request === generation) error = message(reason);
    }).finally(() => {
      if (request === generation) { loading = null; redraw(); }
    });
  }

  function list(q) {
    read();
    if (!rows) return `<p class="helper pokedex-empty">${escape(error || 'Reading field dialogue…')}</p>`;
    const changes = current()?.dialogue || {};
    const matches = rows.filter(row => (!area || row.area === area) && (!edited || changes[row.id]) &&
      (!q || `${row.area} ${row.id} ${row.text} ${changes[row.id] || ''}`.toLowerCase().replace(/\s+/g, ' ').includes(q)));
    if (!selected) selected = matches[0];
    const areas = [...new Set(rows.map(row => row.area))].sort();
    return `<div class="se-lines-filter">
        <select aria-label="Field archive" data-line-filter="area"><option value="">All areas</option>${areas.map(value =>
          `<option value="${escape(value)}"${value === area ? ' selected' : ''}>${escape(value)}</option>`).join('')}</select>
        <label><input type="checkbox" data-line-filter="edited"${edited ? ' checked' : ''}> Edited</label></div>
      <p class="se-list-label">${matches.length.toLocaleString()} messages</p>` +
      matches.slice(0, limit).map(row => `<button type="button" class="pokedex-entry se-entry se-line${row === selected ? ' selected' : ''}" data-line="${row.id}">
        <span class="pokedex-entry-label"><b>${escape(row.area)} · ${row.id}${changes[row.id] ? '<i class="se-dot" title="Edited"></i>' : ''}</b>
        <small>${escape(changes[row.id] || row.text)}</small></span></button>`).join('') +
      (matches.length > limit ? '<button type="button" class="subtle" data-line-more>Show more messages</button>' : '');
  }

  function detail() {
    if (!selected) return `<div class="se-empty"><p>${escape(error || (rows ? 'Select a message to edit.' : 'Reading field dialogue from your disc…'))}</p></div>`;
    const { area, id, text, controls } = selected;
    const value = current()?.dialogue?.[id];
    return `<div class="se-dialogue"><small class="se-crumb">Field dialogue · ${escape(area)}</small>
      <h2>Message ${id}</h2>
      <p class="helper">Search for a phrase in the scene or choose its area. Different story stages can use different messages.</p>
      <article class="se-card"><span class="se-label">On your disc</span>
        <p class="se-original">${escape(text)}</p>
        <label class="se-label" for="se-dialogue-edit">In this version</label>
        <textarea class="pokedex-search" id="se-dialogue-edit" maxlength="700" rows="7" spellcheck="true">${escape(value || text)}</textarea>
        ${controls.length ? '<p class="helper">Keep each numbered marker in order. The game fills in names, colors and page breaks.</p>' : ''}
        <div class="se-tool-row"><button type="button" class="subtle se-small" data-line-reset>Restore original</button>
          <span class="helper" role="status" data-line-note>${value ? 'Edited' : 'Original message'}</span></div>
      </article><p class="helper">Short lines fit best. This version takes priority over translations for edited messages.</p></div>`;
  }

  function handle(target, search = false) {
    if (search) { limit = 100; selected = null; }
    else if (target.hasAttribute('data-line-filter')) {
      if (target.dataset.lineFilter === 'area') area = target.value;
      else edited = target.checked;
      limit = 100;
      selected = null;
    } else if (target.closest('[data-line-more]')) limit += 100;
    else if (target.closest('[data-line]')) selected = rows.find(row => row.id === Number(target.closest('[data-line]').dataset.line));
    else if (target.hasAttribute('data-line-reset')) {
      if (current()?.dialogue?.[selected.id]) { delete current().dialogue[selected.id]; changed(); }
    } else return;
    redraw();
  }

  function input(target) {
    if (target.id !== 'se-dialogue-edit' || !selected) return;
    const note = document.querySelector('[data-line-note]');
    const text = target.value.trim(), tokens = text.match(/\[\d+\]/g) || [];
    const invalid = /[\x00-\x09\x0b-\x1f\\{}]/.test(text) || !text ? 'Enter text without braces, tabs or backslashes.'
      : tokens.length !== selected.controls.length || tokens.some((token, i) => token !== `[${i + 1}]`) ? 'Keep the numbered markers in order.' : '';
    target.setAttribute('aria-invalid', String(Boolean(invalid)));
    if (invalid) { note.textContent = `Unsaved · ${invalid}`; return; }
    const version = editable(), edits = version.dialogue ||= {};
    if (text === selected.text.trim()) delete edits[selected.id];
    else edits[selected.id] = text;
    note.textContent = edits[selected.id] ? 'Edited' : 'Original message';
    changed();
  }
  return { list, detail, handle, input, reset };
}
