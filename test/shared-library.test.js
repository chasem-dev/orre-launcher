'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const library = require('../src/shared-library');

async function folder(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'orre-shared-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

const story = { kind: 'story', game: 'xd', title: 'A summer in Orre', description: 'Bring a Water type.' };

test('a shared folder offers separate stories and packs, read-only browsing and one changeable vote per profile', async t => {
  const root = await folder(t), profile = await folder(t);
  assert.equal(await library.connect(profile), null);
  const first = await library.connect(profile, root), second = await library.connect(await folder(t), root);
  assert.deepEqual(await library.connect(profile), first);
  assert.deepEqual(await library.list(first, 'story'), []);
  assert.deepEqual(await fs.readdir(root), []);
  const id = await library.publish(first, story, Buffer.from('{"version":1}'));
  await library.publish(first, { ...story, kind: 'pack', title: 'Seed' }, Buffer.from('zip'));
  const entries = await library.list(second, 'story');
  assert.deepEqual(entries.map(e => e.title), [story.title]);
  assert.equal(entries[0].game, 'xd');
  assert.equal(entries[0].votes, 0);
  assert.deepEqual((await library.list(first, 'pack')).map(e => e.game), [null]);
  await library.rate(first, id, 'story', 2);
  await library.rate(first, id, 'story', 5);
  await library.rate(second, id, 'story', 4);
  const [rated] = await library.list(first, 'story');
  assert.equal(rated.votes, 2);
  assert.equal(rated.mine, 5);
  assert.equal(rated.rating, 4.5);
  assert.equal(await library.connect(profile, null), null);
  assert.equal(await library.connect(profile), null);
  assert.equal((await library.read(second, id, 'story')).bytes.toString(), '{"version":1}');
  assert.equal((await library.list(second, 'story'))[0].mine, 4);
});

test('a disconnected, partial or malformed entry cannot be imported as a different kind', async t => {
  const root = await folder(t), owner = await library.connect(await folder(t), root);
  const bytes = Buffer.from('{}');
  const id = await library.publish(owner, story, bytes);
  await assert.rejects(library.publish(owner, { ...story, description: '' }, bytes));
  await assert.rejects(library.publish(owner, story, Buffer.alloc((8 << 20) + 1)));
  await assert.rejects(library.read(owner, id, 'pack'));
  await assert.rejects(library.read(owner, '../' + id, 'story'));
  await assert.rejects(library.read(owner, id, '__proto__'));
  await assert.rejects(library.rate(owner, id, 'story', 6));
  const other = await library.publish(owner, story, bytes);
  const dir = path.join(root, 'Orre library', other);
  await fs.writeFile(path.join(dir, 'entry.json'), '{');
  assert.deepEqual((await library.list(owner, 'story')).map(post => post.id), [id]);
  await fs.unlink(path.join(root, 'Orre library', id, 'story.json'));
  assert.deepEqual(await library.list(owner, 'story'), []);
});

test('library ignores linked posts, linked payloads and linked votes', { skip: process.platform === 'win32' }, async t => {
  const root = await folder(t), owner = await library.connect(await folder(t), root);
  const id = await library.publish(owner, story, Buffer.from('{}'));
  const dir = path.join(root, 'Orre library', id), file = path.join(dir, 'story.json');
  await fs.symlink(dir, path.join(root, 'Orre library', owner.voter));
  await fs.symlink(file, path.join(dir, owner.voter + '.vote'));
  assert.deepEqual((await library.list(owner, 'story')).map(post => post.votes), [0]);
  await fs.unlink(file);
  await fs.symlink(path.join(dir, 'entry.json'), file);
  await assert.rejects(library.read(owner, id, 'story'), /missing/);
  assert.deepEqual(await library.list(owner, 'story'), []);
});
