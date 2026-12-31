import { extraPlan } from './story-teams.mjs';

function choose(title, fields, commit) {
  const dialog = document.createElement('dialog');
  dialog.className = 'se-dialog';
  dialog.innerHTML = `<form><small class="se-crumb">Shadow Pokémon</small><h2>${title}</h2>
    ${fields}<div class="se-tool-row"><button type="button" class="subtle" data-cancel>Cancel</button>
    <button type="submit">Apply</button></div></form>`;
  document.getElementById('page-story').append(dialog);
  const form = dialog.querySelector('form');
  form.querySelector('[data-cancel]').onclick = () => dialog.close();
  form.onsubmit = event => {
    event.preventDefault();
    dialog.close();
    commit(form.elements);
  };
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();
  return form;
}

export function planShadows({ escape, candidates, species, growth, reserved, limit, apply }) {
  let plan;
  const form = choose('Place extra Shadows', `
    <p class="helper">Turn one existing Pokémon per trainer into a Shadow. Only first story encounters after the first snag are considered. Existing Shadows, later rematches and spectator battles are skipped.</p>
    <div class="se-tool-row">
      <label>Up to <input type="number" name="amount" min="1" max="${limit}" required value="${Math.min(limit, 12)}"></label>
      <label>Seed <input type="text" name="seed" required maxlength="40" value="${crypto.getRandomValues(new Uint32Array(1))[0].toString(16).toUpperCase()}"></label>
    </div>
    <label>Duplicates <select name="avoid">
      <option value="family">Avoid shared evolution families</option>
      <option value="species">Avoid the same species</option>
      <option value="none">Allow duplicates</option>
    </select></label>
    <small data-total aria-live="polite"></small><div class="se-scope" data-plan></div>
    <p class="helper">Checks this version’s teams, including its other Shadows. Use a new save to meet every opponent. Difficulty and a run’s own randomizer can change other encounters.</p>`,
    () => { if (plan.length) apply(plan); });
  function update() {
    const { amount, seed, avoid } = form.elements;
    const count = Math.max(0, Math.min(limit, Math.floor(Number(amount.value))));
    plan = extraPlan({ candidates, species, growth, reserved, count, seed: seed.value, avoid: avoid.value });
    form.querySelector('[data-total]').textContent = `${plan.length} of ${count} placements · ${limit} slots free`;
    form.querySelector('[data-plan]').innerHTML = plan.map(({ trainer, area, member }) =>
      `<small>${escape(area)} · ${escape(trainer.name)} · <b>${escape(species.get(member.species).name)}</b> Lv ${member.level}</small>`).join('') || 'No eligible opponents left.';
    form.querySelector('[type=submit]').disabled = !plan.length;
  }
  form.oninput = update;
  update();
}

export function swapShadows({ escape, entries, name, apply }) {
  choose('Swap Shadow Pokémon', `<label>Swap ${escape(name)} with
    <select name="other">${entries.map(({ id, description }) => `<option value="${id}">${escape(description)}</option>`).join('')}</select>
    </label><p class="helper">Both Pokémon keep their moves and held items. Levels, Shadow moves, gauges and catch rates stay with each encounter. This affects every battle that uses either slot. Snag progress stays with the slot.</p>`,
    fields => apply(Number(fields.other.value)));
}
