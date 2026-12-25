'use strict';

// Shadow Legacy consumes both discs and builds its own XD engine. It never owns
// either port's checkout, memory cards, settings overlays or update channel.
const fs = require('node:fs');
const path = require('node:path');
const games = require('./games');
const port = require('./port');
const usum = require('./usum-rom');
const game = require('./game-version');
const tools = require('./build-tools');
const { prepareFromUpstream } = require('../scripts/bootstrap-build-tools');

const source = {
  repository: 'https://git.softwareauralabs.com/chase/shadow-legacy.git',
  commit: 'ef56cd532edf1c9942cd7355d0a97f19a7dab813'
};
const inputs = ['colosseum', 'xd', 'ultra'];
const playLabel = 'Play Pokémon Shadow Legacy';

function folders(userData) {
  const home = path.join(userData, 'shadow-legacy');
  const root = path.join(home, source.commit.slice(0, 10));
  return { root, marker: path.join(root, 'preview', '.launcher-build'), profile: path.join(home, 'profile'),
    deps: path.join(home, 'deps'), tools: path.join(home, 'tools-' + tools.platformId()) };
}

function validate(kind, file) {
  if (!inputs.includes(kind)) throw new Error('Unknown Shadow Legacy game file.');
  if (kind !== 'ultra') return port.validateRom(file, kind);
  const rom = usum.validate(file);
  if (!rom.ultra) throw new Error('Choose Ultra Sun or Ultra Moon. Sun and Moon lack the last five Pokémon.');
  if (rom.warning) throw new Error(rom.warning);
  return rom.file;
}

function files(config) {
  const all = games.allFields(config);
  return Object.fromEntries(inputs.map(kind => {
    const file = config.legacyFiles?.[kind] || (kind === 'ultra' ? config.usumRom : all[kind]?.rom);
    if (!file) return [kind, {}];
    try { return [kind, { file: validate(kind, file) }]; }
    catch (error) { return [kind, { error: error.message }]; }
  }));
}

function complete(root) {
  const exe = process.platform === 'win32' ? 'shadow-legacy-xd.exe' : 'shadow-legacy-xd';
  return [exe, 'depot.bin', 'places.bin', 'pokemon.bin', 'walks.bin', 'item-icons/item-icons-version.txt']
    .every(name => fs.statSync(path.join(root, 'preview', name), { throwIfNoEntry: false })?.size > 0);
}

function installed(paths) {
  try {
    return fs.readFileSync(paths.marker, 'utf8') === source.commit && game.gitRevision(paths.root) === source.commit &&
      fs.existsSync(path.join(paths.root, 'src', 'play.sh')) && complete(paths.root);
  } catch { return false; }
}

function status(paths, config) {
  const chosen = files(config);
  const discs = Boolean(chosen.colosseum.file && chosen.xd.file);
  return { files: chosen, installed: installed(paths), canBuild: discs && Boolean(chosen.ultra.file), discs };
}

// The launcher's copy of this revision needs the glibc declaration of strcasestr
// before the first include in checks.c. GCC 14+ rejects the implicit declaration.
function prepareSource(root) {
  // scenery.sh splits pkg-config's output on spaces. The private compiler
  // already searches its own include and library paths, including on macOS.
  const scenery = path.join(root, 'src', 'scenery.sh');
  fs.writeFileSync(scenery, fs.readFileSync(scenery, 'utf8').replace(/^read -r -a png .*$/m, 'png=(-lpng)'));
  if (process.platform !== 'linux') return;
  const checks = path.join(root, 'src', 'checks.c');
  fs.writeFileSync(checks, '#define _GNU_SOURCE\n' + fs.readFileSync(checks, 'utf8'));
}

function environment(paths, selected, building, platform = process.platform, base = process.env) {
  const env = tools.environmentAtRoot(paths.tools, base, platform, 'ucrt64');
  const native = file => platform === 'win32' ? file.replaceAll('\\', '/') : file;
  env.LEGACY_COLO = native(selected.colosseum.file);
  env.LEGACY_XD = native(selected.xd.file);
  env.LEGACY_PROFILE = native(paths.profile);
  if (building) {
    env.LEGACY_3DS = native(selected.ultra.file);
    env.LEGACY_DEPS = native(paths.deps);
    env.GIT_TERMINAL_PROMPT = '0';
    // The game's venv supplies its own Zig compiler. The art generators
    // load Cairo by name and compile PNG helpers outside CMake.
    if (platform !== 'win32') {
      const lib = path.join(paths.tools, 'env', 'lib');
      const key = platform === 'darwin' ? 'DYLD_FALLBACK_LIBRARY_PATH' : 'LD_LIBRARY_PATH';
      env[key] = [lib, env[key]].filter(Boolean).join(':');
      if (platform === 'darwin') {
        env.CPATH = path.join(paths.tools, 'env', 'include');
        env.LIBRARY_PATH = lib;
      }
    }
  }
  return env;
}

function script(root, env, name, run, platform = process.platform) {
  // Invoke src directly. Git on Windows may check out the top-level symlinks as text files.
  const windows = platform === 'win32';
  const command = windows ? path.win32.join(env.MSYS2_ROOT, 'usr', 'bin', 'bash.exe') : 'bash';
  const playing = name === 'play';
  return run(command, [`src/${name}.sh`], { cwd: root, env, argv0: 'bash' },
    playing ? playLabel : 'Build Shadow Legacy', playing);
}

async function build(paths, config, { run, capture, stopped, progress }) {
  const { canBuild, files } = status(paths, config);
  if (!canBuild) throw new Error('Choose both US discs and a decrypted Ultra Sun or Ultra Moon ROM first.');
  if (!(process.platform === 'win32' && process.env.COLO_MSYS2_ROOT) &&
      !fs.existsSync(path.join(paths.tools, 'ready.json')))
    await prepareFromUpstream(null, { legacyRoot: paths.tools, run, progress });
  const env = environment(paths, files, true);
  if (process.platform === 'win32') {
    // Git for Windows may otherwise turn executable shell scripts into CRLF files.
    env.GIT_CONFIG_COUNT = '1';
    env.GIT_CONFIG_KEY_0 = 'core.autocrlf';
    env.GIT_CONFIG_VALUE_0 = 'false';
  }
  if (!fs.existsSync(paths.root)) {
    try {
      await game.checkoutSource(paths.root, source, 'Shadow Legacy', { run, capture, env, stopped }, prepareSource);
    } catch (error) {
      if (/authentication failed|could not read Username|repository .*not found|access denied|403/i.test(error.message))
        throw new Error('Git could not download Shadow Legacy. Check your connection and access to the Shadow Legacy repository on GitLab.');
      throw error;
    }
  }
  if (game.gitRevision(paths.root) !== source.commit) throw new Error('The Shadow Legacy checkout does not match this release.');
  // Incremental builds replace assets in place. A stopped or failed build
  // must be resumed before any of those files can be played together.
  fs.rmSync(paths.marker, { force: true });
  await script(paths.root, env, 'build', run);
  if (!complete(paths.root)) throw new Error('Shadow Legacy did not finish installing. Build again to resume.');
  fs.writeFileSync(paths.marker, source.commit);
}

async function play(paths, config, { run, bindings, settingsFile }) {
  if (!installed(paths)) throw new Error('Build Shadow Legacy first.');
  // Play needs only the two discs. Avoid reading or depending on the cartridge again.
  const all = games.allFields(config);
  const selected = {};
  for (const id of ['colosseum', 'xd'])
    selected[id] = { file: validate(id, config.legacyFiles?.[id] || all[id]?.rom) };
  const s = config.settings;
  const env = { ...environment(paths, selected, false), ...bindings,
    COLO_SETTINGS_SAVE: settingsFile, COLO_VOLUME: String(s.volumeMaster), COLO_MUSIC_VOLUME: String(s.volumeMusic),
    COLO_SFX_VOLUME: String(s.volumeEffects), SMS_GX_SCALE: String(s.resolution), SMS_MSAA: String(s.msaa),
    SMS_FULLSCREEN: s.fullscreen ? '1' : '0', COLO_SOFT_RESET: 'restart' };
  while ((await script(paths.root, env, 'play', run))?.softReset) { /* restart after B+X+Start */ }
}

module.exports = { source, inputs, playLabel, folders, validate, status, environment, script, build, play };
