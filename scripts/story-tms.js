'use strict';
// Regenerate with node scripts/story-tms.js <pokemon-colosseum checkout>.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const read = file => fs.readFileSync(path.join(process.argv[2], 'host', file), 'utf8');
const words = text => Array.from(text.matchAll(/0x([0-9a-f]+)u/gi), m => parseInt(m[1], 16));
const extra = [];
for (const [, id, move, label] of read('tm_items.inc').matchAll(/TM\((\d+), (\d+), "([^"]+)"\)/g)) {
  assert.equal(+id, extra.length + 51);
  extra.push([+move, label.toLowerCase().replace(/\b\w/g, c => c.toUpperCase())]);
}
assert.equal(extra.length, 134);
const history = {}, generations = {};
for (const [, move, bits] of read('tm_learners.inc').matchAll(/\[(\d+)\] = \{ ([^}]+) \}/g)) {
  history[move] = words(bits);
  assert.ok(history[move].length > 0 && history[move].length <= 27);
}
for (const [, gen, move, bits] of read('gamecorner_tms.inc').matchAll(/\{ (\d+), \d+, (\d+), \{ ([^}]+) \}/g)) {
  if (!extra.some(([id]) => id === +move)) continue;
  const masks = (generations[gen] ??= {});
  const row = (masks[move] ??= []);
  words(bits).forEach((word, i) => { row[i] = (row[i] | word) >>> 0; });
}
assert.deepEqual(Object.keys(generations).map(Number), [1, 2, 4, 5, 6, 7]);
assert.ok(history[182]);
fs.writeFileSync(path.join(__dirname, '../src/generations/story-tms.json'),
  JSON.stringify({ extra, history, generations }).replaceAll('],', '],\n') + '\n');
