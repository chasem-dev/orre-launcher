'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const legacy = require('../src/shadow-legacy');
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
    write(path.join(paths.root, 'src', 'play.sh'), 'ok');
  }
  write(path.join(paths.root, '.git', 'HEAD'), legacy.source.commit);
  // The managed toolchain only supplies MSYS2_ROOT when the installation exists.
  write(path.join(paths.tools, 'msys64', 'usr', 'bin', 'bash.exe'), 'fixture');
  write(path.join(paths.tools, 'ready.json'), '{}');
  return { home, config, paths, outputs, write };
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
    assert.deepEqual(args, ['src/build.sh']);
    assert.equal(options.cwd, paths.root);
    assert.equal(options.env.LEGACY_3DS, config.usumRom.replaceAll('\\', '/'));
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
      assert.deepEqual(args, ['src/play.sh']);
      assert.equal(env.LEGACY_XD, config.rom.replaceAll('\\', '/'));
      assert.equal(env.LEGACY_COLO, config.games.colosseum.rom.replaceAll('\\', '/'));
      assert.equal(env.LEGACY_PROFILE, paths.profile.replaceAll('\\', '/'));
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
  assert.equal(env.LEGACY_3DS, "D:/Orre's Games & Saves/Ultra Moon.3ds");
  legacy.script(paths.root, env, 'build', (command, args, options) => {
    assert.equal(command, path.win32.join(msys, 'usr', 'bin', 'bash.exe'));
    assert.equal(options.argv0, 'bash');
    assert.equal(options.cwd, paths.root);
    assert.deepEqual(args, ['src/build.sh']);
  }, 'win32');
});
