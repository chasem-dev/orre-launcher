'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const expanded = require('../src/expanded');
// Use a fixed fixture so disabling or removing a listing doesn't break the suite.
const shadow = { id: 'shadow-legacy', name: 'Shadow Legacy', enabled: true, commit: 'e6069c9bbfb9114682800ff7fb90115f5e1b1fe1',
  repository: 'https://git.softwareauralabs.com/chase/shadow-legacy.git', version: '0.1.0', status: 'early-access',
  sdkRelease: '1.0.0-beta.2', build: ['colosseum', 'xd', 'ultra'], play: ['colosseum', 'xd'] };
const legacy = expanded.create(shadow);
const portable = require('../src/portable');
const port = require('../src/port');
const { gcm } = require('./disc-fixture');

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "Orre's games "));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  function write(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
    return file;
  }
  const paths = legacy.folders(home);
  const config = { game: 'xd', rom: write(path.join(home, 'XD.iso'), gcm('GXXE01')),
    games: { colosseum: { rom: write(path.join(home, 'Colosseum.gcm'), gcm()) } },
    settings: port.normalizeSettings({ volumeMusic: 45 }), legacyFiles: {} };
  function outputs() {
    for (const item of [process.platform === 'win32' ? 'shadow-legacy-xd.exe' : 'shadow-legacy-xd',
      'pokemon.bin', 'walks.bin', 'places.bin', 'depot.bin', 'item-icons/item-icons-version.txt'])
      write(path.join(paths.root, 'preview', item), 'ok');
  }
  const manifest = { sdkVersion: 1, sdkRelease: '1.0.0-beta.2', id: 'shadow-legacy', name: 'Shadow Legacy', version: '0.1.0',
    status: 'early-access', engine: 'xd', recipe: 'game',
    inputs: { check: ['colosseum', 'xd'], build: ['colosseum', 'xd', 'ultra'], play: ['colosseum', 'xd'] },
    outputs: ['pokemon.bin', 'walks.bin', 'places.bin', 'depot.bin', 'item-icons/item-icons-version.txt'] };
  write(path.join(paths.root, 'orre.json'), JSON.stringify(manifest));
  write(path.join(paths.root, '.git', 'HEAD'), legacy.source.commit);
  // The managed toolchain only supplies MSYS2_ROOT when the installation exists.
  write(path.join(paths.tools, 'msys64', 'usr', 'bin', 'bash.exe'), 'fixture');
  write(path.join(paths.tools, 'ready.json'), '{}');
  return { home, config, paths, outputs, write, manifest };
}

test('Shadow Legacy can use either active game and keeps its own file selections portable', t => {
  const { home, config, paths } = fixture(t);
  const { files, discs, canBuild } = legacy.status(paths, config);
  assert.equal(discs, true);
  assert.equal(canBuild, false);
  assert.equal(files.xd.file, config.rom);
  assert.equal(files.colosseum.file, config.games.colosseum.rom);
  config.legacyFiles.xd = config.games.colosseum.rom;
  assert.match(legacy.status(paths, config).files.xd.error, /Colosseum/);
  assert.equal(legacy.status(paths, config).discs, false);
  assert.equal(config.game, 'xd');
  const stored = portable.storedPaths(config, home);
  assert.equal(stored.legacyFiles.xd, 'Colosseum.gcm');
  assert.deepEqual(portable.resolvedPaths(stored, home), config);
  assert.throws(() => legacy.validate('other', config.rom), /Unknown/);
});

test('builds validate all inputs and publish only a complete build at the requested pin', async t => {
  const { config, paths, outputs, write } = fixture(t);
  await assert.rejects(legacy.build(paths, config, {}), /Ultra Sun/);
  t.mock.method(require('../src/usum-rom'), 'validate', file => ({ file, ultra: true }));
  config.usumRom = path.join(paths.root, "Trainer's Ultra Moon.3ds");
  await assert.rejects(legacy.build(paths, config, { run: async () => {} }), /finish installing/);
  assert.equal(legacy.status(paths, config).installed, false);
  await legacy.build(paths, config, { run: async (_command, args, options, label, isGame) => {
    assert.deepEqual(args, ['--noprofile', '--norc', './run.sh', 'build', paths.root.replaceAll('\\', '/'), shadow.commit, 'shadow']);
    assert.equal(options.cwd, path.resolve(__dirname, '../scripts/managed'));
    assert.equal(options.env.ORRE_ULTRA, config.usumRom.replaceAll('\\', '/'));
    assert.equal(options.env.ORRE_MANAGED_PNG, '1');
    assert.equal(options.env.ORRE_DEPS, paths.deps.replaceAll('\\', '/'));
    assert.equal(label, 'Build Shadow Legacy');
    assert.equal(isGame, false);
    outputs();
  } });
  assert.equal(legacy.status(paths, config).installed, true);
  await assert.rejects(legacy.build(paths, config, { run: async () => { throw new Error('Stopped'); } }), /Stopped/);
  assert.equal(legacy.status(paths, config).installed, false);
  write(path.join(paths.root, '.git', 'HEAD'), '0'.repeat(40));
  await assert.rejects(legacy.build(paths, config, {}), /checkout/);
});

test('play uses the campaign profile and both discs without building or requiring a 3DS image', async t => {
  const { config, paths, outputs, write } = fixture(t);
  await assert.rejects(legacy.play(paths, config, {}), /Build/);
  outputs();
  write(paths.marker, legacy.source.commit);
  let launches = 0;
  await legacy.play(paths, config, { settingsFile: 'sound.json', bindings: { COLO_BINDINGS: 'pad.txt' },
    run: async (_command, args, { cwd, env }, label, isGame) => {
      assert.equal(cwd, path.resolve(__dirname, '../scripts/managed'));
      assert.deepEqual(args, ['--noprofile', '--norc', './run.sh', 'play', paths.root.replaceAll('\\', '/'), shadow.commit, 'shadow']);
      assert.equal(env.ORRE_XD, config.rom.replaceAll('\\', '/'));
      assert.equal(env.ORRE_COLOSSEUM, config.games.colosseum.rom.replaceAll('\\', '/'));
      assert.equal(env.ORRE_PROFILE, paths.profile.replaceAll('\\', '/'));
      assert.equal(env.COLO_MUSIC_VOLUME, '45');
      assert.equal(env.COLO_BINDINGS, 'pad.txt');
      assert.equal(label, legacy.playLabel);
      assert.equal(isGame, true);
      return { softReset: ++launches === 1 };
    } });
  assert.equal(launches, 2);
  fs.unlinkSync(config.rom);
  await assert.rejects(legacy.play(paths, config, {}), /disc file/);
});

test('Windows resolves managed UCRT64 tools and passes relative script arguments without shell interpolation', t => {
  const { paths, config } = fixture(t);
  const selected = legacy.status(paths, config).files;
  selected.ultra = { file: "D:\\Orre's Games & Saves\\Ultra Moon.3ds" };
  const env = legacy.environment(paths, selected, true, 'win32', { Path: 'C:\\Windows' });
  const msys = path.join(paths.tools, 'msys64');
  assert.equal(env.MSYSTEM, 'UCRT64');
  assert.equal(env.MSYS2_ROOT, msys);
  assert.equal(env.PATH.split(';')[0], path.join(msys, 'ucrt64', 'bin'));
  assert.equal(env.ORRE_ULTRA, "D:/Orre's Games & Saves/Ultra Moon.3ds");
  legacy.script(paths.root, env, 'build', (command, args, options) => {
    assert.equal(command, path.win32.join(msys, 'usr', 'bin', 'bash.exe'));
    assert.equal(options.argv0, 'bash');
    assert.equal(options.cwd, path.resolve(__dirname, '../scripts/managed'));
    assert.deepEqual(args, ['--noprofile', '--norc', './run.sh', 'build', paths.root.replaceAll('\\', '/'), shadow.commit, 'shadow']);
  }, 'win32');
});

test('rejects unsupported SDK projects and mismatched requirements before running any project code', async t => {
  const { config, paths, write, manifest } = fixture(t);
  t.mock.method(require('../src/usum-rom'), 'validate', file => ({ file, ultra: true }));
  config.usumRom = 'ultra.3ds';
  for (const patch of [{ sdkVersion: 2 }, { sdkRelease: '1.0.0' }, { id: 'another' }, { recipe: 'script' }, { engine: 'other' },
    { inputs: { ...manifest.inputs, play: ['xd'] } }, { inputs: { ...manifest.inputs, build: ['xd', 'xd', 'ultra'] } },
    { outputs: ['../escape'] }, { outputs: ['/absolute'] }, { outputs: ['C:\\unsafe'] }]) {
    write(path.join(paths.root, 'orre.json'), JSON.stringify({ ...manifest, ...patch }));
    await assert.rejects(legacy.build(paths, config, { run: () => assert.fail('ran project code') }), /Orre SDK/);
  }
});

test('Play requires every output but no project entry point', t => {
  const { config, paths, outputs, write, manifest } = fixture(t);
  outputs();
  write(paths.marker, legacy.source.commit);
  manifest.outputs.push('art/wes.pkx');
  write(path.join(paths.root, 'orre.json'), JSON.stringify(manifest));
  assert.equal(legacy.status(paths, config).installed, false);
  const file = write(path.join(paths.root, 'preview/art/wes.pkx'), '');
  assert.equal(legacy.status(paths, config).installed, false);
  write(file, 'ok');
  assert.equal(legacy.status(paths, config).installed, true);
  for (const item of ['orre', 'src/build.sh', 'src/play.sh', 'local.env', 'src/orre-sdk/sdk.py'])
    write(path.join(paths.root, item), 'exit 73');
  assert.equal(legacy.status(paths, config).installed, true);
});

test('the first-party adapter cannot be assigned to a different revision or repository', () => {
  for (const patch of [{ engine: 'colosseum' }, { commit: 'f'.repeat(40) }, { repository: 'https://github.com/test/campaign.git' },
    { sdkRelease: '1.0.0-beta.1' }, { id: 'rogue' }])
    assert.throws(() => expanded.create({ ...shadow, ...patch }), /Invalid Orre Expanded/);
});

test('the previous build prompts an upgrade across identical versions and never authorizes play', async t => {
  const { config, paths, outputs, write, manifest } = fixture(t);
  const old = '0e0b76b312c8f805a52ff1cd90deeca795eca3ea';
  const previous = path.join(path.dirname(paths.root), old);
  const save = write(path.join(paths.profile, 'data', 'campaign.sav'), 'saved at Gateon');
  const status = () => legacy.status(paths, config);
  write(path.join(previous, '.git', 'HEAD'), old);
  write(path.join(previous, 'orre.json'), JSON.stringify(manifest));
  write(path.join(previous, 'preview', process.platform === 'win32' ? 'shadow-legacy-xd.exe' : 'shadow-legacy-xd'), 'old');
  assert.equal(status().needsUpdate, false, 'unfinished checkout');
  const marker = write(path.join(previous, 'preview', '.launcher-build'), old);
  assert.equal(status().installedCommit, old);
  assert.equal(status().availableCommit, shadow.commit);
  assert.equal(status().installedVersion, status().version);
  assert.equal(status().needsUpdate, true);
  assert.equal(status().installed, false);
  await assert.rejects(legacy.play(paths, config, {}), /Build/);
  t.mock.method(require('../src/usum-rom'), 'validate', file => ({ file, ultra: true }));
  config.usumRom = path.join(paths.root, 'Ultra Moon.3ds');
  await assert.rejects(legacy.build(paths, config, { run: async () => { throw new Error('Interrupted'); } }), /Interrupted/);
  assert.equal(status().needsUpdate, true);
  await legacy.build(paths, config, { run: async (_command, args) => {
    assert.equal(args.at(-2), shadow.commit);
    outputs();
  } });
  assert.equal(status().installedCommit, shadow.commit);
  assert.equal(status().needsUpdate, false);
  assert.equal(status().installed, true);
  assert.equal(fs.readFileSync(save, 'utf8'), 'saved at Gateon');
  assert.equal(fs.readFileSync(marker, 'utf8'), old);
});

test('the bundled SDK starts Shadow Legacy with XD and its existing profile', { skip: process.platform === 'win32' }, t => {
  const { config, paths, write } = fixture(t);
  const exe = write(path.join(paths.root, 'preview', 'shadow-legacy-xd'),
    '#!/bin/sh\nprintf "%s\\n" "$1" "$LEGACY_COLO_DISC" "$XDG_DATA_HOME"\n');
  fs.chmodSync(exe, 0o755);
  const env = legacy.environment(paths, legacy.status(paths, config).files, false);
  const result = legacy.script(paths.root, env, 'play', (command, args, options) =>
    require('node:child_process').execFileSync(command, args, { ...options, encoding: 'utf8' }));
  assert.deepEqual(result.trimEnd().split('\n'), [config.rom, config.games.colosseum.rom, path.join(paths.profile, 'data')]);
});
