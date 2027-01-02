'use strict';

// Only use after checking out a reviewed revision. Projects may declare inputs
// and preview files, but the launcher owns the command, paths and environment.
const fs = require('node:fs');
const path = require('node:path');
const { launcherScript } = require('./port');
const { engineFor, recipe, checkArtwork, engineOptions } = require('./project-catalog');

function present(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  return Boolean(stat?.isFile() && stat.size);
}

function sameInputs(actual, expected) {
  return Array.isArray(actual) && actual.length === expected.length && expected.every(id => actual.includes(id));
}

function read(root, expected) {
  let data;
  try { data = JSON.parse(fs.readFileSync(path.join(root, 'orre.json'), 'utf8')); }
  catch { throw new Error('Missing or unreadable Orre SDK manifest. Download the project again.'); }
  return validate(data, expected);
}

function validate(data, expected) {
  const shadow = recipe(expected) === 'shadow';
  if (data?.sdkVersion !== 1 || data.sdkRelease !== expected.sdkRelease)
    throw new Error(`Expected Orre SDK ${expected.sdkRelease}. Download the project again.`);
  const fields = ['sdkVersion', 'sdkRelease', 'name', 'id', 'version', 'status', 'engine', 'recipe', 'inputs', 'outputs', 'logo', 'background', 'wraps', 'graphics'];
  checkArtwork(data);
  const actual = engineOptions(data), approved = engineOptions(expected);
  if (!sameInputs(actual.wraps, approved.wraps) || !sameInputs(actual.graphics, approved.graphics) ||
      Object.keys(data).some(key => !fields.includes(key)) ||
      !Array.isArray(data.inputs?.check) || !data.inputs.check.every(key => expected.build.includes(key)) ||
      Object.keys(data.inputs).some(key => !['check', 'build', 'play'].includes(key)) ||
      (data.logo !== undefined && data.logo !== expected.logo) ||
      (data.background !== undefined && data.background !== expected.background) ||
      data.id !== expected.id || data.name !== expected.name || data.version !== expected.version ||
      data.status !== expected.status || data.engine !== engineFor(expected) || data.recipe !== 'game' ||
      !sameInputs(data.inputs?.build, expected.build) || !sameInputs(data.inputs?.play, expected.play) ||
      !Array.isArray(data.outputs) || new Set(data.outputs).size !== data.outputs.length ||
      !data.outputs.every(file => typeof file === 'string' && (shadow
        ? file.split('/').every(part => /^[a-z0-9_][a-z0-9_.-]*$/i.test(part))
        : /^assets\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:png|dat|rgba|bin)$/.test(file))))
    throw new Error('This project does not match the expected Orre SDK campaign. Check for a launcher update.');
  return data;
}

function complete(root, project) {
  const exe = project.id + '-' + engineFor(project) + (process.platform === 'win32' ? '.exe' : '');
  return [exe, ...project.outputs].every(file => present(path.join(root, 'preview', file)));
}

function script(root, env, action, run, label, expected, platform = process.platform) {
  if (!['build', 'play'].includes(action)) throw new Error('Unknown Orre SDK action.');
  const command = platform === 'win32' ? path.win32.join(env.MSYS2_ROOT, 'usr', 'bin', 'bash.exe') : 'bash';
  const cwd = path.dirname(launcherScript('managed/run.sh'));
  const folder = platform === 'win32' ? root.replaceAll('\\', '/') : root;
  const adapter = recipe(expected);
  const args = ['--noprofile', '--norc', './run.sh', action, folder, expected.commit, adapter];
  if (action === 'build' && adapter === 'shadow') args.push(expected.sourceTree);
  const options = { cwd, env, argv0: 'bash' };
  if (platform === 'win32' && action === 'build' && env.COLO_MSYS2_ROOT && engineFor(expected) === 'xd') {
    // The SDK normally reuses deps/venv. Never mix an existing UCRT64
    // environment with the player's MINGW64, or compile SciPy from source.
    options.env = { ...env, ORRE_VENV: env.ORRE_DEPS + '/venv-mingw64', PIP_ONLY_BINARY: 'numpy,scipy,pillow,cffi' };
    return run(command, ['--noprofile', '--norc', './own-msys2.sh', adapter], options, 'Check MSYS2 adventure tools')
      .then(() => run(command, args, options, label, false));
  }
  return run(command, args, options, label, action === 'play');
}

module.exports = { validate, read, complete, script };
