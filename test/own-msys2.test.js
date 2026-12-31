'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const expanded = require('../src/expanded');

const runner = path.resolve(__dirname, '../scripts/managed');
const own = { COLO_MSYS2_ROOT: "C:\\Trainer's tools\\msys64", Path: 'C:\\Windows' };
const campaign = { id: 'test-game', enabled: true, commit: 'a'.repeat(40), sdkRelease: '1.0.0-beta.2' };
const shadow = expanded.create({ ...campaign, id: 'shadow-legacy', sourceTree: 'b'.repeat(40),
  repository: 'https://git.softwareauralabs.com/chase/shadow-legacy.git' });

test('custom MSYS2 prepares XD adventures before building and keeps the managed venv separate', async () => {
  for (const project of [shadow, expanded.create(campaign)]) {
    const paths = project.folders("H:/Trainer's games");
    const env = project.environment(paths, {}, true, 'win32', own);
    const calls = [];
    await project.script(paths.root, env, 'build', async (command, args, options) => {
      assert.equal(command, path.win32.join(own.COLO_MSYS2_ROOT, 'usr/bin/bash.exe'));
      assert.equal(options.cwd, runner);
      assert.equal(options.env.MSYSTEM, 'MINGW64');
      assert.equal(options.env.ORRE_VENV, env.ORRE_DEPS + '/venv-mingw64');
      assert.match(options.env.PIP_ONLY_BINARY, /scipy/);
      calls.push(args);
    }, 'win32');
    assert.deepEqual(calls[0], ['--noprofile', '--norc', './own-msys2.sh', project === shadow ? 'shadow' : 'campaign']);
    assert.equal(calls[1][2], './run.sh');
    assert.equal(calls.length, 2);
    assert.equal(env.ORRE_VENV, undefined);
    const failed = [];
    await assert.rejects(project.script(paths.root, env, 'build', async (_, args) => {
      failed.push(args[2]);
      throw new Error('Stopped');
    }, 'win32'), /Stopped/);
    assert.deepEqual(failed, ['./own-msys2.sh']);
  }
});

test('play, other platforms and Windows Colosseum campaigns never install these packages', async () => {
  const colo = expanded.create({ ...campaign, engine: 'colosseum' });
  for (const [project, action, platform] of [[shadow, 'play', 'win32'], [shadow, 'build', 'linux'], [colo, 'build', 'win32']]) {
    const paths = project.folders('projects');
    const env = project.environment(paths, {}, action === 'build', platform, own);
    await project.script(paths.root, env, action, async (_, args, { env }) => {
      assert.equal(args[2], './run.sh');
      assert.equal(env.ORRE_VENV, undefined);
      assert.equal(env.PIP_ONLY_BINARY, undefined);
    }, platform);
  }
});

// Exercise the actual shell runner with a local package database stand-in.
// No test invokes the host package manager or downloads any packages.
test('the MSYS2 check installs only missing packages, reuses them offline and stops on errors',
  { skip: process.platform !== 'linux' }, t => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "Trainer's MSYS2 "));
    t.after(() => fs.rmSync(home, { recursive: true, force: true }));
    const venv = path.join(home, 'venv');
    const log = path.join(home, 'calls');
    function stub(file, body) {
      const target = path.join(home, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, '#!/bin/bash\n' + body, { mode: 0o755 });
    }
    stub('usr/bin/pacman', [
      'echo "$*" >> "$LOG"',
      'if [[ $1 == -T ]]; then',
      '  [[ -z $BROKEN ]] || exit 1',
      '  [[ -f "$LOG.ready" ]] && exit 0',
      '  echo mingw-w64-x86_64-python-scipy',
      '  exit 127',
      'fi',
      '[[ -z $FAIL ]] || exit 1',
      'touch "$LOG.ready"'
    ].join('\n'));
    stub('python3', 'echo "$*" >> "$LOG"\nmkdir -p "$4/bin"\ncp "$FAKE" "$4/bin/python"');
    stub('curl', 'echo corrupt > "$6"');
    stub('check', 'if [[ $2 == -c ]]; then [[ -n $PILLOW_13 ]]; exit $?; fi\ncat >/dev/null\n[[ -z $BAD_IMPORT ]]');
    function check(extra = {}) {
      fs.writeFileSync(log, '');
      const result = spawnSync('bash', ['./own-msys2.sh', 'shadow'], { cwd: runner, encoding: 'utf8',
        env: { MSYSTEM: 'MINGW64', COLO_MSYS2_ROOT: home, ORRE_VENV: venv, LOG: log,
          FAKE: path.join(home, 'check'), PATH: home + ':/usr/bin:/bin', ...extra } });
      return { ...result, calls: fs.readFileSync(log, 'utf8').trim().split('\n') };
    }
    const broken = check({ BROKEN: '1' });
    assert.equal(broken.status, 1);
    assert.equal(broken.calls.length, 1);
    const refused = check({ FAIL: '1' });
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /pacman -S --needed mingw-w64-x86_64-python-scipy/);
    assert.equal(refused.calls.length, 2);
    const first = check();
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.calls[0], /^-T .*python-scipy .*python-pillow .*libpng/);
    assert.deepEqual(first.calls.slice(1), ['-S --needed --noconfirm -- mingw-w64-x86_64-python-scipy',
      '-m venv --system-site-packages ' + venv]);
    const again = check();
    assert.equal(again.status, 0, again.stderr);
    assert.deepEqual(again.calls, [first.calls[0]]);
    const corrupt = check({ PILLOW_13: '1', TMPDIR: home });
    assert.equal(corrupt.status, 1);
    assert.match(corrupt.stdout, /Preparing Pillow 12/);
    assert.match(corrupt.stdout, /FAILED/);
    const incompatible = check({ BAD_IMPORT: '1' });
    assert.equal(incompatible.status, 1);
    assert.match(incompatible.stderr, /COLO_MSYS2_ROOT/);
  });
