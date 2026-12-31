'use strict';

// A personal opt-in is local to this profile. Never merge it into the catalog
// or use a developer's project ID to select an existing game's save folder.
const crypto = require('node:crypto');
const catalog = require('./project-catalog');
const releases = require('./project-releases');

function repositoryURL(value) {
  const match = typeof value === 'string' && value.trim().match(
    /^https:\/\/github\.com\/([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9_.-]{1,104}?)\/?$/i);
  const repo = match && match[2].replace(/\.git$/i, '');
  if (!repo || repo.length > 100 || /^\.+$/.test(repo))
    throw new Error('Paste a public GitHub repository URL like https://github.com/owner/adventure.');
  return 'https://github.com/' + match[1] + '/' + repo + '.git';
}

function key({ repository, id, engine }) {
  const identity = [repository.toLowerCase(), id, engine].join('/');
  return 'github-' + crypto.createHash('sha256').update(identity).digest('hex').slice(0, 32);
}

function saved(entries) {
  const result = {};
  for (const [uid, item] of Object.entries(entries || {})) {
    try {
      const listing = { repository: repositoryURL(item.repository), id: item.id, engine: item.engine,
        channel: item.channel, enabled: true };
      catalog.validate({ revision: 1, projects: [listing] });
      if (key(listing) === uid) result[uid] = listing;
    } catch { /* Ignore a damaged preference without affecting other games. */ }
  }
  return result;
}

async function inspect(url, fetch) {
  const repository = repositoryURL(url);
  const results = await Promise.allSettled(['beta', 'stable'].map(channel =>
    releases.inspectGithub(repository, channel, fetch)));
  const options = results.filter(result => result.status === 'fulfilled').map(result => result.value);
  if (!options.length) {
    const reason = results[0].reason.message;
    throw new Error('No compatible adventure found. Check that the repository is public and has an SDK orre.json on main or a numbered release. ' + reason);
  }
  if (options.length === 2 && key(options[0].item) !== key(options[1].item))
    throw new Error('Stable and Beta must use the same adventure ID and engine.');
  return options;
}

module.exports = { repositoryURL, key, saved, inspect };
