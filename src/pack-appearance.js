'use strict';

const fs = require('node:fs');
const { parseModel } = require('./hsd-model');
const { writePkx, encodeRgba8 } = require('./hero-bake');
const { png } = require('./pokedex');
const { rotate } = require('./texture-hue');

function appearance(spec) {
  const hue = (value, name) => {
    if (!Number.isInteger(value) || value < -180 || value > 180) throw new Error(`${name} must be between −180 and 180 degrees.`);
    return value;
  };
  const normal = hue(spec.hue ?? 0, 'hue'), shiny = hue(spec.shinyHue ?? normal, 'shinyHue');
  const lighting = spec.lighting ?? 'model';
  if (!['model', 'lit', 'unlit'].includes(lighting)) throw new Error('Choose model, lit or unlit lighting.');
  return { normal, shiny, lighting };
}

function modelBytes(pkx, degrees, lighting) {
  if (!degrees && lighting === 'model') return pkx;
  const copy = Buffer.from(pkx), offsets = new Set();
  const { textures } = parseModel(pkx, { animated: true, materialOffsets: offsets });
  if (lighting !== 'model') for (const offset of offsets) {
    // The PKX header is 0x40, the DAT header 0x20. Toggle only RENDER_LIT.
    const at = 0x40 + 0x20 + offset + 4, mode = copy.readUInt32BE(at);
    copy.writeUInt32BE((lighting === 'lit' ? mode | 4 : mode & ~4) >>> 0, at);
  }
  if (!degrees) return copy;
  const images = new Map();
  for (const { rgba, width, height, disc } of textures) {
    if (!disc || images.has(disc.image)) continue;
    images.set(disc.image, { image: disc.image, also: disc.also || [], width, height, data: encodeRgba8(rotate(rgba, degrees), width, height) });
  }
  if (!images.size) throw new Error('This model has no editable textures.');
  const result = writePkx(copy, [...images.values()]);
  if (result.length > 8 << 20) throw new Error('The recolored model exceeds 8 MiB. Use smaller textures.');
  return result;
}

const bytes = data => typeof data === 'string' ? fs.readFileSync(data) : data;

function fromBase(base, discLooks) {
  if (!base.looks) return discLooks?.(base.national) || {};
  const { assets = {}, images = {} } = base.looks;
  return { model: assets.model, modelShiny: assets.modelShiny, ...images };
}

function spriteBytes(file, hue, decodePng) {
  if (!hue) return bytes(file);
  const { width, height, rgba } = decodePng(bytes(file));
  return png(width, height, rotate(rgba, hue));
}

function apply(files, spec, base, { discLooks, preview = false, decodePng }) {
  const { normal, shiny, lighting } = appearance(spec);
  if (!normal && !shiny && lighting === 'model') return;
  const inherited = fromBase(base, discLooks);
  for (const key of ['model', 'body', 'face']) {
    const rare = key + 'Shiny', model = key === 'model';
    if (!model && !normal && !shiny) continue;
    const original = files[key] || inherited[key];
    if (!original) continue;
    const shinyOriginal = files[rare] || (!files[key] && inherited[rare]) || (normal !== shiny && original);
    const paint = (file, hue) => {
      if (model) return preview ? file : modelBytes(bytes(file), hue, lighting);
      return spriteBytes(file, hue, decodePng);
    };
    files[key] = paint(original, normal);
    if (shinyOriginal) files[rare] = paint(shinyOriginal, shiny);
  }
}

module.exports = { appearance, apply, rotate, spriteBytes, modelBytes, fromBase };
