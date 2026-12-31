// A version contains only the choices its author actually made. An imported
// version never inherits the author's local decision to accept recommendations.
export function storyPolicy({ escape, editable, current, changed, renderDetail, preview }) {
  let group = 'Adventure';
  const modeOf = key => current()?.rules?.[key]?.mode || '';
  const modes = [['', 'Player choice'], ['recommended', 'Recommended'], ['required', 'Required']];
  const count = rows => rows.filter(({ key }) => modeOf(key)).length;
  const matches = (catalog, q) => catalog.filter(row => (row.label + ' ' + row.group).toLowerCase().includes(q));
  function list(catalog, q) {
    const rows = matches(catalog, q), groups = [...new Set(rows.map(row => row.group))];
    if (groups.length && !groups.includes(group)) group = groups[0];
    return groups.map(name => {
      const fields = rows.filter(row => row.group === name);
      return `<button class="se-room${name === group ? ' selected' : ''}" type="button" data-rule-group="${escape(name)}">
        <span>${escape(name)}</span><small>${count(fields)} / ${fields.length}</small></button>`;
    }).join('') || '<p class="pokedex-empty helper">No rules match.</p>';
  }
  function detail(catalog, q) {
    const version = current(), rules = version?.rules || {}, rows = matches(catalog, q).filter(row => row.group === group);
    const total = Object.values(rules), required = total.filter(rule => rule.mode === 'required').length;
    const recommended = total.length - required;
    return `<div class="se-room-head"><div><small class="se-crumb">Story rules · ${required} required · ${recommended} recommended</small>
      <h2>${escape(group)}</h2></div><div class="se-tool-row">
      <button type="button" class="subtle" data-policy="copy" title="Recommend your current settings for the visible player choices">Use my settings</button>
      <button type="button" class="subtle" data-policy="reset" ${count(rows) ? '' : 'disabled'}>Reset section</button></div></div>
      <p class="helper se-intro">Required rules apply during solo play with this version. Players may accept recommendations or keep their own settings. Player choices stay out of the shared file. Your Settings page stays the same.</p>
      ${recommended ? `<label class="switch se-policy-use"><span><strong>Use the ${recommended} recommended ${recommended === 1 ? 'rule' : 'rules'}</strong>
        <small>Only on this device, for this version</small></span><input type="checkbox" data-policy-use ${version.useRecommendations ? 'checked' : ''}><i></i></label>` : ''}
      ${group === 'Battle rules' ? '<p class="helper se-intro">The Original preset cannot run later battle mechanics such as Mega Evolution and Z-Moves. Select Generation 4 or later for those rules.</p>' : ''}
      ${group === 'Randomizer' ? '<p class="helper se-intro">The randomizer and seed apply to new games. A save keeps its original run.</p>' : ''}
      <div class="se-rule-list">${rows.map(({ label, key, value, options }) => {
        const choice = rules[key]?.value ?? value;
        const field = options === 'seed'
          ? `<input data-rule-value type="text" aria-label="Seed" placeholder="Random" maxlength="8" pattern="[0-9A-Fa-f]{1,8}" value="${escape(choice)}">`
          : `<select data-rule-value aria-label="${escape(label)}">${options.map(([v, text], i) => `<option value="${i}"${v === choice ? ' selected' : ''}>${escape(text)}</option>`).join('')}</select>`;
        return `<div class="se-rule" data-rule="${escape(key)}" data-mode="${modeOf(key)}"><b>${escape(label)}</b>${field}
          <select data-rule-mode aria-label="How to apply ${escape(label)}">${modes.map(([mode, text]) =>
            `<option value="${mode}"${modeOf(key) === mode ? ' selected' : ''}>${text}</option>`).join('')}</select></div>`;
      }).join('') || '<p class="helper">No rules match.</p>'}</div>`;
  }
  function update() {
    changed();
    renderDetail();
    preview();
  }
  function handleChange(input, catalog) {
    if (input.matches('[data-policy-use]')) { editable().useRecommendations = input.checked; update(); return; }
    const row = input.closest('[data-rule]');
    if (!row) return;
    const { key, options } = catalog.find(field => field.key === row.dataset.rule);
    const field = row.querySelector('[data-rule-value]');
    const value = options === 'seed' ? field.value.trim().toUpperCase() : options[Number(field.value)][0];
    let mode = row.querySelector('[data-rule-mode]').value;
    if (input === field && !mode) mode = 'recommended';
    if (mode && options === 'seed' && !/^[0-9A-F]{1,8}$/.test(value)) {
      field.setCustomValidity('Enter 1 to 8 hexadecimal digits, or select Player choice.');
      field.reportValidity();
      field.oninput = () => field.setCustomValidity('');
      return;
    }
    const version = editable();
    if (!version.rules) { version.rules = {}; version.useRecommendations = true; }
    if (!mode) delete version.rules[key];
    else version.rules[key] = { mode, value };
    update();
    document.querySelector(`[data-rule="${key}"] [${input === field ? 'data-rule-value' : 'data-rule-mode'}]`)?.focus({ preventScroll: true });
  }
  function click(target, catalog, q) {
    if (target.dataset.ruleGroup) { group = target.dataset.ruleGroup; return; }
    const action = target.dataset.policy;
    if (!action) return;
    const rows = matches(catalog, q).filter(row => row.group === group);
    if (action === 'reset' && !confirm(`Return all visible ${group} rules to player choice?`)) return;
    const version = editable();
    if (!version.rules) { version.rules = {}; version.useRecommendations = true; }
    for (const { key, value } of rows) {
      if (action === 'reset') delete version.rules[key];
      else if (value !== '') version.rules[key] ||= { mode: 'recommended', value };
    }
    update();
  }
  return { list, detail, click, handleChange };
}
