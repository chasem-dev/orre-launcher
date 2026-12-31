'use strict';

// The Customize page's heroes: each one's models read from the player's disc, with their textures as the HD pack
// has them when it does, sorted into the hero's colour regions (hero-colors.js) so the page can repaint them as
// colours are chosen; and their motions, a Game Boy Advance hero's missing ones played from Wes's
// (hero-retarget.js). The colours chosen are kept in their own file, beside the launcher's settings.

const fs = require('node:fs');
const path = require('node:path');
const { Disc } = require('./disc');
const fsys = require('./fsys');
const hsd = require('./hsd-model');
const colors = require('./hero-colors');
const retarget = require('./hero-retarget');
const heroSnag = require('./hero-snag');
const texturePackLookup = require('./texture-pack-lookup');
const { decodePng } = require('./pokemon-packs');
const { colosseumPkx } = require('./xd-disc');
const importStore = require('./model-import-store');
const moves = require('./imported-moves');

const PKX_HEADER = 0x40;   // hsd-model.js's
// A pkx's battle motion slots (sequence.c fn_801DD5E8, as hsd-model.js readHeader reads them)
const LOAD_MODE = 5, SLOT_SIZE = 0xd0, SLOT_MOTIONS = 0x8c;
const align32 = n => (n + 31) & ~31;

// The clip each battle motion slot plays first, -1 for an empty slot.
function slotClips(pkx, animationCount) {
  if (pkx.length < PKX_HEADER || pkx.readUInt32BE(0x10) !== LOAD_MODE) return [];
  const count = pkx.readUInt32BE(8), slots = PKX_HEADER + align32(pkx.readUInt32BE(0)) + align32(pkx.readUInt32BE(4));
  if (count > 32 || slots + count * SLOT_SIZE > pkx.length) return [];
  return Array.from({ length: count }, (_, slot) => {
    const at = slots + slot * SLOT_SIZE, n = Math.min(pkx.readUInt32BE(at + 4), 8);
    for (let k = 0; k < n; k++) {
      const type = pkx.readUInt32BE(at + SLOT_MOTIONS + k * 8), index = pkx.readUInt32BE(at + SLOT_MOTIONS + k * 8 + 4);
      if (!type && index < animationCount) return index;
    }
    return -1;
  });
}

// The idle a pkx's header names, else its first clip (for a model with no header).
function idleOf(model) {
  return model.motions.find(motion => motion.kind === 'idle')?.index ?? (model.animations.length ? 0 : -1);
}

// A model's file: a pkx archive's model, or a people model (an archive's entry), given the pkx header hsd-model.js
// reads (with no battle motions). XD's pkx are laid out as Colosseum's for it (xd-disc.js colosseumPkx) unless `raw`.
function readFile(rom, label, { file, entry }, { game = 'colosseum', raw = false } = {}) {
  const disc = new Disc(rom);
  try {
    if (!disc.files.has(file)) throw new Error(`${label}'s model isn't on this disc.`);
    const entries = fsys.entries(disc.file(file)), found = entry === undefined ? entries[0] : entries.find(each => each.id === entry);
    if (!found) throw new Error(`${label}'s model isn't on this disc.`);
    const data = Buffer.from(found.data());
    if (entry === undefined) return game === 'xd' && !raw ? colosseumPkx(data) : data;
    const pkx = Buffer.concat([Buffer.alloc(PKX_HEADER), data]);
    pkx.writeUInt32BE(data.length, 0);
    return pkx;
  } finally { disc.close(); }
}

// Reads one disc's heroes (`game`'s, whose disc it is); each model's file is read once while the reader lasts. The
// characters the player imported (model-import-store.js, in `userData`) are read from their own files.
function createReader(rom, game = 'colosseum', userData = null) {
  const files = new Map(), models = new Map(), matches = new Map();
  // `drawn`: the model the page draws the hero as (colors.drawnModel: Michael in his Snag Machine costume), else the one
  // whose clips the game moves onto the other heroes (Michael's first, rinto_0000)
  const specOf = (hero, kind, drawn) => (drawn ? colors.drawnModel(hero, kind) : hero[kind] || hero.battle);
  const fileOf = (id, kind, drawn = false) => {
    const hero = colors.heroIn(id, game);
    if (!hero) throw new Error('There\'s no such hero.');
    const key = `${id}:${hero.imported ? '' : JSON.stringify(specOf(hero, kind, drawn))}`;
    if (!files.has(key)) files.set(key, hero.imported ? importStore.readModel(userData, id) : readFile(rom, hero.label, specOf(hero, kind, drawn), { game }));
    return files.get(key);
  };
  const modelOf = (id, kind, drawn = false) => {
    const pkx = fileOf(id, kind, drawn);
    if (!models.has(pkx)) {
      const model = hsd.parseModel(pkx);
      models.set(pkx, { pkx, model, slots: slotClips(pkx, model.animations.length) });
    }
    return models.get(pkx);
  };

  // A hero's model (`kind` 'stand', 'field' or 'battle') as the page draws it: `index` is texture-pack-lookup.js's index of the
  // texture folders, for the HD images (each one found takes its texture's place; one this can't read leaves the
  // disc's).
  function hero(id, kind, index = null) {
    const hero = colors.heroIn(id, game);
    if (!hero) throw new Error('There\'s no such hero.');
    const model = hsd.parseModel(fileOf(id, kind, true));
    // an imported character: its own textures as converted, and no colour regions
    if (hero.imported) return { id, kind, label: hero.label, model, hd: 0, refs: [], textures: [] };
    if (hero.vehicle) {
      const keep = new Set(hero.previewTextures), map = new Map(hero.previewTextures.map((old, i) => [old, i]));
      model.shapes = model.shapes.filter(shape => {
        const layers = model.materials[shape.material].layers;
        return layers.length && layers.every(layer => keep.has(layer.texture));
      });
      model.textures = hero.previewTextures.map(i => model.textures[i]);
      model.materials = model.materials.map(material => ({ ...material,
        layers: material.layers.filter(layer => keep.has(layer.texture)).map(layer => ({ ...layer, texture: map.get(layer.texture) })) }));
    }
    const discs = model.textures.map(({ width, height }) => ({ width, height }));
    let hd = 0;
    for (const texture of model.textures) {
      const found = index && texturePackLookup.findReplacement(index, texture.disc);
      delete texture.disc;
      if (!found) continue;
      try {
        const image = decodePng(fs.readFileSync(found.file));
        Object.assign(texture, { rgba: new Uint8Array(image.rgba.buffer, image.rgba.byteOffset, image.rgba.length), width: image.width, height: image.height });
        hd++;
      } catch (_) { /* the disc's, then */ }
    }
    return { id, kind, label: hero.label, model, hd, ...colors.prepare(id, model.textures, discs) };
  }

  // A model at rest as the game draws it (hero-snag.js withLimbsSet), made once per model
  const drawn = new WeakMap();
  function asDrawn(model) {
    if (!drawn.has(model)) {
      const rest = Float32Array.from(model.joints.flatMap(joint => [...joint.scale, ...joint.rotation, ...joint.translation]));
      const { values } = heroSnag.withLimbsSet(model, heroSnag.rigOfModel(model), { frames: 1, values: rest }, { pins: true });
      drawn.set(model, { ...model, joints: model.joints.map((joint, j) => ({ ...joint, scale: Array.from(values.subarray(j * 9, j * 9 + 3)),
        rotation: Array.from(values.subarray(j * 9 + 3, j * 9 + 6)), translation: Array.from(values.subarray(j * 9 + 6, j * 9 + 9)) })) });
    }
    return drawn.get(model);
  }

  // Wes's motion on another hero's model: his standing idle (from his field model, where the disc has it, else his battle
  // model's stance) or a battle slot's.
  // Field motions (standing, walking, running) are the game's own hero's, from their field model: Wes's in Colosseum,
  // Michael's in XD (colors.fieldHero), whose field clips the game plays on an imported character; Wes's battle stance
  // stands in for standing where his isn't on the disc.
  function fromWes(id, kind, motionId, slot) {
    const motion = colors.MOTIONS.find(each => each.id === motionId), field = Boolean(motion?.field) || motionId === 'idle';
    const fieldId = colors.fieldHero(game), fieldHero = field && id !== fieldId && colors.heroIn(fieldId, game)?.stand ? fieldId : null;
    const stands = field && (fieldHero || colors.heroIn('wes', game).stand);
    if (motion?.field && !stands) return { clip: null, from: null };
    const sourceId = fieldHero || 'wes', sourceKind = stands ? 'stand' : 'battle', wes = modelOf(sourceId, sourceKind), own = modelOf(id, kind, true);
    const index = stands ? colors.fieldClip(motion, game) : wes.slots[motionId === 'idle' ? 0 : slot] ?? -1;
    if (index < 0) return { clip: null, from: null };
    const key = `${id}:${kind}:${sourceId}:${sourceKind}`;
    // Both models matched and moved as the game draws them: their bent limbs' joints (and Wes's pinned pelvis) set to
    // where the game puts them, at rest and in Wes's clip, since a bent limb's own values aren't what's seen
    const source = asDrawn(wes.model), hero = asDrawn(own.model);
    if (!matches.has(key)) matches.set(key, retarget.matchJoints(source, hero));
    const match = matches.get(key), clip = heroSnag.withLimbsSet(wes.model, heroSnag.rigOfModel(wes.model), hsd.parseClip(wes.pkx, index), { pins: true });
    const moved = retarget.retarget(source, clip, hero, match);
    // then the hero's own limb targets put where the moved limbs end, so the game's way of bending them bends them there
    const { values } = heroSnag.withTargets(own.model, heroSnag.rigOfModel(own.model), { ...moved, samples: moved.frames }, j => match.map[j] >= 0);
    return { clip: { ...moved, values }, from: sourceId };
  }

  // A motion of a hero's, on the model modelFor says: { clip, from }, `from` 'wes' for one moved over from Wes's
  // (every one, with `wesMoves`, else those the hero hasn't); clip null when there's no such motion.
  function clip(id, motionId, { wesMoves = false } = {}) {
    if (colors.hero(id)?.imported) return importedClip(id, motionId);
    const hero = colors.heroIn(id, game), motion = colors.MOTIONS.find(each => each.id === motionId);
    if (!hero || !motion) throw new Error('There\'s no such motion.');
    const kind = colors.modelFor(id, motionId, game), own = modelOf(id, kind, true);
    if (hero.vehicle) return { clip: null, from: null };
    if (hero.companion) return { clip: motionId === 'idle' && own.model.animations.length ? hsd.parseClip(own.pkx, hero.stand.idle) : null, from: null };
    if (wesMoves && id !== 'wes') return fromWes(id, kind, motionId, motion.slot);
    if (motionId === 'idle') {
      const index = kind === 'stand' ? colors.drawnModel(hero, 'stand').idle : own.slots[0] ?? idleOf(own.model);
      return { clip: index >= 0 ? hsd.parseClip(own.pkx, index) : null, from: null };
    }
    // walking and running: Wes's own field clips on his field model, and a hero's own on their field model (at his clip
    // numbers), moved over from his for everyone else
    if (motion.field) return (kind === 'stand' && id === colors.fieldHero(game)) || kind === 'field' ? { clip: hsd.parseClip(own.pkx, colors.fieldClip(motion, game)), from: null } : fromWes(id, kind, motionId, motion.slot);
    const index = own.slots[motion.slot] ?? -1;
    if (index >= 0) return { clip: hsd.parseClip(own.pkx, index), from: null };
    if (id === 'wes') return { clip: null, from: null };
    return fromWes(id, kind, motionId, motion.slot);
  }

  // How many frames the game's own hero's clip for a motion has (Wes's in Colosseum, Michael's in XD; imported-moves.js
  // clipFrames), which an imported character's own walking and running are timed to, as the story times them. Null when
  // the disc hasn't the hero's field model.
  const lengths = new Map();
  function framesFor(role) {
    if (!lengths.has(role.id)) {
      const sourceId = colors.fieldHero(game), source = colors.heroIn(sourceId, game)?.stand ? modelOf(sourceId, 'stand').pkx : null;
      lengths.set(role.id, source ? moves.clipFrames(source.subarray(PKX_HEADER, PKX_HEADER + source.readUInt32BE(0)), role.slot[game]) : null);
    }
    return lengths.get(role.id);
  }

  // An imported character's motion: one of its own animations as converted, or Wes's moved onto its skeleton. Standing,
  // walking and running are its own animation when the player picked one for the story (colors.rolesOf), as the story
  // plays it (imported-moves.js prepare): `own` its index, `pace` how much faster than made it plays.
  function importedClip(id, motionId) {
    const motion = colors.motionsOf(id, game).find(each => each.id === motionId);
    if (!motion) throw new Error('There\'s no such motion.');
    if (motion.still) return { clip: null, from: null };
    const own = modelOf(id, 'battle');
    if (motion.own !== undefined) return { clip: hsd.parseClip(own.pkx, motion.own), from: null };
    const role = colors.ROLES.find(each => each.id === motionId), index = role ? colors.hero(id).roles?.[role.id] : null;
    if (Number.isInteger(index) && index < own.model.animations.length) {
      const clip = hsd.parseClip(own.pkx, index), prepared = moves.prepare(own.model, clip, role.id, role.paced ? framesFor(role) : null);
      return { clip: { ...clip, frames: prepared.frames, values: prepared.values, materials: [], alphas: [] }, from: null, own: index, pace: prepared.pace };
    }
    return fromWes(id, 'battle', motionId, motion.slot);
  }

  return { hero, clip };
}

// The Story editor uses a still portrait on trainer cards and full clips in
// the gallery. A motion of -1 starts with the model's own battle idle.
function readTrainer(rom, game, { file, entry, motion }, custom = null) {
  const pkx = custom || readFile(rom, 'This trainer', { file, entry }, { game }), model = hsd.parseModel(pkx);
  for (const texture of model.textures) delete texture.disc;
  if (entry !== undefined) return { model, clip: hsd.parseClip(pkx, motion) };
  const idle = slotClips(pkx, model.animations.length)[0] ?? -1, index = idle >= 0 ? idle : idleOf(model);
  if (index < 0) return { model, clip: null };
  if (motion !== undefined) {
    const selected = motion === -1 ? index : motion;
    if (!Number.isInteger(selected) || selected < 0 || selected >= model.animations.length) throw new Error('Unknown trainer motion.');
    return { model, clip: hsd.parseClip(pkx, selected), selected, idle: index };
  }
  const clip = hsd.parseClip(pkx, index), joints = model.joints.length;
  return { model, clip: { ...clip, frames: 1, values: clip.values.slice(0, joints * 9),
    materials: (clip.materials || []).map(each => ({ ...each, values: each.values.slice(0, 4) })),
    alphas: (clip.alphas || []).map(each => ({ ...each, values: each.values.slice(0, 1) })), particleKeys: [] } };
}

function looksFile(userData) { return path.join(userData, 'hero-looks.json'); }

function readLooks(userData) {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(looksFile(userData), 'utf8')); } catch (_) { /* none yet */ }
  return colors.normalizeLooks(saved);
}

// The looks as the page has changed them: saved, and returned as kept.
function saveLooks(userData, looks) {
  const kept = colors.normalizeLooks(looks), file = looksFile(userData), temporary = `${file}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(temporary, JSON.stringify(kept, null, 2), { mode: 0o600 });
  fs.renameSync(temporary, file);
  return kept;
}

module.exports = { createReader, readFile, readTrainer, readLooks, saveLooks, idleOf, slotClips };
