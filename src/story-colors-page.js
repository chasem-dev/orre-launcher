import { createViewer } from './model-viewer.js';

// Texture indices match the original disc model. Keep the source pixels
// intact so moving the slider back to zero is lossless.
export async function editTrainerColors(page, id, name, current, commit) {
  const data = await window.colo.storyTrainerModel(id);
  if (!data?.model?.textures?.length) throw new Error('This model has no editable textures.');
  const dialog = document.createElement('dialog');
  dialog.className = 'se-dialog se-paint';
  dialog.setAttribute('aria-labelledby', 'se-paint-title');
  dialog.innerHTML = `<form>
    <h2 id="se-paint-title"></h2>
    <p class="helper">Drag to turn the model. Select a texture to change its hue. These colors apply to everyone using the same textures in this version.</p>
    <div class="se-paint-preview"><canvas aria-label="Trainer model"></canvas>
      <div class="se-paint-options" role="group" aria-label="Textures"></div></div>
    <div class="se-tool-row"><label for="se-hue">Hue</label><input id="se-hue" type="range" min="-180" max="180" value="0" step="1"><output>0°</output>
      <button class="subtle se-small" data-reset type="button">Reset</button></div>
    <div class="se-tool-row"><button class="subtle" data-cancel type="button">Cancel</button>
      <button class="subtle" data-clear type="button">Reset all colors</button><button type="submit">Apply colors</button></div></form>`;
  page.append(dialog);
  const el = s => dialog.querySelector(s), hues = { ...current };
  el('h2').textContent = name + ' · Battle colors';
  const slider = el('input'), options = el('.se-paint-options');
  let selected = 0, viewer;
  dialog.addEventListener('close', () => { viewer?.dispose(); dialog.remove(); }, { once: true });
  el('[data-cancel]').onclick = () => dialog.close();
  dialog.showModal();
  try {
    const textures = data.model.textures.slice(0, 256);
    const originals = textures.map(texture => new Uint8Array(texture.rgba));
    viewer = createViewer(el('.se-paint-preview > canvas'));
    viewer.setModel(data.model, data.clip);
    function show(k) {
      selected = k;
      slider.value = hues[k] || 0;
      el('output').textContent = slider.value + '°';
      [...options.children].forEach((button, i) => button.setAttribute('aria-pressed', i === k ? 'true' : 'false'));
    }
    function paint(k, degrees) {
      if (degrees) hues[k] = degrees; else delete hues[k];
      const { width, height } = textures[k], button = options.children[k];
      const rgba = degrees ? window.coloTextureHue.rotate(originals[k], degrees) : originals[k];
      viewer.setTexels(k, rgba);
      button.classList.toggle('changed', !!degrees);
      button.firstChild.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
    }
    for (const [k, texture] of textures.entries()) {
      const button = document.createElement('button'), canvas = document.createElement('canvas');
      canvas.width = texture.width;
      canvas.height = texture.height;
      button.type = 'button';
      button.title = `Texture ${k + 1} · ${texture.width} × ${texture.height}`;
      button.setAttribute('aria-label', button.title);
      button.onclick = () => show(k);
      button.append(canvas);
      options.append(button);
      paint(k, hues[k] || 0);
    }
    show(Number(Object.keys(hues).find(k => textures[k])) || 0);
    slider.oninput = () => {
      paint(selected, Number(slider.value));
      el('output').textContent = slider.value + '°';
    };
    el('[data-reset]').onclick = () => { paint(selected, 0); show(selected); };
    el('[data-clear]').onclick = () => {
      textures.forEach((_, k) => paint(k, 0));
      show(selected);
    };
    el('form').onsubmit = event => {
      event.preventDefault();
      dialog.close();
      commit(hues);
    };
  } catch (error) { dialog.close(); throw error; }
}
