// The kit's hands: a hand drawn where each controller is, a frame for each hand that things can be attached to,
// and kit.hold() / kit.release(). RoomKit owns one (kit.handsys) and calls update() every frame.
//
// The hand frame (see hand.js): origin where a handle lies in the hand, -Z toward the fingers, +Y toward the
// thumb. The same frame comes from a controller's grip space (as is) and from a tracked hand's joints, so
// whatever is attached sits the same way with either.
import * as THREE from 'three';
import { HandRig, controllerShape, toShape, shapeCode, HAND_SHAPES } from './hand.js';
import { gripPlace, GRIPS } from './hold.js';

const V = () => new THREE.Vector3(), M = () => new THREE.Matrix4(), Qn = () => new THREE.Quaternion();
// A controller's grip space (WebXR/OpenXR): its -Z runs along the handle toward the thumb end, -Y toward the fingers
// (the handle is held across the forearm), the palm faces -X on a right hand. (Checked against the Touch grip
// offsets IWER ships: the grip is the pointing ray turned 45 degrees about X.) The hand frame here has -Z toward
// the fingers and +Y toward the thumb, so it is the grip turned -90 degrees about X.
const GRIP_TO_HAND = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
const PALM_BACK = 0.034;   // metres from the middle of the palm to the handle (the same as the hand mesh)

/** Frame of a tracked hand from its joints: Matrix4 in world space (null when the joints aren't there). */
export function jointFrame(joints, hand = 'right', out = M()) {
  const at = (n) => { const o = joints?.[n]; return o && o.visible !== false ? o.getWorldPosition(V()) : null; };
  const w = at('wrist'), m = at('middle-finger-phalanx-proximal'), a = at('index-finger-metacarpal'), b = at('pinky-finger-metacarpal');
  if (!w || !m || !a || !b || w.lengthSq() === 0) return null;
  const F = m.clone().sub(w).normalize(), T = a.clone().sub(b);
  T.addScaledVector(F, -T.dot(F)).normalize();
  const Z = F.clone().negate(), X = V().crossVectors(T, Z);
  const palm = w.clone().lerp(m, 0.6);
  // The palm faces +X on a left hand and -X on a right one: the handle lies out from the palm's middle that way.
  const sign = hand === 'left' ? 1 : -1;
  return { m: out.makeBasis(X, T, Z).setPosition(palm.clone().addScaledVector(X, sign * PALM_BACK)), palm, X, Y: T, Z };
}

/** How curled each finger of a tracked hand is, as a hand shape ({ c, tw, tp }), from its joint distances. */
export function estimateShape(joints) {
  const at = (n) => { const o = joints?.[n]; return o && o.visible !== false ? o.getWorldPosition(V()) : null; };
  const w = at('wrist'); if (!w) return null;
  const span = [['index-finger-tip', 0.175, 0.095], ['middle-finger-tip', 0.19, 0.095], ['ring-finger-tip', 0.18, 0.09], ['pinky-finger-tip', 0.15, 0.085]];
  const c = span.map(([n, open, fist]) => { const t = at(n); return t ? Math.max(0, Math.min(1, (open - t.distanceTo(w)) / (open - fist))) : 0; });
  const th = at('thumb-tip'), ix = at('index-finger-tip'), ip = at('index-finger-phalanx-proximal');
  const tp = th && ix ? Math.max(0, Math.min(1, 1 - (th.distanceTo(ix) - 0.012) / 0.035)) : 0;
  const tw = th && ip ? Math.max(0, Math.min(1, 1 - (th.distanceTo(ip) - 0.03) / 0.05)) : 0;
  return { c, tw: tp > 0.5 ? 0 : tw, tp };
}

export class HandSystem {
  constructor(kit) {
    this.kit = kit;
    this.path = null;
    this.rigs = [null, null]; this.loading = [null, null];
    this.anchors = []; this.fm = [];
    this.holds = [null, null];
    this.shapes = [toShape('open'), toShape('open')];   // what each hand looks like now, for pose messages
    this.skin = 0xf2d6c4;
    this.cache = new Map();
  }
  /** Once the scene exists: an anchor per hand to attach held things to. */
  init() {
    this.anchors = [0, 1].map(() => { const g = new THREE.Group(); g.matrixAutoUpdate = false; g.visible = false; this.kit.scene.add(g); return g; });
  }
  /** Where the generic hand glTFs are (path ends in a slash); without it hands for controllers stay off. */
  setPath(path) { this.path = path; }

  get enabled() { return this.kit.handsForControllers !== false && !!this.path && this.kit.showModels !== false; }

  rigFor(i, side) {
    const cur = this.rigs[i];
    if (cur?.hand === side) return cur;
    if (!this.loading[i] || this.loading[i].side !== side) {
      const key = side + i;
      const p = HandRig.load(this.path, side).then(rig => {
        if (this.loading[i]?.side !== side) { rig.dispose(); return; }
        this.rigs[i]?.dispose();
        rig.tint(this.skin);
        rig.group.quaternion.setFromRotationMatrix(GRIP_TO_HAND);   // the hand frame is the grip turned about X
        this.kit.grips[i].add(rig.group);
        this.rigs[i] = rig; if (this.kit.tintedC) this.kit.tintedC[i] = null;
      }).catch(e => { console.warn('roomxr: hand model', e); this.failed = true; });
      this.loading[i] = { side, p, key };
    }
    return null;
  }

  /** The hand now: { c, tw, tp } (from the drawn hand, or estimated from a tracked hand's joints). */
  shape(i) { return this.shapes[i]; }

  /** Per frame, after the kit has read the hands. */
  update(dt) {
    const kit = this.kit;
    if (!this.anchors.length) return;
    kit.hands.forEach((hd, i) => {
      const src = hd.src, grip = kit.grips[i], anchor = this.anchors[i];
      let frame = null, tracked = false;
      if (src?.hand) {
        tracked = true;
        const f = jointFrame(kit.handObjs[i]?.joints, src.handedness);
        if (f) {
          frame = f.m;
          this.shapes[i] = estimateShape(kit.handObjs[i].joints) ?? this.shapes[i];
        }
      } else if (src && grip.visible !== false) {
        grip.updateMatrixWorld(true);
        frame = (this.fm[i] ??= M()).multiplyMatrices(grip.matrixWorld, GRIP_TO_HAND);
      }
      // The hand drawn on a controller.
      const rig = src && !src.hand && this.enabled ? this.rigFor(i, src.handedness === 'left' ? 'left' : 'right') : null;
      if (this.rigs[i]) this.rigs[i].group.visible = !!rig && !!src && !src.hand;
      if (rig) {
        const h = this.holds[i];
        rig.set(h ? h.shape : controllerShape(src.gamepad, { idle: this.kit.o?.idleHand }));
        rig.rate = h ? 14 : 20;
        rig.step(dt);
        this.shapes[i] = rig.state;
      }
      hd.ctlHand = !!rig;
      hd.tracked = tracked;
      if (frame) {
        anchor.matrix.copy(frame); anchor.matrixWorldNeedsUpdate = true; anchor.visible = true;
        hd.frame = anchor.matrix;
        // Court-space orientation of the hand, for throws and for other players' views.
        const q = Qn().setFromRotationMatrix(frame);
        const cq = kit.court.getWorldQuaternion(Qn()).invert().multiply(q);
        hd.quat = cq;
        const now = performance.now();
        (hd.qhist ??= []).push({ t: now, q: cq.clone() });
        while (hd.qhist.length && now - hd.qhist[0].t > 160) hd.qhist.shift();
      } else anchor.visible = !!this.holds[i];
      this.updateHold(i, dt, frame);
    });
  }

  // ---------- holding ----------
  hold(i, obj, pose = 'fist', o = {}) {
    const kit = this.kit, hd = kit.hands[i];
    if (!hd) throw new Error(`roomxr: no hand ${i}`);
    if (!this.anchors.length) throw new Error('roomxr: kit.hold() needs a started kit (await kit.start() first)');
    if (!GRIPS[pose]) throw new Error(`roomxr: no grip '${pose}' (palm, fingers, pinch, fist, two)`);
    if (this.holds[i]) this.release(i);
    const anchor = this.anchors[i];
    const parent = o.parent ?? obj.parent ?? kit.court;
    obj.updateMatrixWorld(true);
    const world = obj.matrixWorld.clone();
    if (!hd.frame) { anchor.matrix.makeTranslation(...kit.court.localToWorld(hd.pos.clone()).toArray()); hd.frame = anchor.matrix; }   // not seen yet: at the palm
    anchor.updateMatrixWorld(true);
    anchor.add(obj);
    // keep where it is for now; the update eases it into the grip
    const m = anchor.matrixWorld.clone().invert().multiply(world);
    m.decompose(obj.position, obj.quaternion, obj.scale);
    this.holds[i] = {
      obj, pose, parent, o, id: o.id ?? null, shape: toShape(GRIPS[pose].shape), t: 0, ease: o.ease ?? 0.09,
      two: pose === 'two' ? { off: o.off ?? 1 - i, axis: (o.axis ? new THREE.Vector3().fromArray(o.axis) : new THREE.Vector3(0, 0, -1)).normalize() } : null,
    };
    if (o.shape) this.holds[i].shape = toShape(o.shape);
    hd.holding = this.holds[i];
    anchor.visible = true;
    return obj;
  }

  updateHold(i, dt, frame) {
    const h = this.holds[i]; if (!h) return;
    const kit = this.kit, hd = kit.hands[i], rig = this.rigs[i], obj = h.obj;
    h.t += dt;
    const side = (hd.src?.handedness === 'left') ? 1 : -1;
    let pinchAt = rig?.pinchPoint ?? null;
    if (hd.tracked && h.pose === 'pinch') {   // between the real fingertips
      const j = kit.handObjs[i]?.joints, a = j?.['thumb-tip'], b = j?.['index-finger-tip'];
      if (a && b && this.anchors[i].matrixWorld) {
        const inv = this.anchors[i].matrixWorld.clone().invert();
        pinchAt = a.getWorldPosition(V()).lerp(b.getWorldPosition(V()), 0.5).applyMatrix4(inv);
      }
    }
    const place = gripPlace(h.pose, side, h.o, pinchAt ?? new THREE.Vector3(side * 0.01, 0.02, -0.075));
    let q = place.quat;
    if (h.two && frame) q = this.aimTwo(i, h, place, frame) ?? q;
    const k = h.ease > 0 ? 1 - Math.exp(-dt / h.ease) : 1;
    obj.position.lerp(place.pos, k);
    obj.quaternion.slerp(q, k);
  }

  /** Two-handed: point the object's axis from this hand toward the other, turning about it with this hand. */
  aimTwo(i, h, place, frame) {
    const kit = this.kit, other = kit.hands[h.two.off], of = other?.frame;
    if (!of || !other.ok) return null;
    const p0 = V().setFromMatrixPosition(frame), p1 = V().setFromMatrixPosition(of), d = p1.sub(p0);
    if (d.length() < 0.12) return null;
    d.normalize();
    const qHand = Qn().setFromRotationMatrix(frame);
    const qLocal = place.quat;
    const axisW = h.two.axis.clone().applyQuaternion(qHand.clone().multiply(qLocal));
    const delta = Qn().setFromUnitVectors(axisW, d);
    const world = delta.multiply(qHand.clone().multiply(qLocal));
    return qHand.invert().multiply(world);
  }

  /**
   * Let go: the object goes back to its parent where it is, and the hand opens.
   * @returns {{obj, pos: THREE.Vector3, quat: THREE.Quaternion, vel: THREE.Vector3, angVel: THREE.Vector3, pose: string, id: any}|null}
   *   in court coordinates; `vel` is kit.throwVel(i), the same velocity a throw uses today.
   */
  release(i, o = {}) {
    const h = this.holds[i]; if (!h) return null;
    const kit = this.kit, hd = kit.hands[i], obj = h.obj;
    obj.updateMatrixWorld(true);
    const world = obj.matrixWorld.clone();
    const parent = o.parent ?? h.parent;
    parent.updateMatrixWorld(true);
    parent.add(obj);
    world.premultiply(parent.matrixWorld.clone().invert()).decompose(obj.position, obj.quaternion, obj.scale);
    this.holds[i] = null; hd.holding = null;
    obj.updateMatrixWorld(true);
    const pos = kit.court.worldToLocal(obj.getWorldPosition(V()));
    const quat = kit.court.getWorldQuaternion(Qn()).invert().multiply(obj.getWorldQuaternion(Qn()));
    return { obj, pos, quat, vel: kit.throwVel(i), angVel: this.angVel(i), pose: h.pose, id: h.id };
  }
  /** The hand's turning speed (radians per second, court axes) over the last ~0.1 s. */
  angVel(i, ms = 110) {
    const hs = this.kit.hands[i].qhist ?? [];
    if (hs.length < 2) return V();
    const last = hs[hs.length - 1];
    const first = hs.find(s => last.t - s.t <= ms) ?? hs[0];
    const dt = (last.t - first.t) / 1000;
    if (dt < 0.015) return V();
    const d = last.q.clone().multiply(first.q.clone().invert());
    if (d.w < 0) { d.x = -d.x; d.y = -d.y; d.z = -d.z; d.w = -d.w; }
    const ang = 2 * Math.acos(Math.min(1, d.w)), s = Math.sqrt(Math.max(0, 1 - d.w * d.w));
    return s < 1e-4 ? V() : V().set(d.x / s, d.y / s, d.z / s).multiplyScalar(ang / dt);
  }

  /** Skin tint for drawn hands (a colour value). */
  tint(color) { this.skin = color; for (const r of this.rigs) r?.tint(color); }

  /** Let go of everything (a game ended). */
  releaseAll() { for (let i = 0; i < 2; i++) this.release(i); }
}

export { shapeCode, HAND_SHAPES };
