'use strict';
// Reads the Customize page's heroes off the main thread (a hero with the HD pack's images takes a second or two to
// decode and sort into colour regions, and a motion moved over from Wes's is worked out frame by frame): hero-look.js,
// in a worker. Asked { id, rom, hero, kind, folders, key } for a model or { id, rom, hero, motion } for a motion,
// answers { id, result } or { id, error }; { id, rom, game, trainer } asks for a trainer's model (the Story editor's
// portraits and gallery). A cast request builds the active story's local character models for solo play.
// The Customize requests also bring the imported characters' list and the folder they're in
// (userData). The disc's models stay read, and the texture folders' index while it's the same.
const { parentPort } = require('node:worker_threads');
const texturePackLookup = require('./texture-pack-lookup');
const { createReader, readTrainer } = require('./hero-look');
const colors = require('./hero-colors');

let reader = null, index = { key: null, index: null };
parentPort.on('message', ({ id, rom, game, hero, kind, motion, wesMoves, folders, key, userData, imported, trainer, custom, cast, images }) => {
  try {
    if (cast || trainer) {
      const models = require('./story-models'), options = { rom, game, userData, images };
      const result = cast ? models.write(options, cast) :
        readTrainer(rom, game, trainer, custom ? models.preview(options, { trainer, custom }) : null);
      parentPort.postMessage({ id, result });
      return;
    }
    // the characters the player imported, as the main process has them now
    colors.setImported(imported);
    if (reader?.rom !== rom || reader.game !== game) reader = { rom, game, read: createReader(rom, game, userData) };
    let result;
    if (motion) result = reader.read.clip(hero, motion, { wesMoves: Boolean(wesMoves) });
    else {
      if (index.key !== key) index = { key, index: texturePackLookup.indexFolders(folders) };
      result = reader.read.hero(hero, kind, index.index);
    }
    parentPort.postMessage({ id, result });
  } catch (error) {
    parentPort.postMessage({ id, error: String(error?.message || error) });
  }
});
