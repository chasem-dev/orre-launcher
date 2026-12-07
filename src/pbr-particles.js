// Battle Revolution's own fire, gas and sparkles on its models in the turntable (model-viewer.js): Ponyta's mane,
// Moltres' wings, Koffing's gas. hsd-model.js readParticles hands over the model's 'PBRX' section (Battle Revolution's
// particle files, each on a joint) with their textures decoded, and the motions' particle keys (start, stop, hide,
// show). This plays them as the game's port does (port_src/pbrfx_core.inc in the game, which follows Battle
// Revolution's "pe" engine; docs/pbr-particles.md there has the format): each file is a tree whose root emitter sits on
// its joint; an emitter makes children, more emitters or camera-facing quads, at its rate, each at a point of its shape
// with a velocity in a cone; emitters turn, scale and move by their curves and tint and fade their children; a quad
// grows and fades by its curves and is drawn added or alpha blended, depth tested and not written, its texture times its
// colour. Time goes in steps of 1/60 of a second, as in the game.
import * as THREE from '../node_modules/three/build/three.module.js';

const DT = 1 / 60, TWO_PI = 6.2831853;
const MAX_KIDS = 4, MAX_EMITS = 4096, MAX_PARTS = 8192, MAX_SPAWN = 64;
const HIDDEN_EMITTER = 0x80000000, TWO_COLOURS = 0x02000000, NO_DEPTH = 0x04000000;
const START = 1, STOP = 2, HIDE = 4, SHOW = 8;

// --- vectors ([x, y, z]), quaternions ([x, y, z, w]) and frames ({ t, q, s }) -------------
const vadd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vmul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const vhad = (a, b) => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vnorm = a => { const l = Math.sqrt(vdot(a, a)); return l > 1e-12 ? vmul(a, 1 / l) : [0, 0, 0]; };
const qid = () => [0, 0, 0, 1];
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qconj = q => [-q[0], -q[1], -q[2], q[3]];
function qrot(q, v) {
  const u = [q[0], q[1], q[2]], t = vmul(vcross(u, v), 2);
  return vadd(vadd(v, vmul(t, q[3])), vcross(u, t));
}
const qaxis = (axis, angle) => { const s = Math.sin(angle / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)]; };
// Euler angles as Battle Revolution turns them: X first, then Y, then Z
const qeuler = (x, y, z) => qmul(qaxis([0, 0, 1], z), qmul(qaxis([0, 1, 0], y), qaxis([1, 0, 0], x)));
function qnorm(q) {
  const l = Math.hypot(q[0], q[1], q[2], q[3]);
  return l < 1e-12 ? qid() : [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
function qslerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { d = -d; b = b.map(v => -v); }
  let k0 = 1 - t, k1 = t;
  if (d <= 0.9995) {
    const th = Math.acos(d), s = Math.sin(th);
    k0 = Math.sin((1 - t) * th) / s; k1 = Math.sin(t * th) / s;
  }
  return qnorm([0, 1, 2, 3].map(i => a[i] * k0 + b[i] * k1));
}
const rotateAbout = (v, axis, angle) => qrot(qaxis(vnorm(axis), angle), v);
// a frame's point: T + Q (S * p)
const fpoint = (f, p) => vadd(f.t, qrot(f.q, vhad(f.s, p)));
const fcompose = (parent, t, q, s) => ({ t: fpoint(parent, t), q: qnorm(qmul(parent.q, q)), s: vhad(parent.s, s) });
const flerp = (a, b, t) => ({ t: vadd(a.t, vmul(vsub(b.t, a.t), t)), q: qslerp(a.q, b.q, t), s: vadd(a.s, vmul(vsub(b.s, a.s), t)) });
const identityFrame = () => ({ t: [0, 0, 0], q: qid(), s: [1, 1, 1] });

// --- the player ---------------------------------------------------------------------
// `particles`: hsd-model.js readParticles's { section, nodes: [{ joint, file }], textures: [{ at, width, height, rgba }] }.
export function createParticles(particles) {
  const bytes = particles.section, view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u8 = o => bytes[o], u16 = o => view.getUint16(o), u32 = o => view.getUint32(o), s32 = o => view.getInt32(o);
  const s16 = o => view.getInt16(o), f32 = o => view.getFloat32(o);
  const vread = o => [f32(o), f32(o + 4), f32(o + 8)];
  let seed = 0x2545f491, emitsAlive = 0, partsAlive = 0;
  const rnd = () => { seed = (Math.imul(seed, 0x343fd) + 0x269ec3) >>> 0; return (seed >>> 16) / 65536; };

  // a scalar curve at t (+0 kind: &3 1 linear, 2 step, 3 hermite, 4 lets hermite go to -1; +1 keys; +0x0C values,
  // durations, their inverses, slopes out, slopes in); none is 1 (or t, for a shape's)
  function curveOr(file, off, t, noneIsT) {
    if (!off) return noneIsT ? t : 1;
    const c = file + off, kind = u8(c) & 3, n = u8(c + 1);
    if (kind === 0) return noneIsT ? t : 1;
    if (n < 2) return 1;
    const m = n - 1, v = i => f32(c + 0x0c + 4 * i), dur = i => v(n + i), rec = i => v(n + m + i), tout = i => v(n + 2 * m + i), tin = i => v(n + 3 * m + i);
    if (t <= 0) return v(0);
    if (t >= 1) return v(n - 1);
    if (n === 2) return kind === 2 ? v(1) : v(0) + t * tout(0);
    let i = 0;
    while (dur(i) < t) {
      t -= dur(i);
      if (++i >= m) return 1;
    }
    const u = t * rec(i);
    if (kind === 2) return v(i + 1);
    if (kind === 1) return v(i) + u * tout(i);
    const u2 = u * u, u3 = u2 * u, h01 = 3 * u2 - 2 * u3, h00 = 1 - h01, h10 = u3 - 2 * u2 + u, h11 = u3 - u2;
    const r = h00 * v(i) + h01 * v(i + 1) + dur(i) * (h10 * tout(i) + h11 * tin(i)), lo = u8(c) & 4 ? -1 : 0;
    return Math.min(1, Math.max(lo, r));
  }
  const curve = (file, def, o, t) => curveOr(file, u32(def + o), t, false);
  const shapeCurve = (file, def, o, t) => curveOr(file, u32(def + o), t, true);

  // a colour curve at t (+0 keys; +0x0C RGBA8 keys, their times, the inverses of the gaps): into rgb, false with none
  function colour(file, off, t, rgb) {
    if (!off) return false;
    const c = file + off, n = u8(c);
    if (n < 2) return false;
    const k = c + 0x0c, time = i => f32(k + 4 * n + 4 * i), rec = i => f32(k + 8 * n + 4 * i);
    if (t <= 0) { for (let j = 0; j < 3; j++) rgb[j] = u8(k + j); return true; }
    if (t >= 1) { for (let j = 0; j < 3; j++) rgb[j] = u8(k + 4 * (n - 1) + j); return true; }
    let i = 0, u = t;
    if (n > 2) {
      while (i + 1 < n && time(i + 1) < t) i++;
      if (i + 1 >= n) return false;
      u = (t - time(i)) * rec(i);
    }
    for (let j = 0; j < 3; j++) {
      const a = u8(k + 4 * i + j), b = u8(k + 4 * (i + 1) + j);
      rgb[j] = Math.trunc(a + u * (b - a)) & 0xff;
    }
    return true;
  }

  // where a child starts in the emitter's space (its shape, +0x38), and the direction for a speed outwards
  function shapePoint(e, phase) {
    const a = e.def + 0x38, flags = u16(a), f = e.file, d = e.def;
    let p = [0, 0, 0], dir = [0, 0, 0];
    switch (flags & 3) {
      case 0: {   // a line from a start, then out to a radius about its axis
        const u = flags & 0x10 ? shapeCurve(f, d, 0x144, phase) : rnd();
        const radius = f32(a + 0x34), radiusRandom = f32(a + 0x38);
        p = vadd(vread(a + 4), vmul(vread(a + 0x10), u));
        if (radius !== 0 || radiusRandom !== 0) {
          const r = radius + radiusRandom * (flags & 0x20 ? shapeCurve(f, d, 0x148, phase) : rnd());
          const az = flags & 0x80 ? shapeCurve(f, d, 0x150, phase) * f32(a + 0x3c) : rnd();
          p = vadd(p, vmul(rotateAbout(vread(a + 0x28), vread(a + 0x1c), TWO_PI * az), r));
        }
        dir = vnorm(p);
        break;
      }
      case 1: {   // a sphere or a cone: the direction tilted, then spun about itself
        const r = f32(a + 0x1c) + f32(a + 0x20) * (flags & 0x20 ? shapeCurve(f, d, 0x148, phase) : rnd());
        const el = f32(a + 0x24) + f32(a + 0x28) * (flags & 0x40 ? shapeCurve(f, d, 0x14c, phase) * f32(a + 0x2c) : rnd());
        const az = flags & 0x80 ? shapeCurve(f, d, 0x150, phase) * f32(a + 0x30) : rnd();
        const base = vread(a + 4);
        dir = rotateAbout(rotateAbout(base, vread(a + 0x10), el), base, TWO_PI * az);
        p = vmul(dir, r);
        break;
      }
      case 3: {   // a disc
        const r = f32(a + 0x28) + f32(a + 0x2c) * (flags & 0x20 ? shapeCurve(f, d, 0x148, phase) : rnd());
        const az = flags & 0x80 ? shapeCurve(f, d, 0x150, phase) * f32(a + 0x30) : rnd();
        p = vadd(vread(a + 4), vmul(rotateAbout(vread(a + 0x1c), vread(a + 0x10), TWO_PI * az), r));
        dir = vread(a + 0x10);
        break;
      }
      default:   // a point
    }
    return { p, dir };
  }

  // a child's velocity in the emitter's space (+0x78)
  function startVelocity(e, phase, dir) {
    const a = e.def + 0x78, flags = u16(a);
    if (flags & 2) {
      let speed = f32(a + 4) + f32(a + 8) * rnd();
      if (flags & 0x20) speed *= shapeCurve(e.file, e.def, 0x154, phase);
      return vmul(dir, speed);
    }
    const direction = vread(a + 4), angle = f32(a + 0x24) + f32(a + 0x28) * rnd(), spin = TWO_PI * rnd();
    let speed = f32(a + 0x1c) + f32(a + 0x20) * rnd();
    if (flags & 0x20) speed *= shapeCurve(e.file, e.def, 0x154, phase);
    return vmul(rotateAbout(rotateAbout(direction, vread(a + 0x10), angle), direction, spin), speed);
  }

  function makeEmit(file, def, parent, rec) {
    const flags = u32(def);
    let life = f32(def + 0x2c);
    if (life < 1e-5 && life > -1e-5) life = life < 0 ? -1e-5 : 1e-5;
    const e = { file, def, parent, young: true, burst: false, stopped: false, life, remaining: life,
      window: f32(def + 0x1c) + f32(def + 0x20) * rnd(), age: 0, acc: 0, emitted: 0 };
    if (!parent && (flags & 1)) e.remaining = f32(def + 0x18) + e.window;
    e.qrand = qeuler(flags & 0x08 ? rnd() * TWO_PI : 0, flags & 0x10 ? rnd() * TWO_PI : 0, flags & 0x20 ? rnd() * TWO_PI : 0);
    e.sign = [flags & 0x100000 && rnd() < 0.5 ? -1 : 1, flags & 0x200000 && rnd() < 0.5 ? -1 : 1, flags & 0x400000 && rnd() < 0.5 ? -1 : 1];
    e.qrot = qid();
    e.spin = [f32(def + 0xf8) + f32(def + 0x104) * rnd(), f32(def + 0xfc) + f32(def + 0x108) * rnd(), f32(def + 0x100) + f32(def + 0x10c) * rnd()];
    e.scale = [1, 1, 1]; e.trans = [0, 0, 0]; e.force = [0, 0, 0]; e.tint = [0, 0, 0]; e.alpha = 1;
    if (rec) {
      e.p = rec.p; e.v = rec.v; e.weight = rec.weight;
      e.frozen = Boolean(parent && (u32(parent.def) & 0x40));
      if (e.frozen) e.pframe = rec.frame;
    } else { e.p = [0, 0, 0]; e.v = [0, 0, 0]; e.weight = 0; e.frozen = false; }
    e.world = e.prev = identityFrame();
    // its children: the record at +0x13C, then each record's next (+0x0C); 0 an emitter, 1 a quad
    e.kids = [];
    for (let r = u32(def + 0x13c) ? file + u32(def + 0x13c) : 0; r && e.kids.length < MAX_KIDS; r = u32(r + 12) ? file + u32(r + 12) : 0) {
      const type = s32(r + 4);
      if (type === 0 || type === 1) e.kids.push({ kind: type, def: file + u32(r + 8), list: [] });
    }
    emitsAlive++;
    return e;
  }

  function makePart(owner, def, rec) {
    const flags = u32(def), r = rnd();
    const p = { def, owner, life: rec.life, remaining: rec.life, weight: rec.weight, p: rec.p, v: rec.v, frozen: (u32(owner.def) & 0x40) !== 0,
      hx: f32(def + 4) + f32(def + 0x0c) * r, hy: f32(def + 8) + f32(def + 0x10) * r };
    if (p.frozen) p.frame = rec.frame;
    p.aoff = flags & 0x40 ? rnd() * TWO_PI : 0;
    p.flip = Boolean(flags & 0x20) && rnd() < 0.5;
    p.angle = f32(def + 0x2c);
    p.spin = f32(def + 0x30) + f32(def + 0x34) * rnd();
    partsAlive++;
    return p;
  }

  function freeEmit(e) {
    emitsAlive--;
    for (const kid of e.kids) {
      if (kid.kind === 0) kid.list.forEach(freeEmit);
      else partsAlive -= kid.list.length;
      kid.list = [];
    }
  }

  // how many children this step
  function count(e, t) {
    const d = e.def, start = f32(d + 0x18), loops = !e.parent && (u32(d) & 1);
    if (e.stopped) return 0;
    if (e.emitted === 0 && e.age < start) return 0;
    if (!loops && e.age > start + e.window) { e.stopped = true; return 0; }
    const rate = (f32(d + 0x0c) + f32(d + 0x10) * rnd()) * curve(e.file, d, 0x14, t);
    let n;
    if (e.window < 1e-5) {
      if (e.burst) return 0;
      e.burst = true;
      n = Math.trunc(rate);
    } else {
      e.acc += rate * DT;
      n = Math.trunc(e.acc);
      e.acc -= n;
      if (n === 0 && e.emitted === 0) n = 1;
    }
    return Math.max(0, Math.min(MAX_SPAWN, n));
  }

  function spawn(e, n) {
    const d = e.def, flags = u32(d), sdt = DT / n, recs = [];
    for (let i = 0; i < n; i++) {
      const phase = f32(d + 8) * (e.emitted + n - i), { p: pt, dir } = shapePoint(e, phase), v = startVelocity(e, phase, dir);
      recs.push({ life: f32(d + 0x24) + f32(d + 0x28) * rnd() - i * sdt, weight: f32(d + 0x30) + f32(d + 0x34) * rnd(),
        p: vadd(pt, vmul(v, i * sdt)), v, frame: flags & 0x40 ? flerp(e.prev, e.world, 1 - i / n) : null });
    }
    e.emitted += n;
    const pool = u32(d + 4) & 0xffff;
    for (const kid of e.kids) {
      const m = Math.min(n, pool - kid.list.length);
      for (let i = m - 1; i >= 0; i--) {   // the newest (record 0) ends up first
        if (kid.kind === 0) {
          if (emitsAlive >= MAX_EMITS) break;
          kid.list.unshift(makeEmit(e.file, kid.def, e, recs[i]));
        } else {
          if (partsAlive >= MAX_PARTS) break;
          kid.list.unshift(makePart(e, kid.def, recs[i]));
        }
      }
    }
  }

  // a child's motion: its life, its parent's force and drag, then its velocity; false when it dies
  function move(c, parent) {
    c.remaining -= DT;
    if (c.remaining <= 0) return false;
    if (parent && (c.weight > 1e-5 || c.weight < -1e-5)) {
      const drag = f32(parent.def + 0xa4);
      c.v = vadd(c.v, vmul(parent.force, c.weight * DT));
      if (drag !== 0) c.v = vmul(c.v, 1 - drag * DT * 60);
    }
    c.p = vadd(c.p, vmul(c.v, DT));
    return true;
  }

  function updateKids(e) {
    for (const kid of e.kids) {
      if (kid.kind === 0) {
        kid.list = kid.list.filter(c => {
          if (emitUpdate(c, c.frozen ? c.pframe : e.world, e.tint, e.alpha)) return true;
          freeEmit(c);
          return false;
        });
      } else {
        kid.list = kid.list.filter(c => {
          if (move(c, e)) { c.angle += c.spin * DT; return true; }
          partsAlive--;
          return false;
        });
      }
    }
  }

  // one step of an emitter; false when it dies
  function emitUpdate(e, parent, ptint, palpha) {
    const d = e.def, f = e.file, flags = u32(d), rgb = [0, 0, 0];
    if (e.parent) {
      if (!move(e, e.parent)) return false;
    } else {
      e.remaining -= DT;
      if (e.remaining <= 0) {
        if (!(flags & 1)) return false;
        // a looping root goes round its emission window from its start, so it emits on without a break
        e.remaining += e.window;
        e.age -= e.window;
        e.emitted = 0;
        e.young = false;
      }
    }
    const t = e.young ? 1 - e.remaining / e.life : 1;
    if (colour(f, u32(d + 0x134), t, rgb)) for (let i = 0; i < 3; i++) e.tint[i] = rgb[i] / 256;
    e.alpha = curve(f, d, 0x138, t);
    if (ptint) {
      for (let i = 0; i < 3; i++) e.tint[i] = e.tint[i] * (1 - ptint[i]) + ptint[i];
      e.alpha *= palpha;
    }
    if (flags & 0x80) e.qrot = qeuler(f32(d + 0xe0) * curve(f, d, 0xec, t), f32(d + 0xe4) * curve(f, d, 0xf0, t), f32(d + 0xe8) * curve(f, d, 0xf4, t));
    else if (!(flags & 2)) {
      e.qrot = qnorm(qmul(e.qrot, qeuler(e.spin[0] * curve(f, d, 0x110, t) * DT, e.spin[1] * curve(f, d, 0x114, t) * DT, e.spin[2] * curve(f, d, 0x118, t) * DT)));
    }
    e.scale = [f32(d + 0x11c) * curve(f, d, 0x128, t), f32(d + 0x120) * curve(f, d, 0x12c, t), f32(d + 0x124) * curve(f, d, 0x130, t)];
    e.trans = [f32(d + 0xc8) * curve(f, d, 0xd4, t), f32(d + 0xcc) * curve(f, d, 0xd8, t), f32(d + 0xd0) * curve(f, d, 0xdc, t)];
    e.force = [f32(d + 0xb0) * curve(f, d, 0xbc, t), f32(d + 0xb4) * curve(f, d, 0xc0, t), f32(d + 0xb8) * curve(f, d, 0xc4, t)];
    const q = [e.qrot[0] * e.sign[0], e.qrot[1] * e.sign[1], e.qrot[2] * e.sign[2], e.qrot[3]];
    e.prev = e.world;
    e.world = fcompose(parent, vadd(e.p, e.trans), qmul(e.qrand, q), e.scale);
    if (e.age === 0 && e.emitted === 0) e.prev = e.world;
    const n = count(e, t);
    if (n > 0) spawn(e, n);
    updateKids(e);
    e.age += DT;
    return true;
  }

  // --- the model's nodes ---
  const rootDef = file => file + u32(file + 0x10 + 12 * u16(file + 0x0a) + 8);
  const loops = root => root && (u32(root.def) & 1) && !root.stopped;
  const nodes = particles.nodes.map(({ joint, file }) => ({ joint, file, root: null, frame: identityFrame(), hidden: false, framed: false }));
  function start(node) {
    if (node.root) freeEmit(node.root);
    node.root = makeEmit(node.file, rootDef(node.file), null, null);
    node.root.world = node.root.prev = node.frame;
  }

  // --- drawing: a mesh of quads for each kind of quad (each with its own texture, colours and blending) ---
  const group = new THREE.Group();
  const textures = new Map(particles.textures.map(t => [t.at, t]));
  const batches = new Map(), gpuTextures = new Map();
  const WRAP = [THREE.ClampToEdgeWrapping, THREE.RepeatWrapping, THREE.MirroredRepeatWrapping];
  function textureFor(file, def) {
    const flags = u32(def), res = u32(def + 0x54) & 0xff, resources = u16(file + 0x0a);
    for (let i = 0; i < resources; i++) {
      const r = file + 0x10 + 12 * i;
      if (u8(r) !== res || u32(r + 4) !== 0) continue;
      const source = textures.get(file + u32(r + 8));
      if (!source) return null;
      const key = `${source.at}:${flags & 0xf180}`;
      if (!gpuTextures.has(key)) {
        const texture = new THREE.DataTexture(source.rgba, source.width, source.height, THREE.RGBAFormat);
        texture.flipY = false;
        texture.colorSpace = THREE.NoColorSpace;   // as the model's own textures (hsd-material.js)
        texture.wrapS = WRAP[(flags >> 12) & 3] || THREE.ClampToEdgeWrapping;
        texture.wrapT = WRAP[(flags >> 14) & 3] || THREE.ClampToEdgeWrapping;
        texture.minFilter = flags & 0x80 ? THREE.LinearFilter : THREE.NearestFilter;
        texture.magFilter = flags & 0x100 ? THREE.LinearFilter : THREE.NearestFilter;
        texture.generateMipmaps = false;
        texture.needsUpdate = true;
        gpuTextures.set(key, texture);
      }
      return gpuTextures.get(key);
    }
    return null;
  }
  // colour: colour0 x texture, and with two colours + colour1 x (1 - texture); alpha: colour0's x the texture's
  function materialFor(file, def) {
    const flags = u32(def), blend = flags & 7, map = textureFor(file, def), two = Boolean(flags & TWO_COLOURS) && u32(def + 0x44) !== 0;
    const material = new THREE.ShaderMaterial({
      uniforms: { map: { value: map } },
      defines: { ...(map ? { TEXTURED: 1 } : {}), ...(two ? { TWO: 1 } : {}) },
      vertexShader: `attribute vec4 color0; attribute vec3 color1; attribute vec2 texcoord;
        varying vec4 vColor0; varying vec3 vColor1; varying vec2 vUv;
        void main() { vColor0 = color0; vColor1 = color1; vUv = texcoord; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform sampler2D map; varying vec4 vColor0; varying vec3 vColor1; varying vec2 vUv;
        void main() {
        #ifdef TEXTURED
          vec4 t = texture2D(map, vUv);
        #else
          vec4 t = vec4(1.0);
        #endif
          vec3 c = clamp(vColor0.rgb * t.rgb, 0.0, 1.0);
        #ifdef TWO
          c = clamp(c + vColor1 * (1.0 - t.rgb), 0.0, 1.0);
        #endif
          gl_FragColor = vec4(c, clamp(vColor0.a * t.a, 0.0, 1.0));
        }`,
      side: THREE.DoubleSide, depthWrite: false, depthTest: !(flags & NO_DEPTH), depthFunc: THREE.LessDepth });
    // Added light leaves the canvas's alpha as it is: the canvas is see-through over the page (hsd-material.js does so too)
    if (blend === 0) Object.assign(material, { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    else if (blend === 1) Object.assign(material, { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.ReverseSubtractEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    else if (blend === 3) material.blending = THREE.NoBlending;
    else Object.assign(material, { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
    return material;
  }
  function batchFor(file, def) {
    let batch = batches.get(def);
    if (!batch) {
      batch = { file, def, material: materialFor(file, def), capacity: 0, count: 0, mesh: null, geometry: null };
      batches.set(def, batch);
    }
    return batch;
  }
  function grow(batch, quads) {
    if (batch.mesh) { group.remove(batch.mesh); batch.geometry.dispose(); }
    const capacity = Math.max(64, 2 ** Math.ceil(Math.log2(quads))), geometry = new THREE.BufferGeometry();
    batch.position = new Float32Array(capacity * 12);
    batch.color0 = new Uint8Array(capacity * 16);
    batch.color1 = new Uint8Array(capacity * 12);
    batch.uv = new Float32Array(capacity * 8);
    geometry.setAttribute('position', new THREE.BufferAttribute(batch.position, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color0', new THREE.BufferAttribute(batch.color0, 4, true).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color1', new THREE.BufferAttribute(batch.color1, 3, true).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('texcoord', new THREE.BufferAttribute(batch.uv, 2).setUsage(THREE.DynamicDrawUsage));
    const index = new Uint32Array(capacity * 6);
    for (let i = 0; i < capacity; i++) index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    const mesh = new THREE.Mesh(geometry, batch.material);
    mesh.frustumCulled = false;
    // after the model, in the order the files have them (the game draws its particles in a pass after the models)
    mesh.renderOrder = 3 * 0x10000 + [...batches.keys()].indexOf(batch.def);   // (model-viewer.js puts the model's passes below 3 * 0x10000)
    group.add(mesh);
    Object.assign(batch, { capacity, mesh, geometry });
  }

  let camRight = [1, 0, 0], camUp = [0, 1, 0];
  const quads = [];
  function drawPart(p, file) {
    const d = p.def, flags = u32(d), fr = p.frozen ? p.frame : p.owner.world;
    const t = p.life > 0 ? 1 - p.remaining / p.life : 1;
    const c = fpoint(fr, p.p), hx = p.hx * curve(file, d, 0x14, t), hy = p.hy * curve(file, d, 0x18, t);
    if (hx * hx + hy * hy < 1e-12) return;
    const angle = flags & 0x10000 ? f32(d + 0x2c) * curve(file, d, 0x3c, t) : p.angle;
    const drawn = (flags & 0x200 ? f32(d + 0x24) : 0) + (p.flip ? -1 : 1) * (p.aoff + angle), cs = Math.cos(drawn), sn = Math.sin(drawn);
    // the frame's scale along a direction
    const along = dir => vdot(dir, qrot(fr.q, vhad(fr.s, qrot(qconj(fr.q), dir))));
    const r2 = vadd(vmul(camRight, cs), vmul(camUp, sn)), u2 = vsub(vmul(camUp, cs), vmul(camRight, sn));
    let R, U;
    if (flags & 0x10) { R = vmul(r2, along(r2) * hx); U = vmul(u2, along(u2) * hy); }   // turned, then the frame's scale
    else { R = vmul(r2, along(camRight) * hx); U = vmul(u2, along(camUp) * hy); }
    const c0 = [255, 255, 255], c1 = [255, 255, 255], tint = p.owner.tint;
    colour(file, u32(d + 0x40), t, c0);
    if (flags & TWO_COLOURS) colour(file, u32(d + 0x44), t, c1);
    for (let i = 0; i < 3; i++) {
      c0[i] = Math.min(255, c0[i] + Math.trunc((255 - c0[i]) * tint[i] + 0.5));
      c1[i] = Math.min(255, c1[i] + Math.trunc((255 - c1[i]) * tint[i] + 0.5));
    }
    const a = Math.max(0, Math.min(255, Math.trunc(255 * curve(file, d, 0x48, t) * p.owner.alpha + 0.5)));
    const s0 = s16(d + 0x4c) / 1024, t0 = s16(d + 0x4e) / 1024, s1 = s16(d + 0x50) / 1024, t1 = s16(d + 0x52) / 1024;
    quads.push({ batch: batchFor(file, d), corners: [vadd(vsub(c, R), U), vadd(vadd(c, R), U), vsub(vadd(c, R), U), vsub(vsub(c, R), U)],
      uv: [s0, t0, s1, t0, s1, t1, s0, t1], c0: [...c0, a], c1 });
  }
  function drawEmit(e) {
    if (u32(e.def) & HIDDEN_EMITTER) return;
    for (const kid of e.kids) for (const c of kid.list) {
      if (kid.kind === 0) drawEmit(c);
      else drawPart(c, e.file);
    }
  }

  return {
    group,
    // The joints' world matrices (model-rig.js's, THREE.Matrix4) for this pose: where each node's effect sits
    place(world) {
      const t = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
      for (const node of nodes) {
        const matrix = world[node.joint];
        if (!matrix) continue;
        matrix.decompose(t, q, s);
        node.frame = { t: [t.x, t.y, t.z], q: [q.x, q.y, q.z, q.w], s: [s.x, s.y, s.z] };
      }
    },
    // `steps` 1/60 s steps of every effect
    step(steps) {
      for (let s = 0; s < steps; s++) {
        for (const node of nodes) {
          // a looping effect goes from the model's start, as Battle Revolution's first action starts every node's
          if (!node.framed) {
            node.framed = true;
            if (u32(rootDef(node.file)) & 1) start(node);
          }
          if (node.root && !emitUpdate(node.root, node.frame, null, 1)) { freeEmit(node.root); node.root = null; }
        }
      }
    },
    // A particle key of the motion on a joint: 1 start (a looping effect that's going goes on), 2 stop (a looping
    // one stops making more, a one-shot one ends), 4 hide, 8 show
    key(joint, what) {
      for (const node of nodes) {
        if (node.joint !== joint) continue;
        if (what & HIDE) node.hidden = true;
        if (what & SHOW) node.hidden = false;
        if (what & STOP) {
          if (loops(node.root)) node.root.stopped = true;
          else if (node.root) { freeEmit(node.root); node.root = null; }
        }
        if ((what & START) && !loops(node.root)) start(node);
      }
    },
    // `box` (a THREE.Box3, in the model's space) grown to take in the effects' quads as they are now
    extend(box) {
      quads.length = 0;
      for (const node of nodes) if (node.root && !node.hidden) drawEmit(node.root);
      for (const { corners } of quads) for (const [x, y, z] of corners) box.expandByPoint(new THREE.Vector3(x, y, z));
      quads.length = 0;
    },
    // Every node shown and as at the model's start again (a new motion: its keys say what each does)
    reset() { for (const node of nodes) node.hidden = false; },
    // The quads for this frame, facing the camera: `right` and `up` are the camera's, in the model's space
    draw(right, up) {
      camRight = right; camUp = up;
      quads.length = 0;
      for (const node of nodes) if (node.root && !node.hidden) drawEmit(node.root);
      for (const batch of batches.values()) batch.count = 0;
      for (const quad of quads) quad.batch.count++;
      for (const batch of batches.values()) {
        if (batch.count > batch.capacity) grow(batch, batch.count);
        batch.filled = 0;
      }
      for (const { batch, corners, uv, c0, c1 } of quads) {
        const i = batch.filled++;
        for (let k = 0; k < 4; k++) {
          batch.position.set(corners[k], (i * 4 + k) * 3);
          batch.color0.set(c0, (i * 4 + k) * 4);
          batch.color1.set(c1, (i * 4 + k) * 3);
        }
        batch.uv.set(uv, i * 8);
      }
      for (const batch of batches.values()) {
        if (!batch.geometry) continue;
        batch.geometry.setDrawRange(0, batch.count * 6);
        for (const name of ['position', 'color0', 'color1', 'texcoord']) {
          const attribute = batch.geometry.getAttribute(name);
          attribute.needsUpdate = true;
          attribute.clearUpdateRanges?.();
          attribute.addUpdateRange?.(0, batch.count * 4 * attribute.itemSize);
        }
      }
    },
    dispose() {
      for (const batch of batches.values()) { batch.geometry?.dispose(); batch.material.dispose(); }
      for (const texture of gpuTextures.values()) texture.dispose();
      batches.clear();
      gpuTextures.clear();
    },
  };
}
