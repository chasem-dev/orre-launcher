'use strict';

// Only the launcher maintainers' catalog authorizes a checkout. No branch,
// project manifest, user preference or renderer request can add a source.
const fs = require('node:fs');
const path = require('node:path');
const url = 'https://raw.githubusercontent.com/chasem-dev/orre-launcher/main/projects.json';
const inputs = ['colosseum', 'xd', 'ultra'];
const limit = 256 * 1024;
const release = '1.0.0-beta.2';
// Listings published before engine selection all use XD.
function engineFor({ engine = 'xd' }) {
  check(engine === 'xd' || engine === 'colosseum', 'unsupported engine');
  return engine;
}

// This first-party adapter has executable generators. Extending it requires a
// launcher change, even when someone approves a different revision in the catalog.
function recipe(item) {
  if (item.id === 'shadow-legacy' || item.repository === 'https://git.softwareauralabs.com/chase/shadow-legacy.git') {
    check(engineFor(item) === 'xd' && item.id === 'shadow-legacy' && item.repository === 'https://git.softwareauralabs.com/chase/shadow-legacy.git' &&
      item.commit === 'e6069c9bbfb9114682800ff7fb90115f5e1b1fe1' && item.sdkRelease === release,
      'Shadow Legacy needs a launcher-reviewed source revision');
    return 'shadow';
  }
  check(item.sdkRelease === release, 'unsupported SDK release');
  return 'campaign';
}

function check(ok, reason) {
  if (!ok) throw new Error('Invalid Orre Expanded catalog: ' + reason);
}

function validId(id) {
  return typeof id === 'string' && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id) && id.length <= 64 &&
    !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9]|colosseum|xd|legacy|constructor)$/.test(id);
}

function checkSource(repository, commit) {
  check(typeof repository === 'string' && repository.length <= 300 &&
    /^https:\/\/(?:github\.com|gitlab\.com|git\.softwareauralabs\.com)\/(?:[\w-][\w.-]*\/)+[\w-][\w.-]*\.git$/.test(repository),
    'use a public HTTPS GitHub or GitLab clone URL ending in .git');
  check(typeof commit === 'string' && /^[a-f0-9]{40}$/.test(commit) && !/^0+$/.test(commit), 'use a full commit SHA');
}

function rawBase(repository, commit) {
  checkSource(repository, commit);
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

function validate(catalog) {
  check(Number.isSafeInteger(catalog?.revision) && catalog.revision > 0, 'expected a positive revision');
  check(Array.isArray(catalog.projects) && catalog.projects.length <= 100, 'expected a projects list');
  const ids = new Set();
  for (const item of catalog.projects) {
    check(validId(item?.id) && !ids.has(item.id), 'invalid or duplicate project ID');
    ids.add(item.id);
    checkSource(item.repository, item.commit);
    check(typeof item.enabled === 'boolean', 'set enabled to true or false');
    check(typeof item.name === 'string' && item.name.trim() && item.name.length <= 65 && !/[\x00-\x1f]/.test(item.name),
      'invalid name');
    check(typeof item.version === 'string' && /^\d+\.\d+\.\d+$/.test(item.version), 'invalid campaign version');
    check(['development', 'early-access', 'stable'].includes(item.status), 'invalid status');
    recipe(item);
    const engine = engineFor(item);
    check(validInputs(item.build, engine) && validInputs(item.play, engine) && !item.play.includes('ultra') &&
      item.play.every(key => item.build.includes(key)), 'invalid image requirements');
    check(item.description === undefined || (typeof item.description === 'string' && item.description.length <= 160),
      'invalid description');
    for (const file of [item.logo, item.background]) {
      check(file === undefined || (typeof file === 'string' && file.length <= 160 &&
        /^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.png$/i.test(file)), 'expected a relative PNG path');
    }
  }
  return catalog;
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

// Artwork is optional and comes from the same reviewed commit. No arbitrary
// URLs or markup go to the renderer. Missing files leave the text title intact.
async function artwork(project, fetch) {
  const base = rawBase(project.repository, project.commit);
  async function image(file) {
    if (!file) return null;
    try {
      const response = await fetch(base + '/' + file, { redirect: 'error', credentials: 'omit',
        signal: AbortSignal.timeout(8000) });
      const data = await bytes(response, 8 * 1024 * 1024);
      if (data.length < 33 || data.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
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

module.exports = { engineFor, recipe, inputs, validId, rawBase, validate, cached, refresh, artwork };
