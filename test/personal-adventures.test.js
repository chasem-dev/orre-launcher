'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const personal = require('../src/personal-adventures');
const expanded = require('../src/expanded');
const repository = 'https://github.com/author/quest.git';
const listing = { id: 'quest', engine: 'xd', channel: 'beta', enabled: true, repository };
const manifest = { id: 'quest', engine: 'xd', name: 'Quest', version: '0.5.1', status: 'development',
  sdkVersion: 1, sdkRelease: '1.0.0-beta.2', recipe: 'game', inputs: { build: ['xd'], check: [], play: ['xd'] }, outputs: [] };

test('accept public GitHub project URLs only and keep personal preferences separate', () => {
  for (const url of [repository, repository.slice(0, -4), repository + '/', ' https://github.com/author/quest/ '])
    assert.equal(personal.repositoryURL(url), repository);
  for (const url of ['file:///owner/game', 'http://github.com/a/b', 'https://github.com/a/b/tree/main',
    'https://github.com/a/.', 'https://github.com/a/../b', 'https://github.com/a/%2e%2e', 'https://github.com/a/.git',
    'https://github.com@local.test/a/b', 'https://user@github.com/a/b', repository + '?access=value', repository + '#ref'])
    assert.throws(() => personal.repositoryURL(url), /public GitHub/);
  const id = personal.key(listing);
  assert.equal(personal.key({ ...listing, channel: 'stable' }), id);
  assert.notEqual(personal.key({ ...listing, repository: 'https://github.com/fork/quest.git' }), id);
  assert.notEqual(personal.key({ ...listing, engine: 'colosseum' }), id);
  assert.deepEqual(personal.saved({ [id]: listing, other: listing, invalid: null }), { [id]: listing });
  assert.deepEqual(personal.saved({ [id]: { ...listing, repository: 'https://github.com/fork/quest.git' } }), {});
});

test('preview checks the main commit anonymously, without granting a project extra permissions', async () => {
  const sha = 'a'.repeat(40);
  const inspect = patch => personal.inspect(repository, async (url, options) => {
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    if (url.endsWith('/releases?per_page=30')) return Response.json([]);
    if (url.endsWith('/branches/main')) return Response.json({ commit: { sha } });
    assert.equal(url, 'https://raw.githubusercontent.com/author/quest/' + sha + '/orre.json');
    return Response.json({ ...manifest, ...patch });
  });
  const [{ item }] = await inspect({ logo: 'art/title.png', background: 'art/sunset.png' });
  assert.equal(item.logo, 'art/title.png');
  assert.equal(item.background, 'art/sunset.png');
  assert.equal(item.channel, 'beta');
  assert.equal(item.version, manifest.version);
  const local = expanded.create(item, personal.key(item));
  assert.notEqual(local.folders('data').profile, expanded.create(item).folders('data').profile);
  assert.notEqual(local.folders('data').root, expanded.create(item).folders('data').root);
  for (const patch of [{ id: 'shadow-legacy' }, { id: '../quest' }, { recipe: 'shadow' }, { command: 'build' },
    { logo: '../outside.png' }, { outputs: ['../outside'] }, { sdkRelease: 'unknown' }]) await assert.rejects(inspect(patch), /No compatible/);
});
