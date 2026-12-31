'use strict';

// Field messages, read only on demand. A story file carries the author's new
// text. The game-specific controls are recovered from this player's disc.
const fs = require('node:fs');
const path = require('node:path');
const { isMainThread, parentPort, workerData } = require('node:worker_threads');
const { Disc } = require('./disc');
const { groups, readText } = require('./hero-pronouns');

const MAX_LINES = 4000;
const MAX_LENGTH = 700;
const codes = /\{[0-9a-f]{2}(?::[0-9a-f]{2})?\}/gi;
const token = n => `[${n}]`;
const clean = text => typeof text === 'string' && text.length <= MAX_LENGTH && !/[\x00-\x09\x0b-\x1f\\{}]/.test(text) ? text.trim() : '';

function fieldLines(rom, game) {
  const disc = new Disc(rom);
  const lines = new Map();
  try {
    const names = [...disc.files.keys()].filter(name => /^[a-z]\d[\w-]*\.fsys$/i.test(name)).map(name => name.slice(0, -5));
    if (game === 'xd') names.push('main.dol');
    for (const area of names) for (const data of groups(disc, area)) {
      if (data.length < 16 || data.readUInt16BE(0) || data.toString('ascii', 6, 8) !== 'US' || data[3] > 1) continue;
      const count = data.readUInt16BE(4);
      if (16 + count * 8 > data.length) continue;
      for (let i = 0; i < count; i++) {
        const at = 16 + i * 8, id = data.readUInt32BE(at), start = data.readUInt32BE(at + 4);
        if (!id || id > 0xfffff || start < 16 + count * 8 || start >= data.length || lines.has(id)) continue;
        let source;
        try { source = readText(data, start); } catch { continue; }
        const controls = [];
        const text = source.replace(codes, code => token(controls.push(code)));
        if (!clean(text) || !/[a-z]{2}/i.test(text) || text.length < 5 || (area === 'main.dol' && text.length < 65)) continue;
        lines.set(id, { id, area, font: data[3], text, controls });
      }
    }
    return [...lines.values()];
  } finally { disc.close(); }
}

function normalize(input) {
  const lines = {};
  if (!input || typeof input !== 'object') return lines;
  let count = 0;
  for (const [id, text] of Object.entries(input)) {
    if (count >= MAX_LINES) break;
    if (!/^[1-9]\d{0,6}$/.test(id) || Number(id) > 0xfffff || !clean(text)) continue;
    lines[id] = clean(text);
    count++;
  }
  return lines;
}

function restore(line, text) {
  const tokens = text.match(/\[\d+\]/g) || [];
  if (tokens.length !== line.controls.length || tokens.some((value, i) => value !== token(i + 1)))
    throw new Error(`Keep the numbered markers in order in ${line.area} message ${line.id}.`);
  return text.replace(/\[(\d+)\]/g, (_, n) => line.controls[Number(n) - 1]).replaceAll('\n', '\\n');
}

function validate(messages, edits) {
  const known = new Map(messages.map(line => [String(line.id), line]));
  for (const [id, text] of Object.entries(edits || {})) {
    const line = known.get(id);
    if (!line) throw new Error(`Message ${id} is missing from this disc. Check which version of the game the author used.`);
    restore(line, text);
  }
}

function combined(original, messages, trainers, version) {
  const override = new Map();
  for (const line of messages) {
    const text = version.dialogue?.[line.id];
    if (text && text !== line.text) override.set(line.id, { font: line.font, text: restore(line, text) });
  }
  for (const trainer of trainers) {
    const name = version.names?.[trainer.nameId];
    if (name && name !== trainer.name) override.set(trainer.nameId, { text: name, font: 0 });
  }
  if (!override.size) return null;
  const kept = original.split(/\r?\n/).filter(line => !override.has(parseInt(/^([\da-f]+)\t/i.exec(line)?.[1], 16)));
  for (const font of [0, 1]) {
    kept.push(`[font ${font}]`);
    for (const [id, row] of override) if (row.font === font) kept.push(id.toString(16) + '\t' + row.text);
  }
  return kept.join('\n') + '\n';
}

function prepare(language, cache, game, messages, trainers, version) {
  if (!version?.dialogue && !version?.names) return language;
  const previous = language.COLO_LANGUAGE && path.join(language.COLO_LANGUAGE, 'text.txt');
  const text = combined(previous && fs.existsSync(previous) ? fs.readFileSync(previous, 'utf8') : '', messages, trainers, version);
  if (!text) return language;
  const folder = path.join(cache, 'story-text', game);
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, 'text.txt');
  fs.writeFileSync(file, text);
  // Keep a selected translation's fonts and graphics in their own folder.
  return language.COLO_LANGUAGE ? { ...language, COLO_STORY_TEXT: file } : { COLO_LANGUAGE: folder };
}

if (!isMainThread && workerData?.storyDialogue) parentPort.postMessage(fieldLines(workerData.rom, workerData.game));
module.exports = { normalize, fieldLines, restore, validate, combined, prepare };
