'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { formatEntry } = require('./activity-log');

// A game run starts with the launcher's "▶ Play Pokémon …" line (main.js, launch).
const GAME_RUN = /^\[launcher\] ▶ Play /m;
const EARLIER_SESSIONS = 20;

// The newest earlier session's log (another activity-*.log beside this one) that played the game, or null
function lastGameRun(current) {
  const folder = path.dirname(current);
  let files;
  try {
    files = fs.readdirSync(folder).filter(name => /^activity-.*\.log$/.test(name) && path.join(folder, name) !== current)
      .map(name => { const file = path.join(folder, name); return { file, time: fs.statSync(file).mtimeMs }; })
      .sort((a, b) => b.time - a.time).slice(0, EARLIER_SESSIONS);
  } catch { return null; }
  for (const { file } of files) {
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
    if (GAME_RUN.test(text)) return { file, text };
  }
  return null;
}

// The activity view is bounded; keep the complete session on disk so earlier
// diagnostics cannot disappear behind verbose builds or a final stub report.
// A session that hasn't played the game yet (the launcher was opened again after it) also gets the last
// session that did, so a log saved to report a problem in the game has the game's lines.
function createSessionLog(directory, onError) {
  let file = null, failed = false;
  function ensureFile() {
    if (!file) {
      const folder = path.join(directory(), 'logs');
      fs.mkdirSync(folder, { recursive: true });
      file = path.join(folder, `activity-${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}.log`);
      fs.writeFileSync(file, '', { mode: 0o600 });
    }
    return file;
  }
  function full(partial) {
    const text = fs.readFileSync(ensureFile(), 'utf8') + (partial.length ? partial.map(formatEntry).join('\n') + '\n' : '');
    if (GAME_RUN.test(text)) return text;
    const last = lastGameRun(ensureFile());
    if (!last) return text;
    return text + formatEntry({ stream: 'launcher', text: `The game hasn't run since the launcher opened, so here is the last session that ran it (${path.basename(last.file)}):` }) +
      '\n' + last.text;
  }
  return {
    reset() {
      failed = false;
      try { fs.writeFileSync(ensureFile(), ''); }
      catch (error) { failed = true; onError(error); }
    },
    write(text, stream) {
      if (failed) return;
      try { fs.appendFileSync(ensureFile(), `${formatEntry({ text, stream })}\n`); }
      catch (error) { failed = true; onError(error); }
    },
    read(partial = []) {
      if (failed) throw new Error('The session log could not be copied. See the activity log.');
      return full(partial);
    },
    save(destination, partial = []) {
      if (failed) throw new Error('The session log could not be saved. See the activity log.');
      fs.writeFileSync(destination, full(partial));
    }
  };
}
module.exports = { createSessionLog };
