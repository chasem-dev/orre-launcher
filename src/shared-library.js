'use strict';

// A library can live in a synced folder or a network share. Write only on
// Publish or Rate. Readers see complete posts and can use a read-only copy.
// Folders, generated ids and filenames are independent of user-facing titles.
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const folder = 'Orre library';
const kinds = { story: { file: 'story.json', max: 8 << 20 }, pack: { file: 'pack.zip', max: 128 << 20 } };
const kindOf = name => name === 'story' || name === 'pack' ? kinds[name] : null;
const idOf = id => typeof id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
const clean = (text, limit) => typeof text === 'string' ? text.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit) : '';

async function regular(file, limit) {
  const info = await fs.lstat(file);
  if (!info.isFile() || info.size > limit) throw new Error('The shared file is missing or too large.');
  return fs.readFile(file);
}

async function directory(file, create = false) {
  if (create) {
    try { await fs.mkdir(file); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  if (!(await fs.lstat(file)).isDirectory()) throw new Error('Choose a folder without shortcuts or symbolic links.');
  return file;
}

async function atomic(file, value) {
  const tmp = path.join(path.dirname(file), '.' + randomUUID());
  await fs.writeFile(tmp, value, { flag: 'wx' });
  try { await fs.rename(tmp, file); }
  catch (error) { await fs.unlink(tmp).catch(() => {}); throw error; }
}

// A user can change the connected folder only through the launcher's picker.
// A fresh voter id is local to this connection. No account or player name is sent.
async function connect(profile, root) {
  const file = path.join(profile, 'shared-library.json');
  let options;
  try { options = JSON.parse(await regular(file, 16 << 10)); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (root === null) {
    await fs.unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
    return null;
  }
  if (root !== undefined) {
    const resolved = await fs.realpath(root);
    await directory(resolved);
    if (options?.root !== resolved) {
      options = { root: resolved, voter: randomUUID() };
      await atomic(file, JSON.stringify(options));
    }
  }
  if (!options) return null;
  if (!idOf(options.voter) || !path.isAbsolute(options.root)) throw new Error('Reconnect the shared folder.');
  return options;
}

function describe(input) {
  const { kind, game, date } = input || {};
  const title = clean(input?.title, 80), description = clean(input?.description, 500);
  if (!title || !description || !kindOf(kind) || !Number.isSafeInteger(date) || date <= 0 || date > 8.64e15 ||
      (kind === 'story' && game !== 'colosseum' && game !== 'xd')) throw new Error('Enter a title and description for this entry.');
  return { title, kind, game: kind === 'story' ? game : null, description, date };
}

async function publish(options, input, bytes) {
  const post = describe({ ...input, date: Date.now() }), kind = kindOf(post.kind);
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > kind.max) throw new Error('The file is empty or too large to share.');
  const root = await directory(path.join(await directory(options.root), folder), true);
  const id = randomUUID(), dest = path.join(root, id);
  await fs.mkdir(dest);
  try {
    await fs.writeFile(path.join(dest, kind.file), bytes, { flag: 'wx' });
    // The metadata is the last file to appear. Only complete entries are listed.
    await atomic(path.join(dest, 'entry.json'), JSON.stringify(post, null, 2));
  } catch (error) {
    await fs.unlink(path.join(dest, kind.file)).catch(() => {});
    await fs.rmdir(dest).catch(() => {});
    throw error;
  }
  return id;
}

async function entry(options, id, kind) {
  if (!idOf(id) || !kindOf(kind)) throw new Error('Choose a shared entry.');
  const root = await directory(path.join(await directory(options.root), folder));
  const dir = await directory(path.join(root, id));
  const post = describe(JSON.parse(await regular(path.join(dir, 'entry.json'), 8192)));
  if (post.kind !== kind) throw new Error('This entry changed. Refresh the list.');
  return { dir, post };
}

async function read(options, id, kind) {
  const { dir, post } = await entry(options, id, kind);
  const spec = kindOf(kind);
  return { post, bytes: await regular(path.join(dir, spec.file), spec.max) };
}

async function rate(options, id, kind, rating) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || !idOf(options.voter)) throw new Error('Choose one to five stars.');
  const { dir } = await entry(options, id, kind);
  await atomic(path.join(dir, options.voter + '.vote'), String(rating));
}

async function list(options, kind) {
  if (!kindOf(kind)) throw new Error('Choose a library.');
  const root = path.join(await directory(options.root), folder);
  try { await directory(root); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const ids = (await fs.readdir(root)).filter(idOf), results = [];
  const inspect = async id => {
    try {
      const { dir, post } = await entry(options, id, kind);
      const info = await fs.lstat(path.join(dir, kinds[kind].file));
      if (!info.isFile() || !info.size || info.size > kinds[kind].max) return;
      let votes = 0, total = 0, mine = 0;
      for (const name of await fs.readdir(dir)) {
        if (!name.endsWith('.vote') || !idOf(name.slice(0, -5))) continue;
        const score = await regular(path.join(dir, name), 1).catch(() => null);
        if (!score || !/^[1-5]$/.test(String(score))) continue;
        votes++;
        total += Number(score);
        if (name === options.voter + '.vote') mine = Number(score);
      }
      results.push({ id, ...post, votes, mine, rating: votes ? total / votes : 0 });
    } catch (_) { /* Other kinds, incomplete syncs and bad entries don't hide the rest. */ }
  };
  for (let i = 0; i < ids.length; i += 8) await Promise.all(ids.slice(i, i + 8).map(inspect));
  return results.sort((a, b) => b.date - a.date || a.id.localeCompare(b.id));
}

module.exports = { connect, publish, list, read, rate };
