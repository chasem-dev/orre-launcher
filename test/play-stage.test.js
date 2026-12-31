'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { shelfPath, logoPath, shelf } = require('../src/play-stage');

const ids = ['colosseum', 'xd', 'legacy'];

test('a shelf leaves before the next collection rises into view', () => {
  const enter = shelfPath(true), leave = shelfPath(false);
  assert.deepEqual(enter.map(step => step.opacity), [0, 0, 1]);
  assert.deepEqual(leave, enter.slice().reverse());
});

test('Classics keeps the two discs in place and enlarges only the selected disc', () => {
  const { get, moves, select } = stage();
  select('colosseum', false);
  select('xd', true);
  assert.equal(get('game-colosseum').inert, false);
  assert.equal(get('game-xd').inert, false);
  assert.equal(get('game-legacy').inert, true);
  assert.equal(get('github-open').inert, true);
  assert.equal(get('classics')['aria-pressed'], 'true');
  assert.equal(get('game-next').hidden, false);
  assert.deepEqual(moves.filter(m => m.id.startsWith('disc-')).map(m => m.id), ['disc-colosseum', 'disc-xd']);
  select('legacy', true);
  assert.equal(get('game-colosseum').inert, true);
  assert.equal(get('game-xd').inert, true);
  assert.equal(get('game-legacy').inert, false);
  assert.equal(get('github-open').inert, false);
  assert.deepEqual(moves.find(m => m.id === 'github-open').frames, shelfPath(true));
  assert.equal(get('game-next').hidden, true);
  assert.equal(get('expanded')['aria-pressed'], 'true');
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
  return { get, moves, select: shelf(get, ids) };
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
  assert.equal(wipe.frames[0].clipPath, 'inset(0 0 0 100%)');
  assert.equal(wipe.frames.at(-1).clipPath, 'inset(0 0 0 0)');
  select('legacy', true);
  assert.equal(moves.length, count);
  assert.ok(!wipe.cancelled);
  select('colosseum', true);
  assert.ok(wipe.cancelled);
  assert.equal(moves.findLast(m => m.id === 'game-art-colosseum').frames[0].clipPath, 'inset(0 100% 0 0)');
});

test('reduced motion cancels an unfinished switch and leaves only the selected game visible', () => {
  const { get, moves, select } = stage();
  select('xd', false);
  select('legacy', true);
  select('colosseum', false);
  assert.ok(moves.every(move => move.cancelled));
  assert.equal(get('github-open').inert, true);
  for (const id of ids) {
    assert.equal(get('game-art-' + id).classList.selected, id === 'colosseum');
    assert.equal(get('game-mark-' + id).classList.selected, id === 'colosseum');
    assert.equal(get('game-' + id)['aria-pressed'], String(id === 'colosseum'));
  }
});
