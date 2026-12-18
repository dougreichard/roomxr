// A hand you can pose in code: the WebXR generic-hand skinned mesh (the one three's XRHandModelFactory draws
// for tracked hands), with its joints bent procedurally instead of read from tracking. The kit uses it to draw
// a hand where a controller is (open at rest, a fist on squeeze, pointing when the trigger finger is up) and
// to shape the hand around what it holds; presence uses it to draw other players' hands.
//
//   const rig = await HandRig.load('/xrprofiles/generic-hand/', 'right');
//   grip.add(rig.group);            // the hand sits in the hand frame (below)
//   rig.set('fist');                // ease to a named shape (or { c: [index, middle, ring, pinky], tw, tp })
//   rig.step(dt);                   // every frame
//
// The hand frame (the same for the kit's grip anchors, bare hands and other players' hands): origin at the
// middle of the hand where a handle would lie, -Z along the forearm toward the fingers, +Y toward the thumb,
// +X = Y x Z (so the palm faces -X on a right hand and +X on a left one). Fingers curl toward the palm around
// +Y: a fist closes round a handle that runs along Y.
import * as THREE from 'three';

const FINGERS = ['index', 'middle', 'ring', 'pinky'];
const CHAIN = {
  thumb: ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'],
  index: ['index-finger-metacarpal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip'],
  middle: ['middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal', 'middle-finger-tip'],
  ring: ['ring-finger-metacarpal', 'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal', 'ring-finger-tip'],
  pinky: ['pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal', 'pinky-finger-tip'],
};
/** How far each finger joint bends at a curl of 1 (radians): knuckle, middle joint, fingertip joint. */
const MAXB = [1.30, 1.65, 1.05];
/** A little spread between the fingers when open, closing as they curl (radians, index to pinky). */
const SPLAY = [0.07, 0.0, -0.06, -0.13];

/**
 * Named hand shapes. c: curl 0..1 of index, middle, ring, pinky; tw: the thumb wrapped over the fingers;
 * tp: the thumb pinched to the index fingertip (the index curls to meet it).
 */
export const HAND_SHAPES = {
  open: { c: [0.1, 0.1, 0.12, 0.14], tw: 0.1, tp: 0 },
  relaxed: { c: [0.28, 0.34, 0.4, 0.46], tw: 0.3, tp: 0 },    // at rest on a controller: fingers softly bent, nothing held
  flat: { c: [0, 0, 0, 0], tw: 0, tp: 0 },
  fist: { c: [1, 1, 1, 1], tw: 1, tp: 0 },
  point: { c: [0, 1, 1, 1], tw: 1, tp: 0 },
  thumbsup: { c: [1, 1, 1, 1], tw: 0, tp: 0 },
  palm: { c: [0.3, 0.34, 0.38, 0.42], tw: 0.35, tp: 0 },       // cupped round a ball or a bag
  fingers: { c: [0.62, 0.66, 0.7, 0.72], tw: 0.5, tp: 0 },     // hooked round a ring, a rope, a horseshoe
  pinch: { c: [0.65, 0.5, 0.56, 0.64], tw: 0, tp: 1 },        // thumb and finger on something small
};

const Q = (axis, a) => new THREE.Quaternion().setFromAxisAngle(axis, a);
const clamp01 = (x) => Math.max(0, Math.min(1, x));

/** The shape as a 6-digit string (0-9 each: four curls, thumb wrap, thumb pinch) for pose messages. */
export function shapeCode(s) {
  const d = (v) => String(Math.max(0, Math.min(9, Math.round(v * 9))));
  return s.c.map(d).join('') + d(s.tw) + d(s.tp);
}
/** The shape a shapeCode() string stands for (null for anything else). */
export function shapeFromCode(code) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const v = [...code].map(ch => Number(ch) / 9);
  return { c: v.slice(0, 4), tw: v[4], tp: v[5] };
}
/** Is the shape (a name or a { c, tw, tp }) normalised to a { c, tw, tp } copy. */
export function toShape(s) {
  const o = typeof s === 'string' ? HAND_SHAPES[s] : s;
  if (!o) throw new Error(`roomxr: no hand shape '${s}'`);
  return { c: [...o.c], tw: o.tw ?? 0, tp: o.tp ?? 0 };
}
const mix = (a, b, k) => ({ c: a.c.map((v, i) => v + (b.c[i] - v) * k), tw: a.tw + (b.tw - a.tw) * k, tp: a.tp + (b.tp - a.tp) * k });

/**
 * The hand a controller's state suggests: the three fingers on the grip follow the squeeze; the index finger
 * follows the trigger and lifts to point when the trigger isn't touched (where the gamepad reports touch);
 * the thumb rests on the buttons when one is touched and sticks up when none is.
 * @param {Gamepad} gp the input source's gamepad (xr-standard mapping)
 * @param {object} [o]
 * @param {string} [o.idle] the shape with nothing pressed or touched: 'relaxed' (default) or 'open' (a flat open hand, as before 0.2.1)
 */
export function controllerShape(gp, o = {}) {
  const b = gp?.buttons ?? [];
  const tr = b[0]?.value ?? (b[0]?.pressed ? 1 : 0), sq = b[1]?.value ?? (b[1]?.pressed ? 1 : 0);
  const touchKnown = b[0] && typeof b[0].touched === 'boolean';
  const trTouch = !!b[0]?.touched || tr > 0.02;
  const thumbOn = [3, 4, 5, 6].some(i => b[i] && (b[i].touched || b[i].pressed));
  const open = HAND_SHAPES[o.idle ?? 'relaxed'] ?? HAND_SHAPES.relaxed;
  const rest = (i) => open.c[i];
  let idx;
  if (!touchKnown) idx = Math.max(tr, sq * 0.9, rest(0));
  else if (trTouch) idx = Math.max(tr, 0.42);
  else idx = rest(0) * (1 - sq);                 // finger up (pointing) while the grip is squeezed
  const curl = (i) => Math.max(sq, rest(i));
  const tw = thumbOn ? Math.max(0.5, sq * 0.7) : sq > 0.5 ? sq * 0.05 : open.tw;   // up in the air with a fist: thumbs up
  return { c: [idx, curl(1), curl(2), curl(3)], tw, tp: 0 };
}

/**
 * The generic-hand mesh, posed in code. Build one with HandRig.load() (browser) or `new HandRig(root, hand)`
 * from an already loaded glTF scene's first child (the armature).
 */
export class HandRig {
  /**
   * @param {THREE.Object3D} root the armature from the generic-hand glTF (flat bones named by joint)
   * @param {'left'|'right'} hand
   * @param {object} [o]
   * @param {number} [o.palm] metres to shift the hand toward its back so a handle sits in the fist (default 0.034)
   */
  constructor(root, hand = 'right', o = {}) {
    this.hand = hand; this.sign = hand === 'left' ? 1 : -1;   // the palm faces sign * X in the hand frame
    this.bones = {}; root.traverse(n => { if (n.name && !this.bones[n.name]) this.bones[n.name] = n; });
    this.rest = {};
    for (const [n, b] of Object.entries(this.bones)) if (b.isBone || /^(wrist|thumb|index|middle|ring|pinky)/.test(n)) this.rest[n] = { p: b.position.clone(), q: b.quaternion.clone() };
    const P = (n) => this.rest[n].p;
    // The hand frame, in the glTF's own coordinates.
    const F = P('middle-finger-phalanx-proximal').clone().sub(P('wrist')).normalize();
    let T = P('index-finger-metacarpal').clone().sub(P('pinky-finger-metacarpal'));
    T.addScaledVector(F, -T.dot(F)).normalize();
    const Z = F.clone().negate(), X = new THREE.Vector3().crossVectors(T, Z);
    this.n = X.clone().multiplyScalar(this.sign);   // palm normal (toward the palm side), glTF coordinates
    this.axes = {};
    for (const f of FINGERS) { const c = CHAIN[f]; this.axes[f] = new THREE.Vector3().crossVectors(P(c[3]).clone().sub(P(c[1])).normalize(), this.n).normalize(); }
    const tc = CHAIN.thumb;
    this.thumbDir = P(tc[3]).clone().sub(P(tc[0])).normalize();
    this.thumbFlex = new THREE.Vector3().crossVectors(this.thumbDir, this.n).normalize();
    const O = P('wrist').clone().lerp(P('middle-finger-phalanx-proximal'), 0.6);
    const frame = new THREE.Matrix4().makeBasis(X, T, Z).setPosition(O);
    this.root = root; root.matrixAutoUpdate = false; root.matrix.copy(frame).invert();
    root.matrix.premultiply(new THREE.Matrix4().makeTranslation(-this.sign * (o.palm ?? 0.034), 0, 0));   // the palm sits a little back from the handle
    this.group = new THREE.Group(); this.group.add(root);
    this.skin = []; root.traverse(n => { if (n.isSkinnedMesh) { n.frustumCulled = false; n.material = n.material.clone(); this.skin.push(n); } });
    // The thumb for each reach: found by search so it meets the index fingertip (pinch) or lies over the fingers (wrap).
    this.thumbSets = { open: [0, 0, 0, 0, 0] };
    this.thumbSets.pinch = this.solveThumb(() => this.fkFinger('index', this.curlAngles(HAND_SHAPES.pinch.c[0])).get('index-finger-tip').p.clone());
    this.thumbSets.wrap = this.solveThumb(() => {
      const f = (n) => this.fkFinger(n, this.curlAngles(1));
      return f('index').get('index-finger-phalanx-intermediate').p.clone().add(f('middle').get('middle-finger-phalanx-intermediate').p).multiplyScalar(0.5).addScaledVector(this.n, 0.018);
    });
    this.state = toShape('open'); this.target = toShape('open');
    this.rate = 16;
    this.apply();
    /** Where thumb and index fingertips meet in a pinch, in the hand frame (an object held in a pinch sits here). */
    this.pinchPoint = this.tip('thumb-tip', HAND_SHAPES.pinch);
  }

  /** Load the generic hand for one side from `${path}left.glb` / `right.glb` (path ends in a slash). */
  static async load(path, hand = 'right', o = {}) {
    const [{ GLTFLoader }, { clone }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/utils/SkeletonUtils.js')]);
    const gltf = await new GLTFLoader().loadAsync(`${path}${hand}.glb`);
    return new HandRig(clone(gltf.scene.children[0]), hand, o);
  }

  curlAngles(c) { return MAXB.map(m => m * c); }

  /** Bone poses (glTF coordinates) of one finger bent by [knuckle, middle, tip] angles, spread by `splay`. */
  fkFinger(name, ang, splay = 0) {
    const chain = CHAIN[name], out = new Map(), R = new THREE.Quaternion(), ax = this.axes[name];
    const root = this.rest[chain[0]];
    out.set(chain[0], { p: root.p.clone(), q: root.q.clone() });
    if (splay) R.multiply(Q(this.n, splay));
    let prev = root, pos = root.p.clone();
    for (let k = 1; k < chain.length; k++) {
      const r = this.rest[chain[k]];
      pos = pos.clone().add(r.p.clone().sub(prev.p).applyQuaternion(R));
      if (k <= 3) R.multiply(Q(ax, ang[k - 1]));
      out.set(chain[k], { p: pos, q: R.clone().multiply(r.q) });
      prev = r;
    }
    return out;
  }
  /** The thumb bent by [CMC flex, CMC sweep (about the palm normal), MCP flex, IP flex, CMC roll (turning the thumb to face the fingers)]. */
  fkThumb(a) {
    const chain = CHAIN.thumb, out = new Map(), R = new THREE.Quaternion();
    const root = this.rest[chain[0]];
    out.set(chain[0], { p: root.p.clone(), q: null });
    R.multiply(Q(this.n, a[1])).multiply(Q(this.thumbFlex, a[0])).multiply(Q(this.thumbDir, a[4] ?? 0));
    out.get(chain[0]).q = R.clone().multiply(root.q);
    let prev = root, pos = root.p.clone();
    for (let k = 1; k < chain.length; k++) {
      const r = this.rest[chain[k]];
      pos = pos.clone().add(r.p.clone().sub(prev.p).applyQuaternion(R));
      if (k === 1) R.multiply(Q(this.thumbFlex, a[2])); else if (k === 2) R.multiply(Q(this.thumbFlex, a[3]));
      out.set(chain[k], { p: pos, q: R.clone().multiply(r.q) });
      prev = r;
    }
    return out;
  }

  /** Search the thumb's four angles so its tip reaches target() (a point in glTF coordinates). */
  solveThumb(target) {
    const goal = target(), lo = [-0.4, -1.5, -0.4, -0.4, -1.6], hi = [1.4, 1.5, 1.3, 1.4, 1.6];
    const cost = (v) => this.fkThumb(v).get('thumb-tip').p.distanceTo(goal) + 0.003 * v.reduce((s, x) => s + Math.abs(x), 0);
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;   // the same answer every load
    let best = [0, 0, 0, 0, 0], bc = cost(best);
    for (let r = 0; r < 60; r++) {   // random starts, each refined by shrinking coordinate steps
      let a = lo.map((l, k) => l + (hi[k] - l) * rnd() * (r ? 1 : 0)), c = cost(a);
      for (let step = 0.3; step > 0.004; step *= 0.6) for (let k = 0; k < 5; k++) for (const d of [-1, 1]) {
        const t = a.slice(); t[k] = Math.max(lo[k], Math.min(hi[k], t[k] + d * step));
        const tc = cost(t); if (tc < c) { c = tc; a = t; }
      }
      if (c < bc) { bc = c; best = a; }
    }
    return best;
  }

  /** A fingertip or joint of the shape, in the hand frame. */
  tip(name, shape) {
    return this.poseOf(toShape(shape)).get(name).p.clone().applyMatrix4(this.root.matrix);
  }

  poseOf(s) {
    const out = new Map(), all = (m) => m.forEach((v, k) => out.set(k, v));
    out.set('wrist', { p: this.rest.wrist.p.clone(), q: this.rest.wrist.q.clone() });
    FINGERS.forEach((f, i) => all(this.fkFinger(f, this.curlAngles(s.c[i]), SPLAY[i] * (1 - s.c[i]))));
    const w = Math.min(1, s.tw + s.tp), tp = w > 0 ? s.tp / w : 0;
    const a = [0, 1, 2, 3, 4].map(k => w * ((1 - tp) * this.thumbSets.wrap[k] + tp * this.thumbSets.pinch[k]));
    all(this.fkThumb(a));
    return out;
  }
  /** Write the current shape into the bones. */
  apply() {
    for (const [n, v] of this.poseOf(this.state)) { const b = this.bones[n]; if (b) { b.position.copy(v.p); b.quaternion.copy(v.q); } }
  }

  /** Aim for a shape (a name from HAND_SHAPES or { c, tw, tp }); snap skips the easing. */
  set(shape, snap = false) {
    this.target = toShape(shape);
    if (snap) { this.state = toShape(shape); this.apply(); }
    return this;
  }
  /** Ease toward the target; call every frame. Returns true when the hand moved. */
  step(dt) {
    const k = 1 - Math.exp(-this.rate * Math.min(dt, 0.1));
    const d = this.state.c.reduce((m, v, i) => Math.max(m, Math.abs(this.target.c[i] - v)), Math.max(Math.abs(this.target.tw - this.state.tw), Math.abs(this.target.tp - this.state.tp)));
    if (d < 0.002) { if (d > 0) { this.state = toShape(this.target); this.apply(); return true; } return false; }
    this.state = mix(this.state, this.target, k);
    this.apply();
    return true;
  }
  /** Skin colour. */
  tint(color) { for (const m of this.skin) m.material.color.set(color); }
  /** Free the hand's GPU memory: its skin materials, geometry and the skeleton's bone texture. */
  dispose() { for (const m of this.skin) { m.material.dispose(); m.geometry?.dispose(); m.skeleton?.dispose(); } this.group.removeFromParent(); }
}

export { mix as mixShapes, clamp01 };
