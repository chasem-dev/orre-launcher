'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const expanded = require('../src/expanded');
// Use a fixed fixture so disabling or removing a listing doesn't break the suite.
const shadow = { id: 'shadow-legacy', name: 'Shadow Legacy', enabled: true, commit: 'a'.repeat(40),
  repository: 'https://gitlab.com/test/shadow-legacy.git', version: '0.1.0', status: 'early-access',
  sdkRelease: '1.0.0-beta.1', build: ['colosseum', 'xd', 'ultra'], play: ['colosseum', 'xd'] };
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
  const manifest = { sdkVersion: 1, sdkRelease: '1.0.0-beta.1', id: 'shadow-legacy', name: 'Shadow Legacy', version: '0.1.0',
    status: 'early-access', engine: 'xd', recipe: 'campaign',
    inputs: { check: ['colosseum', 'xd'], build: ['colosseum', 'xd', 'ultra'], play: ['colosseum', 'xd'] },
    outputs: ['pokemon.bin', 'walks.bin', 'places.bin', 'depot.bin', 'item-icons/item-icons-version.txt'] };
  write(path.join(paths.root, 'orre.json'), JSON.stringify(manifest));
  write(path.join(paths.root, 'src/orre-sdk/VERSION'), manifest.sdkRelease + '\n');
  for (const file of ['orre', 'src/build.sh', 'src/play.sh', 'src/orre-sdk/sdk.py', 'src/orre-sdk/campaign.sh',
    'src/orre-sdk/xd.sh', 'src/orre-sdk/sync_tree.py']) write(path.join(paths.root, file), 'ok');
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
    assert.deepEqual(args, ['orre', 'build']);
    assert.equal(options.cwd, paths.root);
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
      assert.equal(cwd, paths.root);
      assert.deepEqual(args, ['orre', 'play']);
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
    assert.equal(options.cwd, paths.root);
    assert.deepEqual(args, ['orre', 'build']);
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

test('Play requires the SDK entry point and every declared output, including nested files', t => {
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
  fs.unlinkSync(path.join(paths.root, 'orre'));
  assert.equal(legacy.status(paths, config).installed, false);
});

test('a missing or mismatched SDK release disables Play and blocks the build before any scripts run', async t => {
  const { config, paths, write, outputs } = fixture(t);
  t.mock.method(require('../src/usum-rom'), 'validate', file => ({ file, ultra: true }));
  config.usumRom = 'ultra.3ds';
  outputs();
  write(paths.marker, legacy.source.commit);
  const version = path.join(paths.root, 'src/orre-sdk/VERSION');
  for (const value of ['1.0.0-beta.2', null]) {
    if (value) write(version, value);
    else fs.unlinkSync(version);
    assert.equal(legacy.status(paths, config).installed, false);
    await assert.rejects(legacy.build(paths, config, { run: () => assert.fail('ran project code') }), /Expected Orre SDK/);
  }
});
