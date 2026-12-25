'use strict';

// Maintainer tool only. Read the pinned manifest anonymously without running
// any source from the project. The resulting change still needs manual review.
const fs = require('node:fs');
const path = require('node:path');
const catalog = require('../src/project-catalog');

async function register(current, repository, commit, fetch = globalThis.fetch) {
  const raw = catalog.rawBase(repository, commit);
  async function read(file) {
    const response = await fetch(raw + '/' + file, {
      credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error(`Cannot read public ${file} at this commit (HTTP ${response.status}).`);
    return response.text();
  }
  const manifest = JSON.parse(await read('orre.json'));
  const { id, name, version, status, sdkVersion, sdkRelease, engine, recipe, inputs } = manifest;
  if (sdkVersion !== 1 || engine !== 'xd' || recipe !== 'campaign' ||
      !sdkRelease || (await read('src/orre-sdk/VERSION')).trim() !== sdkRelease)
    throw new Error('Expected an XD campaign with a matching Orre SDK v1 release.');
  const old = current.projects.find(entry => entry.id === id);
  if (old && old.repository !== repository) throw new Error('That ID is already assigned to another repository.');
  const project = { id, repository, commit, enabled: old?.enabled ?? true, name, version, status, sdkRelease,
    build: inputs?.build, play: inputs?.play, description: old?.description,
    logo: old?.logo, background: old?.background };
  const projects = old ? current.projects.map(item => item === old ? project : item) : [...current.projects, project];
  return catalog.validate({ revision: current.revision + 1, projects });
}

async function main(args) {
  const file = path.join(__dirname, '..', 'projects.json');
  const current = catalog.validate(JSON.parse(fs.readFileSync(file, 'utf8')));
  if (args.length !== 2) throw new Error('Use a public clone URL and full commit, or enable|disable|remove and an ID.');
  const [action, value] = args;
  let next;
  if (['enable', 'disable', 'remove'].includes(action)) {
    const item = current.projects.find(project => project.id === value);
    if (!item) throw new Error('Unknown project ID.');
    if (action === 'remove') current.projects = current.projects.filter(project => project !== item);
    else item.enabled = action === 'enable';
    next = { ...current, revision: current.revision + 1 };
  } else next = await register(current, action, value);
  fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
  console.log('Review projects.json and the pinned source before publishing this revision.');
}

if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { register };
