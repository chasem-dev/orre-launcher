'use strict';

// Each reviewed campaign has its own pinned checkout, tools and save profile.
const fs = require('node:fs');
const path = require('node:path');
const games = require('./games');
const port = require('./port');
const usum = require('./usum-rom');
const game = require('./game-version');
const storage = require('./shadow-storage');
const tools = require('./build-tools');
const sdk = require('./orre-project');
const { prepareFromUpstream } = require('../scripts/bootstrap-build-tools');

const { inputs, artwork, recipe, engineFor } = require('./project-catalog');

function validate(kind, file) {
  if (!inputs.includes(kind)) throw new Error('Unknown campaign game file.');
  if (kind !== 'ultra') return port.validateRom(file, kind);
  const rom = usum.validate(file);
  if (!rom.ultra) throw new Error('Choose Ultra Sun or Ultra Moon. Sun and Moon lack the last five Pokémon.');
  if (rom.warning) throw new Error(rom.warning);
  return rom.file;
}

function create(campaign, personalKey) {
  if (!campaign.enabled) throw new Error('This campaign is disabled.');
  const source = { repository: campaign.repository, commit: campaign.commit };
  const { name } = campaign;
  const id = personalKey || campaign.id;
  const personal = personalKey ? campaign.repository.slice('https://github.com/'.length, -4) : undefined;
  const engine = engineFor(campaign);
  const isShadow = recipe(campaign) === 'shadow';
  const title = isShadow ? `Pokémon ${name}` : name;
  const playLabel = 'Play ' + title;

  function folders(userData, parent) {
    // Saves stay in the original profile even when the build and tools change drives.
    const original = isShadow ? path.join(userData, id) : path.join(userData, personalKey ? 'personal' : 'expanded', id);
    const install = parent ? path.join(parent, id) : original;
    const root = path.join(install, 'managed', source.commit);
    return { install, root, marker: path.join(root, 'preview', '.launcher-build'), profile: path.join(original, 'profile'),
      deps: path.join(install, 'deps'), tools: path.join(install, 'tools-' + tools.platformId()) };
  }

  // Tool setup replaces directories. Only reuse a custom folder we created for this adventure.
  function prepareInstall(install) {
    const marker = path.join(install, '.orre-adventure');
    if (!fs.existsSync(install)) fs.mkdirSync(install, { mode: 0o700 });
    if (!fs.lstatSync(install).isDirectory()) throw new Error('Choose a different install folder.');
    if (!fs.readdirSync(install).length) fs.writeFileSync(marker, id, { flag: 'wx' });
    else if (!fs.lstatSync(marker, { throwIfNoEntry: false })?.isFile() || fs.readFileSync(marker, 'utf8') !== id)
      throw new Error(`The folder ${install} already contains other files. Choose another location.`);
    fs.accessSync(install, fs.constants.W_OK);
  }

  function selections(config) {
    return isShadow ? config.legacyFiles : config.expandedFiles?.[id];
  }

  function files(config, required = campaign.build) {
    const all = games.allFields(config);
    return Object.fromEntries(required.map(kind => {
      const file = selections(config)?.[kind] || (kind === 'ultra' ? config.usumRom : all[kind]?.rom);
      if (!file) return [kind, {}];
      try { return [kind, { file: validate(kind, file) }]; }
      catch (error) { return [kind, { error: error.message }]; }
    }));
  }

  function installed(paths) {
    try {
      return fs.readFileSync(paths.marker, 'utf8') === source.commit && game.gitRevision(paths.root) === source.commit &&
        sdk.complete(paths.root, sdk.read(paths.root, campaign));
    } catch { return false; }
  }

  // The shelf can show a previous version even with missing packs. Only a
  // complete build can supply cached data. Never run an older checkout.
  function previousBuild(paths, requireOutputs = false) {
    const managed = path.dirname(paths.root);
    let entries;
    try { entries = fs.readdirSync(managed, { withFileTypes: true }); } catch { return null; }
    let last = null;
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === source.commit || !/^[a-f0-9]{40}$/.test(entry.name)) continue;
      const root = path.join(managed, entry.name);
      const marker = path.join(root, 'preview', '.launcher-build');
      try {
        const time = fs.statSync(marker).mtimeMs;
        if (last && time <= last.time) continue;
        if (fs.readFileSync(marker, 'utf8') !== entry.name || game.gitRevision(root) !== entry.name) continue;
        const manifest = JSON.parse(fs.readFileSync(path.join(root, 'orre.json'), 'utf8'));
        if (manifest.id !== campaign.id || typeof manifest.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(manifest.version)) continue;
        if (manifest.engine !== engine || !sdk.complete(root, { id: campaign.id, engine, outputs: [] })) continue;
        if (requireOutputs && (!storage.owned(root) || !Array.isArray(manifest.outputs) ||
            !manifest.outputs.every(file => typeof file === 'string' && file.split('/').every(part => /^[a-z0-9_][a-z0-9_.-]*$/i.test(part))) ||
            !sdk.complete(root, manifest))) continue;
        last = { time, version: manifest.version, commit: entry.name };
      } catch { /* Partial or removed installation. */ }
    }
    return last;
  }

  function status(paths, config) {
    const ready = installed(paths);
    const previous = ready ? null : previousBuild(paths);
    const chosen = files(config);
    const discs = campaign.play.every(key => Boolean(chosen[key].file));
    return { id, name, title, personal, channel: campaign.channel || 'stable', hasArt: Boolean(campaign.logo || campaign.background), version: campaign.version, status: campaign.status, description: campaign.description,
      wraps: campaign.wraps, graphics: campaign.graphics,
      installedVersion: ready ? campaign.version : previous?.version || null,
      installedCommit: ready ? source.commit : previous?.commit || null, availableCommit: source.commit,
      needsUpdate: Boolean(previous), files: chosen, installed: ready, canBuild: campaign.build.every(key => Boolean(chosen[key].file)), discs };
  }

  function environment(paths, selected, building, platform = process.platform, base = process.env) {
    const env = tools.environmentAtRoot(paths.tools, base, platform, 'ucrt64');
    const native = file => platform === 'win32' ? file.replaceAll('\\', '/') : file;
    // Do not inherit unrelated project paths from the process environment.
    for (const key of ['ORRE_XD', 'ORRE_COLOSSEUM', 'ORRE_ULTRA', 'LEGACY_COLO', 'LEGACY_3DS', 'BASH_ENV', 'ENV', 'CDPATH',
      'PYTHONPATH', 'PYTHONHOME', 'NODE_OPTIONS', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_OBJECT_DIRECTORY',
      'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_REPLACE_REF_BASE', 'ORRE_ENGINE_REPO', 'ORRE_TREE', 'ORRE_VENV', 'ORRE_PREVIOUS_SHADOW', 'XD_DECOMP', 'LEGACY_MAC_LIB']) delete env[key];
    if (selected.colosseum) env.ORRE_COLOSSEUM = native(selected.colosseum.file);
    if (selected.xd) env.ORRE_XD = native(selected.xd.file);
    env.ORRE_PROFILE = native(paths.profile);
    // The Mac linker can select the managed libc++ next to the PNG libraries.
    // Pass its directory through bash and set dyld's search path only at game launch.
    if (!building && isShadow && platform === 'darwin') env.LEGACY_MAC_LIB = path.join(paths.tools, 'env', 'lib');
    if (building) {
      if (selected.ultra) env.ORRE_ULTRA = native(selected.ultra.file);
      env.ORRE_DEPS = native(paths.deps);
      env.ORRE_MANAGED_PNG = '1';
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
    return building && isShadow ? port.with3dsConverterJobs(env, platform) : env;
  }

  function script(root, env, action, run, platform = process.platform) {
    return sdk.script(root, env, action, run, action === 'play' ? playLabel : 'Build ' + name, campaign, platform);
  }

  async function clean(paths, options) {
    if (isShadow && installed(paths)) await storage.prune(paths, options);
  }

  async function build(paths, config, { run, capture, stopped, progress, confirmCommunity, cleanup }) {
    const { canBuild, files } = status(paths, config);
    if (!canBuild) throw new Error(campaign.build.includes('ultra')
      ? 'Choose the required US discs and a decrypted Ultra Sun or Ultra Moon ROM first.'
      : 'Choose the required US disc images first.');
    if (campaign.graphics?.includes('light') && process.platform !== 'win32')
      throw new Error('This adventure requires scene lighting, currently available only on Windows.');
    // A new community revision needs its own decision even if its version
    // and declared overrides have not changed. Cancel before touching files.
    if (personalKey && (await confirmCommunity?.({ name, ...source, version: campaign.version,
      wraps: campaign.wraps || [], graphics: campaign.graphics || [] })) !== true) return false;
    if (config.expandedLocations?.[id]) prepareInstall(paths.install);
    // Reclaim older copies before downloading to a nearly full drive. Keep
    // both the last complete build and any progress on the requested one.
    const previous = isShadow && !installed(paths) && previousBuild(paths, true);
    if (previous) await storage.prune(paths, { ...cleanup, previous: previous.commit });
    if (!(process.platform === 'win32' && process.env.COLO_MSYS2_ROOT) &&
        !fs.existsSync(path.join(paths.tools, 'ready.json')))
      await prepareFromUpstream(null, { legacyRoot: paths.tools, run, stopped, progress });
    const env = environment(paths, files, true);
    if (previous) env.ORRE_PREVIOUS_SHADOW = previous.commit;
    if (process.platform === 'win32') {
      // Git for Windows may otherwise turn executable shell scripts into CRLF files.
      env.GIT_CONFIG_COUNT = '1';
      env.GIT_CONFIG_KEY_0 = 'core.autocrlf';
      env.GIT_CONFIG_VALUE_0 = 'false';
    }
    if (!fs.existsSync(paths.root)) {
      try {
        await game.checkoutSource(paths.root, source, name, { run, capture, env, stopped, objectsOnly: true },
          async (root, { git }) => {
            const manifest = await capture(git, ['--no-replace-objects', 'cat-file', 'blob', source.commit + ':orre.json'], root, env);
            sdk.validate(JSON.parse(manifest), campaign);
            fs.writeFileSync(path.join(root, 'orre.json'), manifest, { flag: 'wx' });
          });
      } catch (error) {
        if (/authentication failed|could not read Username|repository .*not found|access denied|403/i.test(error.message))
          throw new Error(`Git could not download ${name}. Check your connection and access to the public repository.`);
        throw error;
      }
    }
    if (game.gitRevision(paths.root) !== source.commit) throw new Error(`The ${name} checkout does not match this release.`);
    const project = sdk.read(paths.root, campaign);
    // Incremental builds replace assets in place. A stopped or failed build
    // must be resumed before any of those files can be played together.
    fs.rmSync(paths.marker, { force: true });
    await script(paths.root, env, 'build', run);
    if (!sdk.complete(paths.root, project)) throw new Error(`${name} did not finish installing. Build again to resume.`);
    fs.writeFileSync(paths.marker, source.commit);
    await clean(paths, cleanup);
    return true;
  }

  async function play(paths, config, { run, bindings, settingsFile }) {
    if (!installed(paths)) throw new Error(`Build ${name} first.`);
    const selected = files(config, campaign.play);
    for (const key of campaign.play) {
      if (!selected[key].file) throw new Error(selected[key].error || 'Choose the required disc file first.');
    }
    const s = config.settings;
    const env = { ...environment(paths, selected, false), ...bindings,
      COLO_SETTINGS_SAVE: settingsFile, COLO_VOLUME: String(s.volumeMaster), COLO_MUSIC_VOLUME: String(s.volumeMusic),
      COLO_SFX_VOLUME: String(s.volumeEffects), SMS_GX_SCALE: String(s.resolution), SMS_MSAA: String(s.msaa),
      SMS_FULLSCREEN: s.fullscreen ? '1' : '0', COLO_SOFT_RESET: 'restart' };
    while ((await script(paths.root, env, 'play', run))?.softReset) { /* restart after B+X+Start */ }
  }

  return { id, name, title, engine, version: campaign.version, source, artwork: fetch => artwork(campaign, fetch), inputs: campaign.build, playLabel, folders, prepareInstall, validate, status, environment, script, build, play, clean };
}

module.exports = { create, validate };
