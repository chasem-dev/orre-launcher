'use strict';

// Only launcher maintainers can publish shelf listings. Personal GitHub
// adventures stay in a separate local registry and cannot use the Shadow adapter.
const fs = require('node:fs');
const path = require('node:path');
const url = 'https://raw.githubusercontent.com/chasem-dev/orre-launcher/main/projects.json';
const inputs = ['colosseum', 'xd', 'ultra'];
const limit = 256 * 1024;
const sdkReleases = new Set(['1.0.0-beta.2', '1.0.0-beta.3', '1.0.0-beta.4']);
const shadowRepo = 'https://git.softwareauralabs.com/chase/shadow-legacy.git';

function engineFor({ engine = 'xd' }) {
  check(engine === 'xd' || engine === 'colosseum', 'unsupported engine');
  return engine;
}

// An adventure cannot select an adapter or change its repository or engine.
function isShadow(item) {
  if (item.id !== 'shadow-legacy' && item.repository !== shadowRepo) return false;
  check(engineFor(item) === 'xd' && item.id === 'shadow-legacy' && item.repository === shadowRepo,
    'invalid Shadow Legacy listing');
  return true;
}

function validHash(value) {
  return typeof value === 'string' && /^[a-f0-9]{40}$/.test(value) && !/^0+$/.test(value);
}

function recipe(item) {
  check(sdkReleases.has(item.sdkRelease), 'unsupported SDK release');
  check(validHash(item.commit), 'use a full commit SHA');
  if (!isShadow(item)) return 'campaign';
  check(validHash(item.sourceTree), 'Shadow Legacy needs an approved source tree');
  return 'shadow';
}

function check(ok, reason) {
  if (!ok) throw new Error('Invalid Orre Expanded catalog: ' + reason);
}

function validId(id) {
  return typeof id === 'string' && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id) && id.length <= 64 &&
    !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9]|colosseum|xd|legacy|constructor)$/.test(id);
}

function checkRepository(repository) {
  check(typeof repository === 'string' && repository.length <= 300 &&
    /^https:\/\/(?:github\.com|gitlab\.com|git\.softwareauralabs\.com)\/(?:[\w-][\w.-]*\/)+[\w-][\w.-]*\.git$/.test(repository),
    'use a public HTTPS GitHub or GitLab clone URL ending in .git');
  if (repository.startsWith('https://github.com/')) check(repository.split('/').length === 5, 'invalid GitHub repository');
}

function rawBase(repository, commit) {
  checkRepository(repository);
  check(validHash(commit), 'use a full commit SHA');
  const base = repository.slice(0, -4);
  return base.startsWith('https://github.com/')
    ? base.replace('https://github.com/', 'https://raw.githubusercontent.com/') + '/' + commit
    : base + '/-/raw/' + commit;
}

function validInputs(keys, engine) {
  if (!Array.isArray(keys)) return false;
  if (engine === 'colosseum') return keys.length === 1 && keys[0] === engine;
  return keys.length === new Set(keys).size && keys.includes(engine) &&
    keys.every(key => inputs.includes(key));
}

function checkArtwork({ logo, background }) {
  for (const file of [logo, background]) {
    check(file === undefined || (typeof file === 'string' && file.length <= 160 && !/^(discs|preview)\//i.test(file) &&
      /^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.png$/i.test(file)), 'expected a relative PNG path');
  }
}

function validate(catalog) {
  check(Number.isSafeInteger(catalog?.revision) && catalog.revision > 0, 'expected a positive revision');
  check(Array.isArray(catalog.projects) && catalog.projects.length <= 100, 'expected a projects list');
  const ids = new Set();
  for (const item of catalog.projects) {
    check(validId(item?.id) && !ids.has(item.id), 'invalid or duplicate project ID');
    ids.add(item.id);
    checkRepository(item.repository);
    check(typeof item.enabled === 'boolean', 'set enabled to true or false');
    check(Object.keys(item).every(key => ['id', 'repository', 'enabled', 'engine', 'channel', 'description', 'logo', 'background'].includes(key)),
      'only list repositories and artwork here, release details come from orre.json');
    check(item.engine === 'xd' || item.engine === 'colosseum', 'unsupported engine');
    check(item.channel === undefined || item.channel === 'beta' || item.channel === 'stable', 'unsupported channel');
    isShadow(item);
    check(item.description === undefined || (typeof item.description === 'string' && item.description.length <= 160),
      'invalid description');
    checkArtwork(item);
  }
  return catalog;
}

// Check the declaration here. The bundled SDK checks the actual compiled
// functions against this game's symbols before linking the executable.
function engineOptions(manifest) {
  const { wraps = [], graphics = [] } = manifest;
  if (manifest.wraps !== undefined || manifest.graphics !== undefined)
    check(manifest.sdkRelease === '1.0.0-beta.4' && manifest.id !== 'shadow-legacy',
      'engine options require a registered SDK Beta 4 game');
  check(Array.isArray(wraps) && wraps.length <= 256 && new Set(wraps).size === wraps.length &&
    wraps.every(name => typeof name === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,199}$/.test(name)),
    'invalid engine overrides');
  check(Array.isArray(graphics) && new Set(graphics).size === graphics.length &&
    graphics.every(name => name === 'vulkan' || name === 'light') &&
    (!graphics.includes('light') || (manifest.engine === 'xd' && graphics.includes('vulkan'))),
    'invalid graphics options');
  return { wraps: [...wraps], graphics: [...graphics] };
}

// Only pick the fields the SDK defines. The manifest has no say in the
// repository, selected commit, source tree or enabled state.
function resolveProject(listing, { commit, sourceTree }, manifest) {
  validate({ revision: 1, projects: [listing] });
  check(manifest?.id === listing.id && manifest.engine === listing.engine, 'campaign ID or engine changed');
  checkArtwork(manifest);
  const options = engineOptions(manifest);
  const item = { ...listing, commit, sourceTree, name: manifest.name, version: manifest.version,
    logo: manifest.logo ?? listing.logo, background: manifest.background ?? listing.background,
    status: manifest.status, sdkRelease: manifest.sdkRelease, build: manifest.inputs?.build, play: manifest.inputs?.play };
  if (manifest.wraps !== undefined) item.wraps = options.wraps;
  if (manifest.graphics !== undefined) item.graphics = options.graphics;
  check(typeof item.name === 'string' && item.name.trim() && item.name.length <= 65 && !/[\x00-\x1f]/.test(item.name),
    'invalid name');
  check(typeof item.version === 'string' && /^\d{1,12}\.\d{1,12}\.\d{1,12}$/.test(item.version), 'invalid campaign version');
  check(['development', 'early-access', 'stable'].includes(item.status), 'invalid status');
  recipe(item);
  const engine = engineFor(item);
  check(validInputs(item.build, engine) && validInputs(item.play, engine) && !item.play.includes('ultra') &&
    item.play.every(key => item.build.includes(key)), 'invalid image requirements');
  return item;
}

function decode(bytes) {
  check(bytes.length <= limit, 'too large');
  return validate(JSON.parse(bytes.toString('utf8')));
}

function cached(file, bundled) {
  try {
    const fromDisk = decode(fs.readFileSync(file));
    if (fromDisk.revision > bundled.revision) return fromDisk;
  } catch { /* No usable cache. */ }
  return bundled;
}

async function bytes(response, maximum) {
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    check(length <= maximum, 'too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// Artwork is optional and comes from the same commit as the manifest. No arbitrary
// URLs or markup go to the renderer. Missing files leave the text title intact.
async function artwork(project, fetch) {
  checkArtwork(project);
  const base = rawBase(project.repository, project.commit);
  async function image(file) {
    if (!file) return null;
    try {
      const response = await fetch(base + '/' + file, { redirect: 'error', credentials: 'omit',
        signal: AbortSignal.timeout(8000) });
      const data = await bytes(response, 8 * 1024 * 1024);
      if (data.length < 33 || data.toString('hex', 0, 16) !== '89504e470d0a1a0a0000000d49484452' ||
          !data.readUInt32BE(16) || !data.readUInt32BE(20) ||
          data.readUInt32BE(16) > 4096 || data.readUInt32BE(20) > 4096) return null;
      return 'data:image/png;base64,' + data.toString('base64');
    } catch { return null; }
  }
  const [logo, background] = await Promise.all([image(project.logo), image(project.background)]);
  return { logo, background };
}

// A newer list replaces the old one in full. Never merge disabled or removed
// listings back into a cached catalog. A network failure keeps the last good list.
async function refresh(file, current, fetch) {
  const response = await fetch(url, { cache: 'no-cache', credentials: 'omit', redirect: 'error',
    signal: AbortSignal.timeout(3500) });
  const next = decode(await bytes(response, limit));
  if (next.revision <= current.revision) return current;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(next), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
  return next;
}

module.exports = { engineOptions, checkArtwork, isShadow, resolveProject, validHash, bytes, engineFor, recipe, inputs, validId, rawBase, validate, cached, refresh, artwork };
