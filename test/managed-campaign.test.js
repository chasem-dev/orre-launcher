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

test('the launcher and bundled SDK accept the same Beta 2 and Beta 3 projects', { skip: !python }, t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'campaign-pins-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/game.c'), '// fixture');
  const listing = { id: 'test-quest', repository: 'https://github.com/example/quest.git', engine: 'xd', enabled: true };
  const record = { repository: listing.repository, branch: 'main', commit: 'a'.repeat(40) };
  const resolve = () => require('../src/project-releases').resolve({ ...listing, channel: 'beta' }, record);
  for (const sdkRelease of ['1.0.0-beta.2', '1.0.0-beta.3', '1.0.0-beta.1', '1.0.0-beta.4', '1.0.0']) {
    record.manifest = { id: listing.id, name: 'Test Quest', version: '1.0.0', status: 'development',
      engine: 'xd', recipe: 'game', sdkVersion: 1, sdkRelease, inputs: { check: [], build: ['xd'], play: ['xd'] }, outputs: [] };
    fs.writeFileSync(path.join(root, 'orre.json'), JSON.stringify(record.manifest));
    const result = spawnSync(python, ['-I', '-B', 'sdk/sdk.py', 'engine', root], { cwd: runner, encoding: 'utf8' });
    if (['1.0.0-beta.2', '1.0.0-beta.3'].includes(sdkRelease)) {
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
