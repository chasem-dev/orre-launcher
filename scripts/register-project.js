'use strict';

// Review an adventure's published manifest without running campaign code.
// A registration trusts the publisher for subsequent compatible releases.
const fs = require('node:fs');
const path = require('node:path');
const catalog = require('../src/project-catalog');
const releases = require('../src/project-releases');

async function register(current, id, repository, engine, fetch = globalThis.fetch, channel) {
  const old = current.projects.find(entry => entry.id === id);
  if (old && old.repository !== repository) throw new Error('That ID is already assigned to another repository.');
  if (old && old.engine !== engine) throw new Error('Use a new project ID when changing engines to keep saves separate.');
  const listing = { ...old, id, repository, engine, enabled: old?.enabled ?? true };
  if (channel !== undefined) listing.channel = channel;
  await releases.lookup(listing, fetch);
  const projects = old ? current.projects.map(item => item === old ? listing : item) : [...current.projects, listing];
  return catalog.validate({ revision: current.revision + 1, projects });
}

async function main(args) {
  const file = path.join(__dirname, '..', 'projects.json');
  const current = catalog.validate(JSON.parse(fs.readFileSync(file, 'utf8')));
  const [action, value, engine, channel] = args;
  let next;
  if (args.length === 2 && ['enable', 'disable', 'remove'].includes(action)) {
    const item = current.projects.find(project => project.id === value);
    if (!item) throw new Error('Unknown project ID.');
    if (action === 'remove') current.projects = current.projects.filter(project => project !== item);
    else item.enabled = action === 'enable';
    next = { ...current, revision: current.revision + 1 };
  } else if (args.length === 3 || args.length === 4) next = await register(current, action, value, engine, globalThis.fetch, channel);
  else throw new Error('Use an ID, public HTTPS clone URL, engine and optional stable|beta channel, or enable|disable|remove and an ID.');
  fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
  console.log('Review projects.json and the publisher before approving this repository.');
}

if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { register };
