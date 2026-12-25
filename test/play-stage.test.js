'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { slot, discPath, logoPath, carousel } = require('../src/play-stage');

const ids = ['colosseum', 'xd', 'legacy'];

test('each selection puts the next disc on the right and the previous one on the left, including wraparound', () => {
  for (const active of [0, 1, 2]) {
    assert.equal(slot(active, active), 0);
    assert.equal(slot((active + 1) % 3, active), 1);
    assert.equal(slot((active + 2) % 3, active), -1);
  }
});

test('the wrapping disc is invisible while crossing the center in either direction', () => {
  for (const side of [-1, 1]) {
    const path = discPath(side, -side);
    assert.deepEqual(path.map(step => step.opacity), [1, 0, 0, 1]);
    assert.equal(path[0].transform, `translate(${side * 100}%, 0%)`);
    assert.equal(path.at(-1).transform, `translate(${-side * 100}%, 0%)`);
    assert.ok(discPath(side, 0).every(step => step.opacity === 1));
  }
});

test('each logo grows from its printed position to the center of the title area', () => {
  const title = { left: 0, top: 100, width: 1000, height: 200 };
  const disc = { left: 650, top: 500, width: 100, height: 100 };
  const path = logoPath(title, disc, 1);
  assert.equal(path[0].transform, 'translate(200px, 372px) scale(0.068)');
  assert.equal(path.at(-1).transform, 'translate(0px, 0px) scale(1)');
  assert.equal(path.at(-1).opacity, 1);
});

function stage() {
  const nodes = {}, moves = [];
  const get = id => nodes[id] ||= {
    dataset: {}, classList: { toggle(name, on) { this[name] = on; } },
    setAttribute(name, value) { this[name] = value; },
    getBoundingClientRect: () => ({ left: 20, top: 100, width: 100, height: 100 }),
    animate(frames, timing) {
      const move = { id, frames, timing, cancel() { this.cancelled = true; } };
      moves.push(move);
      return move;
    }
  };
  return { get, moves, select: carousel(get, ids) };
}

test('the painting, discs and both logos move together with the original easing and redraws do not restart them', () => {
  const { moves, select } = stage();
  select('colosseum', true);
  assert.equal(moves.length, 0);
  select('legacy', true);
  const count = moves.length;
  for (const id of ['game-art-legacy','scene-legacy','scene-colosseum','game-mark-legacy','game-mark-colosseum','game-xd','game-legacy','game-colosseum'])
    assert.ok(moves.some(m => m.id === id), id);
  for (const { timing } of moves) assert.deepEqual(timing, { duration: 750, easing: 'cubic-bezier(.7, 0, .25, 1)' });
  const wipe = moves.find(m => m.id === 'game-art-legacy');
  assert.equal(wipe.frames[0].clipPath, 'inset(0 100% 0 0)');
  assert.equal(wipe.frames.at(-1).clipPath, 'inset(0 0 0 0)');
  select('legacy', true);
  assert.equal(moves.length, count);
  assert.ok(!wipe.cancelled);
  select('colosseum', true);
  assert.ok(wipe.cancelled);
  assert.equal(moves.findLast(m => m.id === 'game-art-colosseum').frames[0].clipPath, 'inset(0 0 0 100%)');
});

test('reduced motion cancels an unfinished switch and leaves only the selected game visible', () => {
  const { get, moves, select } = stage();
  select('xd', false);
  select('legacy', true);
  select('colosseum', false);
  assert.ok(moves.every(move => move.cancelled));
  for (const id of ids) {
    assert.equal(get('game-art-' + id).classList.selected, id === 'colosseum');
    assert.equal(get('game-mark-' + id).classList.selected, id === 'colosseum');
    assert.equal(get('game-' + id)['aria-pressed'], String(id === 'colosseum'));
  }
});
