'use strict';

// Only use after checking out a reviewed revision. Projects may declare inputs
// and preview files, but the launcher owns the command, paths and environment.
const fs = require('node:fs');
const path = require('node:path');

function present(file) {
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  return Boolean(stat?.isFile() && stat.size);
}

function sameInputs(actual, expected) {
  return Array.isArray(actual) && actual.length === expected.length && expected.every(id => actual.includes(id));
}

function read(root, expected) {
  let data;
  try { data = JSON.parse(fs.readFileSync(path.join(root, 'orre.json'), 'utf8')); }
  catch { throw new Error('Missing or unreadable Orre SDK manifest. Download the project again.'); }
  const version = path.join(root, 'src', 'orre-sdk', 'VERSION');
  if (data?.sdkVersion !== 1 || data.sdkRelease !== expected.sdkRelease ||
      !present(version) || fs.readFileSync(version, 'utf8').trim() !== expected.sdkRelease)
    throw new Error(`Expected Orre SDK ${expected.sdkRelease}. Download the project again.`);
  if (data.id !== expected.id || data.name !== expected.name || data.version !== expected.version ||
      data.status !== expected.status || data.engine !== 'xd' || data.recipe !== 'campaign' ||
      !sameInputs(data.inputs?.build, expected.build) || !sameInputs(data.inputs?.play, expected.play) ||
      !Array.isArray(data.outputs) || !data.outputs.every(file => typeof file === 'string' &&
        file.split('/').every(part => /^[a-z0-9_][a-z0-9_.-]*$/i.test(part))) ||
      !['orre', 'src/build.sh', 'src/play.sh', 'src/orre-sdk/sdk.py', 'src/orre-sdk/campaign.sh',
        'src/orre-sdk/xd.sh', 'src/orre-sdk/sync_tree.py'].every(file => present(path.join(root, file))))
    throw new Error('This project does not match the expected Orre SDK campaign. Check for a launcher update.');
  return data;
}

function complete(root, project) {
  const exe = project.id + (process.platform === 'win32' ? '-xd.exe' : '-xd');
  return [exe, ...project.outputs].every(file => present(path.join(root, 'preview', file)));
}

function script(root, env, action, run, label, platform = process.platform) {
  if (!['build', 'play'].includes(action)) throw new Error('Unknown Orre SDK action.');
  const command = platform === 'win32' ? path.win32.join(env.MSYS2_ROOT, 'usr', 'bin', 'bash.exe') : 'bash';
  return run(command, ['orre', action], { cwd: root, env, argv0: 'bash' }, label, action === 'play');
}

module.exports = { read, complete, script };
