'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const catalog = require('../src/project-catalog');
const expanded = require('../src/expanded');
const portable = require('../src/portable');
const { register } = require('../scripts/register-project');
const { gcm } = require('./disc-fixture');

const project = { id: 'my-quest', name: 'My Quest', version: '0.1.0', status: 'development',
  sdkRelease: '1.0.0-beta.2', build: ['xd'], play: ['xd'], enabled: true,
  repository: 'https://github.com/creator/my-quest.git', commit: '1'.repeat(40) };
const listing = { id: project.id, repository: project.repository, enabled: true, engine: 'xd' };
const first = { revision: 1, projects: [listing] };
const response = data => new Response(JSON.stringify(data));

function folder(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

test('the packaged catalog is valid and ships with the launcher', () => {
  const list = catalog.validate(require('../projects.json'));
  assert.ok(require('../package.json').build.files.includes('projects.json'));
  assert.ok(JSON.stringify(list).length < 256 * 1024);
});

test('invalid IDs, duplicates, credentials, embedded versions and unsafe sources fail closed', () => {
  for (const patch of [{ engine: 'other' }, { engine: null }, { id: '../other' }, { id: 'xd' }, { id: 'con' }, { id: 'constructor' }, { enabled: 'false' },
    { repository: 'file:///tmp/a.git' }, { repository: 'https://github.com@other.org/owner/project.git' },
    { repository: 'https://gitlab.com/x/../q.git' }, { repository: 'https://github.com/x/project.git?ref=main' },
    { commit: 'main' }, { version: '1.2.3' }, { sdkRelease: '2.0.0' }, { build: ['xd', 'xd'] }, { play: ['xd', 'ultra'] }]) {
    assert.throws(() => catalog.validate({ revision: 1, projects: [{ ...listing, ...patch }] }), /Invalid/);
  }
  assert.throws(() => catalog.validate({ revision: 1, projects: [listing, listing] }), /duplicate/);
  assert.throws(() => expanded.create({ ...project, enabled: false }), /disabled/);
});

test('a newer catalog can disable and remove projects, including offline and across stale updates', async t => {
  const file = path.join(folder(t), 'projects.json');
  assert.equal(catalog.cached(file, first), first);
  const disabled = { revision: 2, projects: [{ ...listing, enabled: false }] };
  const next = await catalog.refresh(file, first, (url, options) => {
    assert.equal(url, 'https://raw.githubusercontent.com/chasem-dev/orre-launcher/main/projects.json');
    assert.equal(options.redirect, 'error');
    return response(disabled);
  });
  assert.deepEqual(catalog.cached(file, first), disabled);
  assert.deepEqual(await catalog.refresh(file, next, () => response(first)), disabled);
  await assert.rejects(catalog.refresh(file, next, () => response({ revision: 3, projects: [null] })));
  await assert.rejects(catalog.refresh(file, next, () => new Response('x'.repeat(256 * 1024 + 1))), /too large/);
  await assert.rejects(catalog.refresh(file, next, () => new Response(null, { status: 404 })), /404/);
  assert.deepEqual(catalog.cached(file, first), disabled);
  const removed = { revision: 3, projects: [] };
  await catalog.refresh(file, next, () => response(removed));
  assert.deepEqual(catalog.cached(file, first), removed);
  fs.writeFileSync(file, '{');
  assert.equal(catalog.cached(file, first), first);
});

test('an XD-only campaign has separate paths, input settings and saves across revisions', t => {
  const home = folder(t);
  const xd = path.join(home, 'xd.iso');
  fs.writeFileSync(xd, gcm('GXXE01'));
  const config = { game: 'xd', rom: '', legacyFiles: { xd: path.join(home, 'another-game.iso') }, expandedFiles: { 'my-quest': { xd } } };
  const other = expanded.create(project);
  const paths = other.folders(home);
  const status = other.status(paths, config);
  assert.equal(status.canBuild, true);
  assert.equal(status.discs, true);
  assert.deepEqual(Object.keys(status.files), ['xd']);
  assert.equal(status.files.xd.file, xd);
  const env = other.environment(paths, status.files, true, 'linux', { ORRE_ULTRA: 'private', ORRE_COLOSSEUM: 'private' });
  assert.equal(env.ORRE_ULTRA, undefined);
  assert.equal(env.ORRE_COLOSSEUM, undefined);
  assert.equal(env.ORRE_XD, xd);
  const update = expanded.create({ ...project, commit: '2'.repeat(40) }).folders(home);
  assert.notEqual(update.root, paths.root);
  assert.equal(update.profile, paths.profile);
  assert.notEqual(expanded.create({ ...project, id: 'other' }).folders(home).profile, paths.profile);
  const saved = portable.storedPaths(config, home);
  assert.equal(saved.expandedFiles['my-quest'].xd, 'xd.iso');
  assert.deepEqual(portable.resolvedPaths(saved, home), config);
});

test('optional paintings and logos resolve only to PNGs in the reviewed commit', async () => {
  const item = { ...project, repository: 'https://gitlab.com/group/team/game.git',
    logo: 'src/art/mark.png', background: 'src/art/night.png' };
  catalog.validate({ revision: 1, projects: [{ ...listing, logo: item.logo, background: item.background }] });
  const fetched = [];
  const images = await catalog.artwork(item, (url, opts) => {
    assert.equal(opts.credentials, 'omit');
    assert.equal(opts.redirect, 'error');
    fetched.push(url);
    const png = Buffer.alloc(33);
    png.write('89504e470d0a1a0a0000000d49484452', 'hex');
    png.writeUInt32BE(180, 16);
    png.writeUInt32BE(140, 20);
    return new Response(url.endsWith(item.logo) ? png : '<html>login</html>');
  });
  const base = 'https://gitlab.com/group/team/game/-/raw/' + item.commit + '/';
  assert.deepEqual(fetched, [base + item.logo, base + item.background]);
  assert.match(images.logo, /^data:image\/png;base64,/);
  assert.equal(images.background, null);
  for (const logo of ['https://elsewhere.org/image.png', '../private.png', 'x.svg'])
    assert.throws(() => catalog.validate({ revision: 1, projects: [{ ...listing, logo }] }), /PNG/);
});

test('registered Colosseum campaigns require only GC6E01 and keep the engine fixed across updates', async t => {
  const home = folder(t);
  const { id, name, version, status, sdkRelease } = project;
  const manifest = { id, name, version, status, sdkRelease, sdkVersion: 1, engine: 'colosseum', recipe: 'game',
    inputs: { check: [], build: ['colosseum'], play: ['colosseum'] }, outputs: [] };
  const colo = { ...listing, engine: 'colosseum' };
  const entry = catalog.resolveProject(colo, project, manifest);
  assert.equal(entry.engine, 'colosseum');
  await assert.rejects(register(first, id, project.repository, 'colosseum'), /changing engines/);
  for (const patch of [{ build: ['colosseum', 'xd'] }, { play: ['xd'] }, { build: ['colosseum', 'ultra'] }])
    assert.throws(() => catalog.resolveProject(colo, project, { ...manifest, inputs: { ...manifest.inputs, ...patch } }), /image requirements/);

  const campaign = expanded.create(entry);
  const paths = campaign.folders(home);
  const disc = path.join(home, 'Colosseum.iso');
  const config = { game: 'colosseum', rom: disc, settings: {} };
  fs.writeFileSync(disc, gcm('GC6E01', 1));
  assert.equal(campaign.status(paths, config).canBuild, false);
  fs.writeFileSync(disc, gcm());
  const ready = campaign.status(paths, config);
  assert.equal(ready.canBuild, true);
  assert.deepEqual(Object.keys(ready.files), ['colosseum']);
  const env = campaign.environment(paths, ready.files, true, 'linux', { ORRE_XD: 'unrelated', ORRE_ULTRA: 'private' });
  assert.equal(env.ORRE_COLOSSEUM, disc);
  assert.equal(env.ORRE_XD, undefined);
  assert.equal(env.ORRE_ULTRA, undefined);

  fs.mkdirSync(path.join(paths.root, '.git'), { recursive: true });
  fs.writeFileSync(path.join(paths.root, '.git', 'HEAD'), entry.commit);
  const file = path.join(paths.root, 'orre.json');
  fs.writeFileSync(file, JSON.stringify(manifest));
  const preview = path.join(paths.root, 'preview');
  fs.mkdirSync(preview);
  fs.writeFileSync(paths.marker, entry.commit);
  const exe = host => path.join(preview, id + '-' + host + (process.platform === 'win32' ? '.exe' : ''));
  fs.writeFileSync(exe('xd'), 'wrong game');
  assert.equal(campaign.status(paths, config).installed, false);
  fs.writeFileSync(exe('colosseum'), 'game');
  assert.equal(campaign.status(paths, config).installed, true);
  const update = expanded.create({ ...entry, commit: '2'.repeat(40) });
  assert.equal(update.status(update.folders(home), config).needsUpdate, true);
  fs.writeFileSync(file, JSON.stringify({ ...manifest, engine: 'xd' }));
  assert.equal(campaign.status(paths, config).installed, false);
});
