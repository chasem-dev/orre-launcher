'use strict';

// A local Customize character can stand in for a field or battle actor. Retarget
// against the original disc model, never another substitution. Both the gallery
// and the game get the same motion slots. No paths or models in a shared story.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Disc } = require('./disc');
const { entries } = require('./fsys');
const store = require('./model-import-store');
const actor = require('./imported-hero');
const { asPkx } = require('./hero-field');
const { parseModel } = require('./hsd-model');
const { matchJoints } = require('./hero-retarget');
const { convert } = require('./model-import');
const { decodePng } = require('./pokemon-packs');
const { colosseumPkx } = require('./xd-disc');

function requests(data, version) {
  const result = [];
  for (const [key, custom] of Object.entries(version.localModels || {})) {
    const [kind, id] = key.split(':');
    const trainer = kind === 'field' ? { file: 'people_archive.fsys', entry: Number(id) * 65536 + 0x400 } : data.trainerModels[id];
    if (trainer) result.push({ trainer, custom });
  }
  return result;
}

function make({ rom, game, userData, images }, { trainer, custom }) {
  const pkx = store.readModel(userData, custom), field = trainer.entry !== undefined;
  const disc = new Disc(rom);
  let source, resource;
  try {
    const files = entries(disc.file(trainer.file));
    const original = field ? files.find(each => each.id === trainer.entry) : files[0];
    if (!original) throw new Error('This model is missing from the disc.');
    source = Buffer.from(original.data());
    resource = original.id;
  } finally { disc.close(); }

  const paths = store.paths(userData, custom);
  const folder = path.join(paths.game, 'cast', game);
  const hash = crypto.createHash('sha256').update(`2:${actor.VERSION}:${field}:`).update(source).update(pkx).digest('hex');
  const file = path.join(folder, hash);
  let bytes;
  if (fs.existsSync(file)) bytes = fs.readFileSync(file);
  else {
    // Reweight joints this character never turns, as for the player.
    const glb = fs.readFileSync(paths.glb);
    const decodeImage = (bytes, type, index) => images?.[custom]?.[index] || decodePng(Buffer.from(bytes), { maxSide: 8192 });
    const remake = still => convert(glb, { decodeImage, still, weights: actor.GAME_WEIGHTS }).pkx;
    if (field) bytes = actor.buildFieldModel(pkx, source, { remake });
    else {
      const battle = actor.buildBattleModel(pkx, game === 'xd' ? colosseumPkx(source) : source, { remake });
      bytes = game === 'xd' ? actor.xdTrainerModel(battle, source) : battle;
    }
    if (!bytes.length || bytes.length > 8 * 1024 * 1024) throw new Error('This model is too large for a story character.');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(file + '.tmp', bytes);
    fs.renameSync(file + '.tmp', file);
  }
  return { bytes, resource, archive: field ? '' : trainer.file, source };
}

function preview(options, request) {
  const { bytes, archive } = make(options, request);
  return !archive ? asPkx(bytes) : options.game === 'xd' ? colosseumPkx(bytes) : bytes;
}

function makeRecord(options, request) {
  const { resource, bytes, archive, source } = make(options, request);
  if (archive.length >= 64) throw new Error('Trainer archive name too long.');
  const header = Buffer.alloc(200);
  header.writeUInt32BE(resource, 0);
  header.writeUInt32BE(bytes.length, 4);
  header.write(archive, 8, 'ascii');
  // PeopleInfo holds signed byte joint numbers. Scripted head turns
  // and attachments need the new indices, even with very small rigs.
  header.fill(0xff, 72);
  if (!archive) {
    const from = actor.asDrawn(parseModel(asPkx(source))), to = actor.asDrawn(parseModel(asPkx(bytes)));
    const map = actor.jointMap(matchJoints(from, to), from.joints.length, to.joints.length);
    for (const [i, joint] of map.slice(0, 128).entries()) if (joint >= 0 && joint < 128) header[72 + i] = joint;
  }
  return { header, bytes };
}

// host/story-cast.inc looks up field models by resource and battle models
// by archive. Write one at a time so the whole cast never has to fit in RAM.
function write(options, { file, requests }) {
  const errors = [], temp = file + '.tmp';
  let count = 0;
  try {
    const fd = fs.openSync(temp, 'w');
    try {
      fs.writeFileSync(fd, 'SCM1');
      for (const request of requests) {
        let record;
        try { record = makeRecord(options, request); }
        catch (error) { errors.push(error.message); continue; }
        fs.writeFileSync(fd, record.header);
        fs.writeFileSync(fd, record.bytes);
        count++;
      }
    } finally { fs.closeSync(fd); }
    if (count) fs.renameSync(temp, file);
    else fs.rmSync(file, { force: true });
    return { count, errors };
  } finally { fs.rmSync(temp, { force: true }); }
}

module.exports = { requests, preview, write };
