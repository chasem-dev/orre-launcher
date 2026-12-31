'use strict';

// Resolve an approved repository’s selected channel to one immutable commit
// before reading the manifest or downloading game source.
const fs = require('node:fs');
const path = require('node:path');
const catalog = require('./project-catalog');
const sdk = require('./orre-project');
const { compareVersions } = require('./changelog');

const versionTag = /^v\d{1,12}\.\d{1,12}\.\d{1,12}$/;

async function json(url, fetch, signal, limit = 256 * 1024) {
  const response = await fetch(url, { cache: 'no-cache', credentials: 'omit', redirect: 'error', signal });
  return JSON.parse(await catalog.bytes(response, limit));
}

async function source(listing, fetch, signal) {
  const { origin, hostname, pathname } = new URL(listing.repository);
  const repo = pathname.slice(1, -4);
  const github = hostname === 'github.com';
  const api = github ? 'https://api.github.com/repos/' + repo : origin + '/api/v4/projects/' + encodeURIComponent(repo);
  const get = suffix => json(api + suffix, fetch, signal, 2 * 1024 * 1024);
  if (listing.channel === 'beta') {
    // Resolve main once, then use only the immutable commit for this build.
    const head = await get(github ? '/branches/main' : '/repository/branches/main');
    const commit = github ? head.commit?.sha : head.commit?.id;
    if (!catalog.validHash(commit)) throw new Error('Invalid main branch commit.');
    return { release: { commit, branch: 'main' }, get };
  }
  // GitLab can have many auto-published Betas between numbered releases.
  // Form each page URL locally, never forward a server-supplied link.
  let latest;
  for (let page = 1; page <= 30; page++) {
    const suffix = '/releases?per_page=30' + (page > 1 ? '&page=' + page : '');
    const response = await fetch(api + suffix, { cache: 'no-cache', credentials: 'omit', redirect: 'error', signal });
    const releases = JSON.parse(await catalog.bytes(response, 2 * 1024 * 1024));
    for (const r of releases) {
      if (r.draft || r.upcoming_release || r.prerelease || typeof r.tag_name !== 'string' || !versionTag.test(r.tag_name)) continue;
      if (!latest || compareVersions(r.tag_name.slice(1), latest.tag_name.slice(1)) > 0) latest = r;
    }
    if (latest || !(/rel="next"/.test(response.headers.get('link')) || response.headers.get('x-next-page'))) break;
  }
  if (!latest) throw new Error('No published stable adventure release found.');
  // GitHub target_commitish can be a moving branch. Resolve the tag itself.
  const tag = latest.tag_name;
  const commit = github ? (await get('/commits/refs/tags/' + tag)).sha : latest.commit?.id;
  if (!catalog.validHash(commit)) throw new Error('Invalid adventure release commit.');
  return { release: { commit, tag }, get };
}

function resolve(listing, record) {
  if (record.repository !== listing.repository) throw new Error('Campaign repository changed.');
  const item = catalog.resolveProject(listing, record, record.manifest);
  sdk.validate(record.manifest, item);
  if (listing.channel === 'beta') {
    if (record.branch !== 'main' || record.tag !== undefined)
      throw new Error('Invalid adventure Beta.');
  } else if (record.tag !== 'v' + item.version) {
    throw new Error('Release tag does not match the version in orre.json.');
  }
  return item;
}

async function lookup(listing, fetch, previous) {
  catalog.validate({ revision: 1, projects: [listing] });
  const signal = AbortSignal.timeout(6000);
  const { release, get } = await source(listing, fetch, signal);
  if (previous && previous.commit === release.commit && previous.tag === release.tag && previous.branch === release.branch) return previous;
  const base = catalog.rawBase(listing.repository, release.commit);
  const manifest = await json(base + '/orre.json', fetch, signal);
  if (catalog.isShadow(listing)) {
    // This first-party GitLab project runs generators. Cross-check the source
    // tree from the repository API against Git objects before running any of them.
    const tree = await get('/repository/tree?per_page=100&ref=' + release.commit);
    release.sourceTree = tree.find(entry => entry.type === 'tree' && entry.path === 'src')?.id;
  }
  const record = { repository: listing.repository, ...release, manifest };
  const item = resolve(listing, record);
  if (previous && listing.channel !== 'beta') {
    const order = compareVersions(item.version, previous.manifest.version);
    if (order <= 0)
      throw new Error('Ignoring an older or replaced adventure release.');
  }
  return record;
}

// Only for a user-requested GitHub preview. This reads JSON without cloning,
// building or running any project code. Identity is fixed when the user adds it.
async function inspectGithub(repository, channel, fetch) {
  if (!repository.startsWith('https://github.com/')) throw new Error('Expected a GitHub repository.');
  catalog.validate({ revision: 1, projects: [{ id: 'preview', repository, channel, engine: 'xd', enabled: true }] });
  const signal = AbortSignal.timeout(10000);
  const { release } = await source({ repository, channel }, fetch, signal);
  const manifest = await json(catalog.rawBase(repository, release.commit) + '/orre.json', fetch, signal);
  const listing = { repository, channel, id: manifest.id, engine: manifest.engine, enabled: true };
  const record = { repository, ...release, manifest };
  return { item: resolve(listing, record), record, listing };
}

function cacheFile(directory, listing) {
  return path.join(directory, listing.id + (listing.channel === 'beta' ? '.beta.json' : '.json'));
}

function remember(directory, listing, record) {
  resolve(listing, record);
  const file = cacheFile(directory, listing);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(record), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}

// Cache the release and its manifest as one unit. A broken or unavailable
// repository must not take the other adventures off the shelf.
async function load(directory, catalogData, fetch, log) {
  const enabled = catalog.validate(catalogData).projects.filter(item => item.enabled);
  const projects = await Promise.all(enabled.map(async listing => {
    const file = cacheFile(directory, listing);
    let previous, cached;
    try {
      const record = JSON.parse(fs.readFileSync(file, 'utf8'));
      cached = resolve(listing, record);
      previous = record;
    } catch { /* First check, or the cache no longer matches this listing. */ }
    try {
      const record = await lookup(listing, fetch, previous);
      if (record === previous) return cached;
      const item = resolve(listing, record);
      try {
        remember(directory, listing, record);
      } catch (error) {
        log('Could not save the release for ' + listing.id + '. ' + error.message);
      }
      return item;
    } catch (error) {
      log('Could not check ' + listing.id + ' (' + (listing.channel || 'stable') + ') for updates. ' + error.message);
      return cached;
    }
  }));
  return projects.filter(Boolean);
}

module.exports = { lookup, load, resolve, inspectGithub, remember };
