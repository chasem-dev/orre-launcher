'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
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
      '  if [[ -n $RETIRED ]]; then',
      '    printf "%s\\n" mingw-w64-x86_64-{python-pip,python-numpy,python-scipy,python-cffi,python-pillow,cairo}',
      '    [[ -f "$LOG.png" ]] || echo mingw-w64-x86_64-libpng',
      '    exit 127',
      '  fi',
      '  [[ -f "$LOG.ready" ]] && exit 0',
      '  echo mingw-w64-x86_64-python-scipy',
      '  exit 127',
      'fi',
      '[[ -z $FAIL ]] || exit 1',
      'if [[ -n $RETIRED ]]; then',
      '  [[ $* == "-S --needed --noconfirm -- mingw-w64-x86_64-libpng" ]] || exit 1',
      '  touch "$LOG.png"',
      'fi',
      'touch "$LOG.ready"'
    ].join('\n'));
    stub('cygpath', 'echo "$2"');
    stub('python3', [
      'if [[ $1 == -I ]]; then echo "$ABI"; exit 0; fi',
      'echo "$*" >> "$LOG"',
      'mkdir -p "$ORRE_VENV/bin" "$ORRE_VENV/lib/python3.14/site-packages"',
      'cp "$FAKE" "$ORRE_VENV/bin/python"'
    ].join('\n'));
    stub('curl', 'echo "$4" >> "$LOG"\necho corrupt > "$6"');
    stub('check', 'if [[ $2 == -c ]]; then [[ -n $PILLOW_13 ]]; exit $?; fi\ncat >/dev/null\n[[ -z $BAD_IMPORT ]]');
    function check(extra = {}) {
      fs.writeFileSync(log, '');
      const result = spawnSync('bash', [path.join(runner, 'own-msys2.sh'), 'shadow'], { cwd: home, encoding: 'utf8',
        env: { MSYSTEM: 'MINGW64', COLO_MSYS2_ROOT: home, ORRE_VENV: venv, LOG: log, TMPDIR: home,
          FAKE: path.join(home, 'check'), PATH: home + ':/usr/bin:/bin', ...extra } });
      return { ...result, calls: fs.readFileSync(log, 'utf8').trim().split('\n') };
    }
    const broken = check({ BROKEN: '1' });
    assert.equal(broken.status, 1);
    assert.equal(broken.calls.length, 1);
    const refused = check({ FAIL: '1' });
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /MINGW64 Python 3.14/);
    assert.equal(refused.calls.length, 2);
    const first = check();
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.calls[0], /^-T .*python-scipy .*python-pillow .*libpng/);
    assert.deepEqual(first.calls.slice(1), ['-S --needed --noconfirm -- mingw-w64-x86_64-python-scipy',
      '-m venv --system-site-packages ' + venv]);
    const again = check();
    assert.equal(again.status, 0, again.stderr);
    assert.deepEqual(again.calls, [first.calls[0]]);
    // Replay the missing targets reported on Windows. Use a tiny real archive
    // for each group to check the paths, checksums and offline second run.
    const ABI = 'cp314-mingw_x86_64_msvcrt_gnu';
    const manifest = fs.readFileSync(path.join(runner, 'mingw64-runtime.txt'), 'utf8');
    const pins = manifest.trim().split(/\r?\n/);
    for (const line of pins)
      assert.match(line, /^(pip|math|ffi|art|node) [a-z0-9.-]+ [a-f0-9]{64} (lib\/python3\.14\/site-packages|bin\/[A-Za-z0-9.-]+( bin\/[A-Za-z0-9.-]+)*)$/);
    const list = path.join(home, 'mingw64-runtime.txt');
    fs.writeFileSync(list, manifest);
    const corrupt = check({ ABI, PILLOW_13: '1' });
    assert.equal(corrupt.status, 1);
    assert.match(corrupt.stdout, /Preparing python-pillow-12/);
    assert.match(corrupt.stdout, /FAILED/);
    const fixture = path.join(home, 'fixture.tar');
    const samples = ['python-pip', 'python-scipy', 'python-cffi', 'python-pillow'].map(pkg => {
      const [group, name, , member] = pins.find(line => line.includes(' ' + pkg + '-')).split(' ');
      const entry = 'mingw64/' + member + '/' + name;
      fs.mkdirSync(path.dirname(path.join(home, entry)), { recursive: true });
      fs.writeFileSync(path.join(home, entry), group);
      execFileSync('tar', ['-cf', fixture, 'mingw64'], { cwd: home });
      const hash = require('node:crypto').createHash('sha256').update(fs.readFileSync(fixture)).digest('hex');
      fs.copyFileSync(fixture, path.join(home, 'mingw-w64-x86_64-' + name + '-any.pkg.tar.zst'));
      return group + ' ' + name + ' ' + hash + ' ' + member;
    });
    stub('curl', 'echo "$4" >> "$LOG"\ncp "${4##*/}" "$6"');
    fs.writeFileSync(list, samples.join('\r\n') + '\r\n');
    const setup = check({ ABI: ABI + '\r', RETIRED: '1' });
    assert.equal(setup.status, 0, setup.stderr);
    assert.equal(setup.calls[1], '-S --needed --noconfirm -- mingw-w64-x86_64-libpng');
    assert.equal(setup.calls.length, 6);
    assert.match(setup.calls[3], /mingw-w64-x86_64-python-scipy-/);
    assert.ok(fs.existsSync(path.join(venv, 'lib/python3.14/site-packages/orre.pth')));
    const cached = check({ ABI, RETIRED: '1' });
    assert.equal(cached.status, 0, cached.stderr);
    assert.deepEqual(cached.calls, [first.calls[0]]);
    const incompatible = check({ BAD_IMPORT: '1' });
    assert.equal(incompatible.status, 1);
    assert.match(incompatible.stderr, /COLO_MSYS2_ROOT/);
  });
