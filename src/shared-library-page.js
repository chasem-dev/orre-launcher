// Browse or publish a copy. The caller imports a chosen post using the
// normal pack or story importer, including all validation and size limits.
const escape = text => String(text ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function openLibrary(page, { kind, source, title, game }) {
  const dialog = document.createElement('dialog'), packs = kind === 'pack';
  dialog.className = 'se-dialog se-library';
  dialog.setAttribute('aria-labelledby', 'shared-title');
  dialog.innerHTML = `<div class="se-tool-row"><h2 id="shared-title">Shared ${packs ? 'packs' : 'stories'}</h2>
      <button type="button" class="subtle" data-action="close">Close</button></div>
    <p class="helper">Choose a synced folder or network share with your group. Anyone with access can browse copies published there. You decide what to share.</p>
    <div class="se-tool-row"><span class="shared-path"></span>
      <button type="button" class="subtle se-small" data-action="choose">Choose folder</button>
      <button type="button" class="subtle se-small" data-action="forget" hidden>Disconnect</button></div>
    <p class="shared-note" role="status"></p>
    <div class="shared-body" hidden>
      <div class="se-tool-row"><input type="search" aria-label="Search library" class="pokedex-search" placeholder="Find a ${packs ? 'pack' : 'story'}">
        <select aria-label="Sort library"><option value="recent">Newest</option><option value="stars">Top rated</option></select>
        <button type="button" class="subtle" data-action="list">Refresh</button>
        ${source ? '<button type="button" data-action="share">Share a copy</button>' : ''}</div>
      <form hidden>
        <strong>Share “${escape(title)}”</strong>
        <label>Title<input type="text" name="title" maxlength="80" required value="${escape(title)}"></label>
        <label>Description<textarea name="description" rows="3" maxlength="500" placeholder="What makes this ${packs ? 'pack' : 'story'} different?" required></textarea></label>
        <p class="helper">${packs ? 'Includes the pack definitions and any models, sprites and cries you added. Only publish files you can distribute.' :
    'Includes your edits and version rules. Your save and installed packs stay on this computer.'}</p>
        <div class="se-tool-row"><button type="button" class="subtle" data-action="cancel">Cancel</button><button type="submit">Publish copy</button></div>
      </form>
      <div class="shared-list"></div>
    </div>`;
  page.append(dialog);
  const el = selector => dialog.querySelector(selector);
  const list = el('.shared-list'), form = el('form'), search = el('[type=search]'), sort = el('select');
  let state, chosen, pending = false;
  function show(note = '', error = false) {
    el('.shared-note').textContent = note;
    el('.shared-note').classList.toggle('error', error);
  }
  function render() {
    if (!state) return;
    el('.shared-path').textContent = state.root || 'No folder connected';
    el('[data-action=forget]').hidden = !state.root;
    el('.shared-body').hidden = !state.root;
    const query = search.value.toLowerCase().trim();
    const rows = state.entries.filter(row => [row.title, row.description, row.game].join(' ').toLowerCase().includes(query));
    if (sort.value === 'stars') rows.sort((a, b) => b.rating - a.rating || b.votes - a.votes);
    list.innerHTML = rows.map(row => {
      const available = !row.game || row.game === game;
      const label = row.game === 'colosseum' ? 'Colosseum' : row.game === 'xd' ? 'XD' : 'Pokémon pack';
      const votes = row.votes ? `★ ${row.rating.toFixed(1)} · ${row.votes} ${row.votes === 1 ? 'rating' : 'ratings'}` : 'Unrated';
      return `<article data-post="${row.id}">
        <small>${label} · ${new Date(row.date).toLocaleDateString()} · ${votes}</small>
        <h3>${escape(row.title)}</h3><p>${escape(row.description)}</p>
        <div class="se-tool-row"><div class="shared-votes" role="group" aria-label="Rate ${escape(row.title)}">
          <span>Your rating</span>${[1, 2, 3, 4, 5].map(value => `<button type="button" aria-label="${value} stars" aria-pressed="${value === row.mine}" class="${value <= row.mine ? 'rated' : ''}" data-vote="${value}">★</button>`).join('')}</div>
          <button class="subtle se-small" type="button" data-action="import"${available ? '' : ' disabled'}>${!available ? 'Switch to ' + label : packs ? 'Install pack' : 'Import version'}</button></div>
      </article>`;
    }).join('') || `<p class="helper">${query ? 'No matches.' : 'This folder has no shared ' + (packs ? 'packs' : 'stories') + ' yet.'}</p>`;
  }
  async function run(action, input = {}) {
    if (pending) return;
    pending = true;
    el('.shared-body').inert = true;
    show('Reading the library…');
    try {
      state = await window.colo.sharedLibrary(action, { kind, source, game, ...input });
      if (action === 'publish' || action === 'choose' || action === 'forget') {
        form.hidden = true;
        search.value = '';
        sort.value = 'recent';
        list.scrollTop = 0;
      }
      render();
      show(action === 'rate' ? 'Rating saved.' : state.published ? 'Published a copy to your shared folder.' : '');
    } catch (error) {
      show(error.message.replace(/^Error invoking remote method .*?: Error: /, ''), true);
      el('[data-action=forget]').hidden = false;
    } finally {
      el('.shared-body').inert = false;
      pending = false;
    }
  }
  dialog.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const { action, vote } = button.dataset, id = button.closest('[data-post]')?.dataset.post;
    if (action === 'close') dialog.close();
    else if (pending) return;
    else if (action === 'share') { form.hidden = false; form.elements.namedItem('description').focus(); }
    else if (action === 'cancel') form.hidden = true;
    else if (action === 'import') { chosen = id; dialog.close(); }
    else if (vote) run('rate', { id, rating: Number(vote) });
    else if (action) run(action);
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    run('publish', Object.fromEntries(new FormData(form)));
  });
  search.addEventListener('input', render);
  sort.addEventListener('change', render);
  const done = new Promise(resolve => dialog.addEventListener('close', () => { dialog.remove(); resolve(chosen); }, { once: true }));
  dialog.showModal();
  run('list');
  return done;
}
