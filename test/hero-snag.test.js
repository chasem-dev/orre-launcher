'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const snag = require('../src/hero-snag');

const JOINT1 = 0x200000, JOINT2 = 0x400000, EFFECTOR = 0x600000;
const plain = (refs = []) => ({ type: 0, refs, hint: null });

// A limb the game bends: the root, then the limb's first joint (JOINT1, bone 1), its second (JOINT2, bone 1), the
// effector reaching for a target joint, and the target, under the root at `target`. Values: scale 1, no turn, and each
// joint where `places` puts it under its parent.
function limb(target, { flip = false, pole = null } = {}) {
  const parents = [-1, 0, 1, 2, 0], joints = parents.map(parent => ({ parent }));
  const rig = [plain(), { type: JOINT1, refs: [], hint: { length: 1, turn: 0, flip: false } }, { type: JOINT2, refs: [], hint: { length: 1, turn: 0, flip } },
    { type: EFFECTOR, refs: [{ type: 1, joint: 4 }], hint: null }, plain()];
  const places = [[0, 0, 0], [0, 0, 0], [3, 0, 0], [5, 2, 0], target];
  if (pole) { joints.push({ parent: 0 }); rig.push(plain()); places.push(pole); rig[1].refs.push({ type: 3, joint: 5 }); }
  const values = new Float32Array(joints.length * 9);
  places.forEach((place, j) => values.set([1, 1, 1, 0, 0, 0, ...place], j * 9));
  return { model: { joints }, rig, values };
}
const place = m => [m[12], m[13], m[14]];
const near = (a, b, tolerance = 1e-5) => assert.ok(a.every((v, k) => Math.abs(v - b[k]) < tolerance), `${a} isn't ${b}`);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test('a bent limb reaches its target with bones of its hints\' lengths, whatever its own joints say', () => {
  const { model, rig, values } = limb([1, 1, 0]);
  const world = snag.posed(model, rig, values, 0);
  near(place(world[3]), [1, 1, 0]);
  near(place(world[1]), [0, 0, 0]);
  assert.ok(Math.abs(distance(place(world[2]), [0, 0, 0]) - 1) < 1e-5);
  assert.ok(Math.abs(distance(place(world[2]), [1, 1, 0]) - 1) < 1e-5);
  // the elbow bends in the plane the first joint's own Z axis is square to (no pole), on the side the hint says
  assert.ok(Math.abs(place(world[2])[2]) < 1e-5);
  const other = limb([1, 1, 0], { flip: true }), flipped = snag.posed(other.model, other.rig, other.values, 0);
  near(place(flipped[3]), [1, 1, 0]);
  assert.ok(distance(place(flipped[2]), place(world[2])) > 1, 'the flipped elbow is on the other side');
});

test('a limb out of reach points straight at its target, and a pole picks the side the elbow bends to', () => {
  const far = limb([4, 0, 0]);
  const world = snag.posed(far.model, far.rig, far.values, 0);
  near(place(world[2]), [1, 0, 0]);
  near(place(world[3]), [2, 0, 0]);
  const up = limb([1.5, 0, 0], { pole: [0.75, 5, 0] }), down = limb([1.5, 0, 0], { pole: [0.75, -5, 0] });
  assert.ok(place(snag.posed(up.model, up.rig, up.values, 0)[2])[1] > 0.5);
  assert.ok(place(snag.posed(down.model, down.rig, down.values, 0)[2])[1] < -0.5);
});

test('a joint pinned to another sits where that one is', () => {
  const joints = [{ parent: -1 }, { parent: 0 }, { parent: 0 }], rig = [plain(), plain([{ type: 1, joint: 2 }]), plain()];
  const values = new Float32Array(27);
  [[0, 0, 0], [1, 2, 3], [-4, 5, 6]].forEach((p, j) => values.set([1, 1, 1, 0, 0, 0, ...p], j * 9));
  near(place(snag.posed({ joints }, rig, values, 0)[1]), [-4, 5, 6]);
});

test('a clip\'s bent limbs set as drawn: its plain joints then put each where the game draws it', () => {
  const { model, rig, values } = limb([1, 1, 0]);
  const clip = snag.withLimbsSet(model, rig, { frames: 1, values });
  const unbent = rig.map(() => plain());
  const drawn = snag.posed(model, rig, values, 0), plainly = snag.posed(model, unbent, clip.values, 0);
  for (const j of [1, 2, 3]) near(place(plainly[j]), place(drawn[j]), 1e-4);
});

test('an XD battle model\'s slots: the first motion in use, and the joints its effects attach to', () => {
  const pkx = Buffer.alloc(0x84 + 8 * 0xd0);
  pkx.writeUInt32BE(8, 0x10);
  const slot = 0x84 + 7 * 0xd0;
  pkx.writeUInt32BE(2, slot + 4);
  pkx.writeUInt32BE(0, slot + 0x8c);
  pkx.writeUInt32BE(1, slot + 0x8c + 8);
  pkx.writeUInt32BE(0x3e, slot + 0x8c + 12);
  for (let k = 0; k < 16; k++) pkx.writeInt32BE(k === 6 ? 29 : -1, slot + 0x4c + k * 4);
  assert.equal(snag.slotClip(pkx, 7), 0x3e);
  assert.equal(snag.slotClip(pkx, 6), -1);
  assert.equal(snag.slotJoints(pkx, 7)[6], 29);
  assert.equal(snag.slotJoints(pkx, 7)[0], -1);
});

test('the Customize preview bends limbs and pins joints as the snag\'s emulation does (model-rig.js)', async () => {
  const { createRig } = await import('../src/model-rig.js');
  const limbOf = { [JOINT1]: 1, [JOINT2]: 2, [EFFECTOR]: 3 };
  const check = ({ model, rig, values }) => {
    const joints = model.joints.map(({ parent }, j) => ({ parent, scale: [1, 1, 1], rotation: [0, 0, 0], translation: [0, 0, 0],
      ...(rig[j].type || rig[j].refs.length || rig[j].hint ? { constraint: { limb: limbOf[rig[j].type] || 0, refs: rig[j].refs, hint: rig[j].hint } } : {}) }));
    const preview = createRig({ joints, inverseBind: joints.map(() => null), draw: [], shapes: [] }, () => null);
    preview.pose(values);
    const expected = snag.posed(model, snag.rigOfModel({ joints }), values, 0);
    joints.forEach((_, j) => near(place(Array.from(preview.world[j].elements)), place(expected[j]), 1e-4));
  };
  check(limb([1, 1, 0]));
  check(limb([1, 1, 0], { flip: true }));
  check(limb([1.5, 0, 0], { pole: [0.75, 5, 0] }));
  check(limb([4, 0, 0]));
  // Scaled ancestor (as Sableye's 0.29 root or Ralts's 0.44 root): bone lengths and limb axes keep the ancestor's scale
  const scaledLimb = limb([1, 1, 0]);
  scaledLimb.values.set([0.25, 0.25, 0.25], 0);
  const sJoints = scaledLimb.model.joints.map(({ parent }, j) => ({ parent, scale: j === 0 ? [0.25, 0.25, 0.25] : [1, 1, 1],
    rotation: [0, 0, 0], translation: [0, 0, 0],
    ...(scaledLimb.rig[j].type || scaledLimb.rig[j].refs.length || scaledLimb.rig[j].hint
      ? { constraint: { limb: limbOf[scaledLimb.rig[j].type] || 0, refs: scaledLimb.rig[j].refs, hint: scaledLimb.rig[j].hint } } : {}) }));
  const sPreview = createRig({ joints: sJoints, inverseBind: sJoints.map(() => null), draw: [], shapes: [] }, () => null);
  sPreview.pose(scaledLimb.values);
  const sExpected = snag.posed(scaledLimb.model, snag.rigOfModel({ joints: sJoints }), scaledLimb.values, 0);
  // Target at (1, 1, 0) in scaled root space = (0.25, 0.25, 0) world; bones of local length 1 become 0.25 each -> elbow at (0, 0.25, 0)
  near(place(Array.from(sPreview.world[2].elements)), [0, 0.25, 0], 1e-4);
  near(place(Array.from(sPreview.world[3].elements)), [0.25, 0.25, 0], 1e-4);
  const e1 = sPreview.world[1].elements, e2 = sPreview.world[2].elements;
  assert.ok(Math.abs(Math.hypot(e1[0], e1[1], e1[2]) - 0.25) < 1e-4);
  assert.ok(Math.abs(Math.hypot(e2[0], e2[1], e2[2]) - 0.25) < 1e-4);
  sJoints.forEach((_, j) => near(place(Array.from(sPreview.world[j].elements)), place(sExpected[j]), 1e-4));
  const joints = [{ parent: -1 }, { parent: 0 }, { parent: 0 }], rig = [plain(), plain([{ type: 1, joint: 2 }]), plain()];
  const values = new Float32Array(27);
  [[0, 0, 0], [1, 2, 3], [-4, 5, 6]].forEach((p, j) => values.set([1, 1, 1, 0, 0, 0, ...p], j * 9));
  check({ model: { joints }, rig, values });
});

test('the Snag Ball is held as far from the hero\'s wrist as Michael\'s palm is from his, turning with the wrist', () => {
  const field = require('../src/hero-field');
  const joint = (parent, translation, rotation = [0, 0, 0]) => ({ parent, scale: [1, 1, 1], rotation, translation });
  // Michael: the root, his wrist, his palm (out along the hand and below it), and his ball, pinned to the palm
  const michael = { joints: [joint(-1, [0, 0, 0]), joint(0, [5, 9, 0]), joint(1, [0.4, -0.7, 0]), joint(0, [1, 1, 1])] };
  const michaelRig = [plain(), plain(), plain(), plain([{ type: 1, joint: 2 }])];
  // the hero's wrist rests elsewhere, turned a quarter (its own axes don't matter, only the T-pose's)
  const hero = { joints: [joint(-1, [0, 0, 0]), joint(0, [6, 12, 0], [0, Math.PI / 2, 0])] };
  const held = snag.palmPoint(michael, michaelRig, 3, hero, 1);
  const rest = field.worlds(hero, field.restValues(hero), 0);
  near(held(rest), [6.4, 11.3, 0]);
  // the wrist turned a quarter about Z from its rest: the palm's place turns with it, about the wrist
  const m = rest[1], turned = m.slice();
  for (let c = 0; c < 3; c++) { turned[c * 4] = -m[c * 4 + 1]; turned[c * 4 + 1] = m[c * 4]; }
  near(held([rest[0], turned]), [6.7, 12.4, 0]);
});

test('a Colosseum battle model read as XD\'s: its slots\' motions in use, timings in seconds, model and particles, and back', () => {
  // a 0x40-byte header (model 0x20 bytes, particles 8, 17 slots, load mode 5), the model, the particles, the slots
  const dat = Buffer.alloc(0x20, 0xaa), gpt = Buffer.alloc(8, 0xbb), slots = 0x40 + 0x20 + 0x20;
  const pkx = Buffer.alloc(slots + 17 * 0xd0 + 0x14);
  pkx.writeUInt32BE(0x20, 0); pkx.writeUInt32BE(8, 4); pkx.writeUInt32BE(17, 8); pkx.writeUInt32BE(5, 0x10);
  dat.copy(pkx, 0x40); gpt.copy(pkx, 0x60);
  for (let i = 0; i < 17; i++) {
    const at = slots + i * 0xd0;
    pkx.writeUInt32BE(1, at + 4);
    for (let k = 0; k < 8; k++) pkx.writeUInt32BE(1, at + 0x8c + k * 8);   // none in use
    for (let k = 0; k < 16; k++) pkx.writeInt32BE(-1, at + 0x4c + k * 4);
  }
  const seven = slots + 7 * 0xd0;
  pkx.writeUInt32BE(0, seven + 0x8c); pkx.writeUInt32BE(10, seven + 0x8c + 4);   // in use: animation 10
  pkx.writeUInt32BE(143, seven + 0x10); pkx.writeUInt32BE(192, seven + 0x18);
  pkx.writeInt32BE(1, seven + 0x4c + 6 * 4);
  const xd = snag.xdOf(pkx), layout = snag.xdLayout(xd);
  assert.equal(layout.count, 17);
  assert.equal(snag.slotClip(xd, 7), 10);
  assert.equal(snag.slotClip(xd, 6), -1);
  assert.equal(snag.slotJoints(xd, 7)[6], 1);
  assert.ok(Math.abs(xd.readFloatBE(0x84 + 7 * 0xd0 + 0x10) - 143 / 60) < 1e-6);
  assert.deepEqual(xd.subarray(layout.modelAt, layout.modelAt + layout.size), dat);
  const back = Buffer.alloc(0xd0);
  snag.slotAsColosseum(xd, 0x84 + 7 * 0xd0, 0, back);
  assert.deepEqual(back, pkx.subarray(seven, seven + 0xd0));
});

test('ready stance tips the torso farther forward in the wide shot without tilting the gaze or moving the feet', () => {
  const model = { joints: [-1, 0, 1, 2, 3, 0].map(parent => ({ parent })) };
  const rig = model.joints.map(() => plain());
  const frame = [0, 4, 2, 1, 1, 0].flatMap(y => [1, 1, 1, 0, 0, 0, 0, y, 0]);
  const clip = { samples: 2, values: new Float32Array([...frame, ...frame]) };
  snag.leanReady(model, clip, { spine: [1, 2, 3, 4], chest: 2 }, f => f);
  for (const f of [0, 1]) {
    const world = snag.posed(model, rig, clip.values, f);
    const pitch = (f ? 5 : 11) * Math.PI / 180;
    near(place(world[1]), [0, 4, 0]);
    near(place(world[4]), [0, 5 + 3 * Math.cos(pitch), 3 * Math.sin(pitch)]);
    near(place(world[5]), [0, 0, 0]);
  }
});

test('Wes spreads his feet and lowers his hips in the XD reveal without lifting or tilting his boots',
  { skip: !process.env.COLO_TEST_XD_ROM }, t => {
    const { Disc } = require('../src/disc'), fsys = require('../src/fsys');
    const hsd = require('../src/hsd-model'), retarget = require('../src/hero-retarget');
    const { colosseumPkx } = require('../src/xd-disc');
    const disc = new Disc(process.env.COLO_TEST_XD_ROM);
    t.after(() => disc.close());
    const read = name => Buffer.from(fsys.entries(disc.file(name))[0].data());
    const wes = require('../src/hero-colors').heroesFor('xd').find(hero => hero.id === 'wes');
    const xd = snag.buildSnagModel(read(wes.battle.file), read(snag.MICHAEL_SNAG), {
      throwXd: read(snag.MICHAEL_BATTLE), cameraScale: snag.CAMERA_SCALE.wes, keepReadyStance: true,
    });
    const pkx = colosseumPkx(xd), model = hsd.parseModel(pkx), rig = snag.rigOf(pkx);
    const { hips, legs } = retarget.limbs(retarget.skeletonOf(model));
    const idle = hsd.parseClip(pkx, snag.slotClip(xd, 0)), ready = hsd.parseClip(pkx, snag.slotClip(xd, 6));
    const gap = (pose, axis) => Math.abs(pose[legs[0][3]][axis] - pose[legs[1][3]][axis]);
    for (let f = 0; f < ready.frames; f++) {
      const a = snag.posed(model, rig, idle.values, f % idle.frames), b = snag.posed(model, rig, ready.values, f);
      assert.ok(gap(b, 12) > gap(a, 12));
      assert.ok(gap(b, 14) < gap(a, 14));
      assert.ok(b[hips][13] < a[hips][13]);
      for (const leg of legs) {
        const ankle = leg[3];
        near(a[ankle].slice(0, 12), b[ankle].slice(0, 12), 0.001);
        near([a[ankle][13]], [b[ankle][13]], 0.01);
      }
    }
  });
