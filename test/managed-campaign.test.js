'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const game = require('../src/game-version');
const expanded = require('../src/expanded');
const runner = path.resolve(__dirname, '../scripts/managed');
const python = ['python3', 'python'].find(name => spawnSync(name, ['--version']).status === 0);

test('only the bundled SDK runs, with no ambient shell hooks or campaign working directory', () => {
  const root = path.resolve("an author's project");
  const release = fs.readFileSync(path.join(runner, 'sdk/VERSION'), 'utf8').trim();
  const campaign = expanded.create({ id: 'test-game', enabled: true, commit: '1'.repeat(40), sdkRelease: release });
  assert.ok(require('../package.json').build.extraResources[0].filter.includes('managed/**/*'));
  for (const action of ['build', 'play']) {
    const env = campaign.environment(campaign.folders(root), { xd: { file: 'game.iso' } }, action === 'build',
      'linux', { BASH_ENV: 'hook', ENV: 'hook', NODE_OPTIONS: 'hook', PYTHONPATH: 'hook' });
    campaign.script(root, env, action, (command, args, options) => {
      assert.equal(command, 'bash');
      assert.equal(options.cwd, runner);
      assert.deepEqual(args, ['--noprofile', '--norc', './run.sh', action, root, campaign.source.commit, 'campaign']);
      for (const key of ['BASH_ENV', 'ENV', 'NODE_OPTIONS', 'PYTHONPATH']) assert.equal(options.env[key], undefined);
    }, 'linux');
  }
});

test('the launcher and bundled SDK accept the same Beta 2, 3 and 4 projects', { skip: !python }, t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'campaign-pins-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/game.c'), '// fixture');
  const listing = { id: 'test-quest', repository: 'https://github.com/example/quest.git', engine: 'xd', enabled: true };
  const record = { repository: listing.repository, branch: 'main', commit: 'a'.repeat(40) };
  const resolve = () => require('../src/project-releases').resolve({ ...listing, channel: 'beta' }, record);
  for (const sdkRelease of ['1.0.0-beta.2', '1.0.0-beta.3', '1.0.0-beta.1', '1.0.0-beta.4', '1.0.0-beta.5', '1.0.0']) {
    record.manifest = { id: listing.id, name: 'Test Quest', version: '1.0.0', status: 'development',
      engine: 'xd', recipe: 'game', sdkVersion: 1, sdkRelease, inputs: { check: [], build: ['xd'], play: ['xd'] }, outputs: [] };
    fs.writeFileSync(path.join(root, 'orre.json'), JSON.stringify(record.manifest));
    const result = spawnSync(python, ['-I', '-B', 'sdk/sdk.py', 'engine', root], { cwd: runner, encoding: 'utf8' });
    if (['1.0.0-beta.2', '1.0.0-beta.3', '1.0.0-beta.4'].includes(sdkRelease)) {
      assert.equal(resolve().sdkRelease, sdkRelease);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout.trim(), 'xd');
    } else {
      assert.throws(resolve, /unsupported SDK release/);
      assert.match(result.stderr, /Expected SDK/);
    }
  }
});

test('fetching Git objects cannot install project scripts, startup settings or a prebuilt game', { skip: !python }, async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "Orre's SDK "));
  t.after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 4 }));
  const repo = path.join(home, 'repo');
  fs.mkdirSync(repo);
  const git = (...args) => execFileSync('git', ['-c', 'core.autocrlf=false', '-C', repo, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  function put(name) {
    const file = path.join(repo, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'decoy');
    git('add', '-f', name);
  }
  for (const name of ['src/game.c', 'src/game/levels/stops.inc', 'src/game/field.h', 'src/assets/map.bin', 'src/art/title.png', 'src/assets/map.png', 'orre', 'build.sh', 'play.sh', 'local.env', 'preview/game-xd',
    'preview/.launcher-build', 'src/orre-sdk/sdk.py', 'sitecustomize.py', '.deps/venv/bin/python']) put(name);
  async function fetch() {
    git('-c', 'user.email=test@example.invalid', '-c', 'user.name=Fixture', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture');
    const commit = git('rev-parse', 'HEAD');
    const root = path.join(home, commit);
    await game.checkoutSource(root, { commit, repository: repo }, 'test campaign', {
      objectsOnly: true,
      run: (cmd, args, { cwd }) => execFileSync(cmd, args, { cwd, stdio: 'pipe' }),
      capture: (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: 'utf8' }).trim()
    });
    assert.deepEqual(fs.readdirSync(root), ['.git']);
    fs.writeFileSync(path.join(root, 'orre.json'), JSON.stringify({
      logo: 'src/art/title.png', background: 'src/assets/map.png', outputs: ['assets/map.bin', 'assets/map.png']
    }));
    return kind => execFileSync(python, ['-I', '-B', 'stage.py', root, commit, kind], { cwd: runner, stdio: 'pipe' });
  }
  const stage = await fetch();
  stage('campaign');
  const root = path.join(home, git('rev-parse', 'HEAD'));
  assert.deepEqual(fs.readdirSync(root).sort(), ['.git', 'orre.json', 'src']);
  assert.equal(fs.readFileSync(path.join(root, 'src/assets/map.png'), 'utf8'), 'decoy');
  assert.equal(fs.readFileSync(path.join(root, 'src/assets/map.bin'), 'utf8'), 'decoy');
  assert.deepEqual(fs.readdirSync(path.join(root, 'src')).sort(), ['assets', 'game', 'game.c']);
  assert.equal(fs.readFileSync(path.join(root, 'src/game/levels/stops.inc'), 'utf8'), 'decoy');
  assert.throws(() => stage('shadow'), /Unrecognized Shadow Legacy/);
  put('src/build.sh');
  const scripted = await fetch();
  assert.throws(() => scripted('campaign'), /Unsupported campaign source/);
  git('rm', '-q', 'src/build.sh');
  put('src/host/main.c');
  const override = await fetch();
  assert.throws(() => override('campaign'), /Unsupported campaign source/);
  git('rm', '-q', 'src/host/main.c');
  git('update-index', '--add', '--cacheinfo', '120000', git('rev-parse', 'HEAD:src/assets/map.bin'), 'src/game/link.h');
  const linked = await fetch();
  assert.throws(() => linked('campaign'), /ordinary source/);
});

test('the downloaded campaign must match the selected engine overrides and graphics', () => {
  const sdk = require('../src/orre-project');
  const listing = { id: 'menu-demo', repository: 'https://github.com/author/demo.git', engine: 'xd', channel: 'beta', enabled: true };
  const release = { repository: listing.repository, branch: 'main', commit: 'b'.repeat(40) };
  const manifest = { sdkVersion: 1, sdkRelease: '1.0.0-beta.4', id: listing.id, engine: 'xd', recipe: 'game',
    name: 'Menu Demo', version: '1.0.0', status: 'development', inputs: { check: [], build: ['xd'], play: ['xd'] }, outputs: [] };
  const resolve = data => require('../src/project-releases').resolve(listing, { ...release, manifest: data });
  const requested = { ...manifest, wraps: ['FlashSystemDraw', 'FlashSystemPlay'], graphics: ['vulkan', 'light'] };
  const approved = resolve(requested);
  assert.deepEqual(approved.wraps, requested.wraps);
  assert.deepEqual(approved.graphics, requested.graphics);
  assert.throws(() => sdk.validate({ ...requested, graphics: ['vulkan'] }, approved), /does not match/);
  assert.throws(() => sdk.validate({ ...requested, wraps: [] }, approved), /does not match/);
  for (const graphics of [null, ['light'], ['other'], ['vulkan', 'vulkan']])
    assert.throws(() => resolve({ ...manifest, graphics }), /invalid graphics options/);
  assert.throws(() => sdk.validate(requested, resolve(manifest)), /does not match/);
  assert.throws(() => sdk.validate(manifest, approved), /does not match/);
  assert.deepEqual(resolve({ ...manifest, wraps: [] }).wraps, []);
  for (const wraps of [null, 'FlashSystemDraw', ['FlashSystemDraw', 'FlashSystemDraw'], ['wrong,name'], [1], [[]], Array.from({ length: 257 }, (_, i) => 'fn' + i)])
    assert.throws(() => resolve({ ...manifest, wraps }), /invalid engine overrides/);
  for (const sdkRelease of ['1.0.0-beta.2', '1.0.0-beta.3'])
    assert.throws(() => resolve({ ...requested, sdkRelease }), /require a registered SDK Beta 4 game/);
  assert.throws(() => sdk.validate({ ...requested, engine: 'colosseum' }, approved), /invalid graphics/);
  assert.throws(() => sdk.validate({ ...requested, id: 'shadow-legacy' }, approved), /registered SDK/);
});

test('community builds require consent for the current commit even without overrides', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'orre-override-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const commit = 'b'.repeat(40), repository = 'https://github.com/author/demo.git';
  const manifest = { sdkVersion: 1, sdkRelease: '1.0.0-beta.4', id: 'menu-demo', engine: 'xd', recipe: 'game',
    name: 'Menu Demo', version: '1.0.0', status: 'development', inputs: { check: [], build: ['xd'], play: ['xd'] },
    outputs: [] };
  const item = { ...manifest, ...manifest.inputs, enabled: true, commit, repository };
  const project = expanded.create(item, 'personal-demo');
  const paths = project.folders(home);
  const config = { game: 'xd', rom: path.join(home, 'XD.iso') };
  fs.writeFileSync(config.rom, require('./disc-fixture').gcm('GXXE01'));
  const run = () => assert.fail('cancelled build ran a tool');
  assert.equal(await project.build(paths, config, { run }), false);
  assert.equal(await project.build(paths, config, { run, confirmCommunity: () => false }), false);
  assert.equal(fs.existsSync(paths.install), false);
  fs.mkdirSync(path.join(paths.root, '.git'), { recursive: true });
  fs.writeFileSync(path.join(paths.root, '.git', 'HEAD'), commit);
  fs.writeFileSync(path.join(paths.root, 'orre.json'), JSON.stringify(manifest));
  fs.mkdirSync(path.join(paths.tools, 'msys64'), { recursive: true });
  fs.writeFileSync(path.join(paths.tools, 'ready.json'), '{}');
  const confirmCommunity = async info => {
    assert.deepEqual(info, { name: manifest.name, repository, commit, version: '1.0.0', wraps: [], graphics: [] });
    return true;
  };
  const install = async () => {
    fs.mkdirSync(path.dirname(paths.marker), { recursive: true });
    fs.writeFileSync(path.join(paths.root, 'preview', 'menu-demo-xd' + (process.platform === 'win32' ? '.exe' : '')), 'ok');
  };
  assert.equal(await project.build(paths, config, { run: install, confirmCommunity }), true);
  assert.equal(project.status(paths, config).installed, true);
  assert.equal(await project.build(paths, config, { run, confirmCommunity: () => false }), false);
  assert.equal(fs.readFileSync(paths.marker, 'utf8'), commit);
  const update = expanded.create({ ...item, commit: 'c'.repeat(40), wraps: ['FlashSystemDraw'] }, 'personal-demo');
  const next = update.folders(home);
  assert.equal(update.status(next, config).needsUpdate, true);
  assert.equal(await update.build(next, config, { run, confirmCommunity(info) {
    assert.equal(info.commit, 'c'.repeat(40));
    assert.deepEqual(info.wraps, ['FlashSystemDraw']);
    return false;
  } }), false);
  assert.equal(fs.existsSync(next.root), false);
  assert.equal(project.status(paths, config).installed, true);
  const reviewed = expanded.create({ ...item, wraps: ['FlashSystemDraw'] });
  fs.writeFileSync(path.join(paths.root, 'orre.json'), JSON.stringify({ ...manifest, wraps: ['FlashSystemDraw'] }));
  assert.equal(await reviewed.build(paths, config, { run: install }), true);
});

test('Shadow Legacy initializes without consulting campaign graphics for build and play',
  { skip: process.platform === 'win32' || !python }, t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-init-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const project = path.join(root, 'project');
    fs.mkdirSync(project);
    fs.mkdirSync(path.join(root, 'shadow'));
    fs.copyFileSync(path.join(runner, 'run.sh'), path.join(root, 'run.sh'));
    fs.cpSync(path.join(runner, 'sdk'), path.join(root, 'sdk'), { recursive: true });
    // Stop at the adapter boundary, before running generators or the game.
    fs.writeFileSync(path.join(root, 'stage.py'), '# No game source required for adapter initialization');
    for (const action of ['build', 'play']) {
      fs.writeFileSync(path.join(root, 'shadow', action + '.sh'),
        '[[ $orre_host == xd && $orre_id == shadow-legacy ]] || exit 3\nexit 0\n');
      execFileSync('bash', ['run.sh', action, project, 'b'.repeat(40), 'shadow'], { cwd: root });
    }
  });

test('Shadow updates share only matching immutable packs and recheck scenery against the new tree', { skip: !python }, t => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'Shadow update ')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const managed = path.join(home, 'managed');
  const commit = 'a'.repeat(40), old = path.join(managed, commit), current = path.join(managed, 'b'.repeat(40));
  const file = (root, name) => path.join(root, 'preview', name);
  for (const root of [old, current]) {
    fs.mkdirSync(path.join(root, 'preview'), { recursive: true });
    fs.mkdirSync(path.join(root, 'src'));
  }
  fs.writeFileSync(file(old, '.launcher-build'), commit);
  const run = (name, key) => execFileSync(python, ['-I', '-B', path.join(runner, 'shadow/reuse.py'), current, commit, name, key],
    { env: { ...process.env, LEGACY_XD: path.join(home, 'XD.iso'), LEGACY_COLO: path.join(home, 'Colosseum.iso') } });
  const key = 'f'.repeat(64);
  fs.writeFileSync(file(old, 'pokemon.bin'), 'old models');
  fs.writeFileSync(file(old, '.pokemon.sources'), key);
  run('pokemon', '0'.repeat(64));
  assert.equal(fs.existsSync(file(current, 'pokemon.bin')), false);
  run('pokemon', key);
  assert.equal(fs.statSync(file(current, 'pokemon.bin')).ino, fs.statSync(file(old, 'pokemon.bin')).ino);
  fs.writeFileSync(file(current, '.pokemon.sources'), 'another stamp');
  assert.equal(fs.readFileSync(file(old, '.pokemon.sources'), 'utf8'), key);
  const script = path.join(current, 'src', 'fingerprint.py');
  fs.writeFileSync(script, `import hashlib,pathlib,sys
print(hashlib.sha256(pathlib.Path(sys.argv[2]).read_bytes() + sys.argv[3].encode()).hexdigest())
`);
  fs.writeFileSync(path.join(old, 'src', 'fingerprint.py'), 'raise RuntimeError("never run old code")');
  const stamp = root => execFileSync(python, ['-I', '-B', script, '--list', file(root, '.places.inputs'), '=' + root], { encoding: 'utf8' });
  fs.writeFileSync(path.join(old, 'src', 'map'), '123');
  // Windows may spell the parent as RUNNER~1 while Python resolves its long
  // name. Exercise a second spelling on every platform, including Linux.
  const alias = path.join(home, 'alias');
  fs.symlinkSync(managed, alias, process.platform === 'win32' ? 'junction' : 'dir');
  fs.writeFileSync(file(old, '.places.inputs'), 'f ' + path.join(alias, commit, 'src', 'map') + '\n');
  fs.writeFileSync(file(old, 'places.bin'), 'map pack');
  fs.writeFileSync(file(old, '.places.sources'), stamp(old));
  fs.writeFileSync(path.join(current, 'src', 'map'), '234');
  run('places', current);
  assert.equal(fs.existsSync(file(current, 'places.bin')), false);
  fs.writeFileSync(path.join(current, 'src', 'map'), '123');
  run('places', current);
  assert.equal(fs.readFileSync(file(current, '.places.sources'), 'utf8').trim(), stamp(current).trim());
  fs.unlinkSync(file(old, 'places.bin'));
  assert.equal(fs.readFileSync(file(current, 'places.bin'), 'utf8'), 'map pack');
});
