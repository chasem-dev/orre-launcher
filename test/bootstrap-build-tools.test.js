'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { clearWindowsTools, unpackWindowsTools, installWindowsPackages } = require('../scripts/bootstrap-build-tools');

const failure = 'Error: failed to retrieve the file « pacman-mirrors-20261213-1-any.pkg.tar.zst » from repo.extreme-ix.org : The requested URL returned error: 416';
const update = 'pacman -Syu --noconfirm';
const prepare = update + ' --needed git make';

function fixture(t) {
  const msys = fs.mkdtempSync(path.join(os.tmpdir(), 'Orre tools '));
  t.after(() => fs.rmSync(msys, { recursive: true, force: true }));
  const write = (name, data) => {
    const file = path.join(msys, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
    return file;
  };
  const mirrors = ['msys/$arch/', 'mingw/$repo/'].map(suffix => {
    const server = 'Server = https://repo.msys2.org/' + suffix;
    const file = write('etc/pacman.d/mirrorlist.' + suffix.split('/')[0],
      'Server = https://mirror.msys2.org/' + suffix + '\r\n' + server + '\r\nServer = https://repo.extreme-ix.org/\r\n');
    return { file, server };
  });
  return { msys, write, mirrors };
}

for (const phase of [update, prepare]) {
  test('Windows setup retries only the failed pacman phase after HTTP 416: ' + phase, async t => {
    const { msys, write, mirrors } = fixture(t);
    const pkg = write('var/cache/pacman/pkg/tools.pkg.tar.zst.part', 'partial');
    const db = write('var/lib/pacman/sync/msys.db.part', 'partial');
    const done = write('var/cache/pacman/pkg/other.pkg.tar.zst', 'complete');
    const env = { MSYSTEM: 'UCRT64' };
    const bashPath = path.join(msys, 'usr', 'bin', 'bash.exe');
    const commands = [];
    const retry = phase.replace('-Syu', '-Syyu');
    await installWindowsPackages(bashPath, { cwd: msys, env }, ['git', 'make'], async (bash, args, options, label) => {
      assert.equal(bash, bashPath);
      assert.deepEqual(options, { cwd: msys, env });
      commands.push(args[1]);
      if (args[1] === phase) {
        assert.ok(fs.existsSync(pkg));
        if (phase === update) throw new Error(label + ' exited with code 1: ' + failure + '. See the activity log.');
        throw Object.assign(new Error('Transaction failed'), { output: [failure, 'Errors occurred'] });
      }
      if (args[1] === retry) {
        for (const { file, server } of mirrors) assert.equal(fs.readFileSync(file, 'utf8'), server + '\n');
        assert.ok(!fs.existsSync(pkg) && !fs.existsSync(db));
        assert.equal(fs.readFileSync(done, 'utf8'), 'complete');
      }
    });
    assert.deepEqual(commands, phase === update ? [update, retry, prepare] : [update, prepare, retry]);
  });
}

test('a second HTTP 416 ends the retry and reports that failure', async t => {
  const { msys } = fixture(t);
  const second = new Error('HTTP 416 from repo.msys2.org');
  let calls = 0;
  await assert.rejects(installWindowsPackages('bash', { cwd: msys }, [], async () => {
    calls++;
    assert.ok(calls <= 2);
    throw calls === 1 ? new Error(failure) : second;
  }), caught => caught === second);
  assert.equal(calls, 2);
});

test('Windows setup respects Stop and leaves other failures alone', async () => {
  for (const stopped of [true, false]) {
    const error = new Error(stopped ? failure : 'failed to retrieve package-416.tar.zst: The requested URL returned error: 404');
    let calls = 0;
    await assert.rejects(installWindowsPackages('unused', {}, [], async () => {
      calls++;
      throw error;
    }, () => stopped), caught => caught === error);
    assert.equal(calls, 1);
  }
});

test('Windows setup clears only the partial MSYS2 tree after temporary locks', async t => {
  const { msys: root, write } = fixture(t);
  const msys = path.join(root, 'msys64');
  write('msys64/usr/bin/bash.exe', 'partial');
  const archive = write('msys2-base.sfx.exe', 'verified');
  const remove = fs.promises.rm;
  const locks = ['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY'];
  const delays = [];
  const messages = [];
  t.mock.method(fs.promises, 'rm', async (folder, options) => {
    assert.equal(folder, msys);
    if (locks.length) throw Object.assign(new Error('locked'), { code: locks.shift() });
    return remove(folder, options);
  });
  await clearWindowsTools(msys, (percent, detail) => messages.push(detail), ms => delays.push(ms));
  assert.deepEqual(delays, [500, 1000, 1500, 2000]);
  assert.equal(messages.length, delays.length);
  assert.match(messages[0], /Waiting for Windows/);
  assert.ok(!fs.existsSync(msys));
  assert.equal(fs.readFileSync(archive, 'utf8'), 'verified');
});

test('a persistent Windows lock gives recovery steps and other errors fail immediately', async t => {
  const msys = path.join('tools-windows-x64', 'msys64');
  for (const code of ['EPERM', 'EIO']) {
    const error = Object.assign(new Error('failed'), { code });
    const remove = t.mock.method(fs.promises, 'rm', async () => { throw error; });
    await assert.rejects(clearWindowsTools(msys, () => {}, () => {}), caught => {
      assert.equal(caught, error);
      if (code === 'EPERM') {
        assert.ok(caught.message.includes(msys));
        assert.match(caught.message, /restart Windows.*EPERM/);
      } else assert.equal(caught.message, 'failed');
      return true;
    });
    assert.equal(remove.mock.callCount(), code === 'EPERM' ? 6 : 1);
    remove.mock.restore();
  }
});

test('Windows setup retries a busy installer launch with the same verified archive', async () => {
  const root = path.resolve('Orre Launcher', 'tools-windows-x64');
  const archive = path.join(root, 'msys2-base.sfx.exe');
  const waits = [], updates = [];
  let calls = 0;
  await unpackWindowsTools(archive, root, async (command, args, options, label) => {
    assert.equal(command, archive);
    assert.deepEqual(args, ['-y', `-o${root}`]);
    assert.deepEqual(options, { cwd: root });
    assert.equal(label, 'Unpack build tools');
    if (++calls < 3) throw Object.assign(new Error('spawn EBUSY'), { code: 'EBUSY', syscall: 'spawn' });
  }, (_, detail) => updates.push(detail), ms => waits.push(ms));
  assert.equal(calls, 3);
  assert.deepEqual(waits, [500, 1000]);
  assert.equal(updates.length, 2);
  assert.match(updates[0], /installer/);
});

test('a busy installer has a retry limit and extraction errors never restart it', async () => {
  for (const [code, syscall, attempts] of [['EBUSY', 'spawn setup.exe', 6], ['EBUSY', 'open', 1],
    ['EACCES', 'spawn', 1], ['ENOENT', 'spawn', 1], [1, undefined, 1]]) {
    const error = Object.assign(new Error('original'), { code, syscall });
    let calls = 0;
    await assert.rejects(unpackWindowsTools('setup.exe', '.', async () => {
      calls++;
      throw error;
    }, () => {}, () => {}), caught => caught === error);
    assert.equal(calls, attempts);
    if (attempts === 1) assert.equal(error.message, 'original');
    else assert.match(error.message, /setup\.exe.*try again.*EBUSY/);
  }
});
