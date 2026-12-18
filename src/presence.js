// Other players, drawn from the pose messages they stream: head, both hands (the hand mesh posed as theirs is),
// a name tag, and what they hold. For the computer's players, a Swing animates a wind-up and a throw.
//
//   const people = new Presence(kit.court, { kit, held: { bag: { make: () => bagMesh(), grip: 'palm' } } });
//   onPose((id, msg) => people.set(id, msg, { name, colour }));     // msg = poseMsg(kit, { ... }) from the sender
//   kit.onFrame(dt => people.frame(dt));
//
// The message is the one poseMsg() builds: { h: [x,y,z,qx,qy,qz,qw], l, r: [x,y,z]|null, lq?, rq?: [qx,qy,qz,qw] hand
// orientation, hs?: { l, r } hand shape codes, holding?: { l?: id, r?: id } }. Every field past h/l/r is optional, and a
// sender that doesn't know about them is drawn with open hands holding nothing.
import * as THREE from 'three';
import { RigDriver } from './avatar.js';
import { mannequin } from './mannequin.js';
import { TextTag } from './label.js';
import { HandRig, HAND_SHAPES, shapeFromCode, shapeCode, toShape } from './hand.js';
import { GRIPS, gripPlace } from './hold.js';

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const ease = (k) => k * k * (3 - 2 * k);

/**
 * A computer player's throwing arm: rest, wind back, swing forward, follow through. update(dt) gives the hand
 * position to draw and when the object leaves it.
 *
 *   const sw = Swing.toward([x, 0.98, -0.18], target);      // the swing aims at target (court coordinates)
 *   sw.start();  ...  const s = sw.update(dt);               // { pos, phase, released, active }
 *   if (s.released && !thrown) { thrown = true; /* spawn the throw *\/ }
 */
export class Swing {
  /**
   * @param {object} p
   * @param {number[]} p.rest hand at rest [x,y,z]
   * @param {number[]} p.back top of the wind-up
   * @param {number[]} p.fwd where the hand lets go
   * @param {number} [p.windup] seconds to wind back (default 0.35)
   * @param {number} [p.hit] seconds from the start to release (default 0.65)
   * @param {number} [p.end] seconds until the hand is back at rest (default 1.2)
   */
  constructor({ rest, back, fwd, windup = 0.35, hit = 0.65, end = 1.2 }) {
    Object.assign(this, { rest, back, fwd, windup, hit, end });
    this.t = -1; this.fired = false;
  }
  /** A swing from `rest` toward `target`: back 0.4 m and up a little, forward 0.35 m toward it and up with its height. */
  static toward(rest, target, o = {}) {
    const d = new THREE.Vector3(target[0] - rest[0], 0, target[2] - rest[2]);
    if (d.lengthSq() < 1e-6) d.set(0, 0, -1);
    d.normalize();
    const rise = Math.max(-0.1, Math.min(0.3, (target[1] - rest[1]) * 0.25));
    const back = [rest[0] - d.x * (o.draw ?? 0.4), rest[1] + 0.04, rest[2] - d.z * (o.draw ?? 0.4)];
    const fwd = [rest[0] + d.x * (o.reach ?? 0.37), rest[1] + 0.14 + rise, rest[2] + d.z * (o.reach ?? 0.37)];
    return new Swing({ rest, back, fwd, ...o });
  }
  start() { this.t = 0; this.fired = false; return this; }
  get active() { return this.t >= 0; }
  update(dt) {
    if (this.t < 0) return { pos: this.rest, phase: 'idle', released: false, active: false };
    this.t += dt;
    const t = this.t;
    let pos, phase;
    if (t < this.windup) { pos = lerp3(this.rest, this.back, ease(t / this.windup)); phase = 'windup'; }
    else if (t < this.hit) { const k = (t - this.windup) / (this.hit - this.windup); pos = lerp3(this.back, this.fwd, k * k); phase = 'swing'; }
    else if (t < this.end) { pos = lerp3(this.fwd, this.rest, ease((t - this.hit) / (this.end - this.hit))); phase = 'follow'; }
    else { this.t = -1; return { pos: this.rest, phase: 'idle', released: true, active: false }; }
    const released = t >= this.hit;
    return { pos, phase, released, active: true, justReleased: released && !this.fired && !!(this.fired = true) };
  }
}

class Figure {
  constructor(owner, id, info) {
    this.owner = owner; this.id = id; this.info = info;
    this.g = new THREE.Group(); owner.parent.add(this.g);
    const o = owner.o;
    this.model = (o.model ? o.model(id, info) : null) ?? mannequin({ color: info.colour ?? 0x5c7cfa });
    this.g.add(this.model);
    this.rig = new RigDriver(this.model, o.rig);
    if (this.model.bones && o.hands !== false) for (const n of ['hand_l', 'hand_r']) this.model.bones[n]?.children.forEach(c => { if (c.isMesh) c.visible = false; });   // our hands replace the stand-in ones
    this.tag = new TextTag({ height: 0.1 }); this.g.add(this.tag); this.tag.set(info.name ?? '', info.hex ?? '#fff');
    this.hands = [null, null]; this.held = [null, null]; this.heldId = [null, null];
    this.pose = null; this.target = null;
    if (o.hands !== false) this.loadHands();
  }
  loadHands() {
    const path = this.owner.handPath;
    for (const [i, side] of ['left', 'right'].entries()) {
      const holder = new THREE.Group(); holder.visible = false; this.g.add(holder); this.hands[i] = { holder, rig: null, side };
      if (!path) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), new THREE.MeshStandardMaterial({ color: this.info.skin ?? 0xf2d6c4 })); holder.add(m); continue; }
      HandRig.load(path, side).then(rig => { if (!this.g.parent) { rig.dispose(); return; } rig.tint(this.info.skin ?? 0xf2d6c4); holder.add(rig.group); this.hands[i].rig = rig; }).catch(e => console.warn('roomxr: presence hand', e));
    }
  }
  set(msg) {
    this.target = msg;
    if (!this.pose) this.pose = { h: [...msg.h], l: msg.l ? [...msg.l] : null, r: msg.r ? [...msg.r] : null };
  }
  frame(dt) {
    const m = this.target; if (!m) return;
    const k = 1 - Math.exp(-dt * this.owner.o.smooth), p = this.pose;
    p.h = lerp3(p.h, m.h, k).concat(new THREE.Quaternion(...p.h.slice(3)).slerp(new THREE.Quaternion(...m.h.slice(3)), k).toArray());
    for (const s of ['l', 'r']) p[s] = m[s] ? (p[s] ? lerp3(p[s], m[s], k) : [...m[s]]) : null;
    this.rig.update(p, dt);
    this.tag.position.set(p.h[0], p.h[1] + 0.36, p.h[2]);
    const sides = ['l', 'r'];
    this.hands.forEach((hand, i) => {
      const s = sides[i], pos = p[s];
      if (!hand) return;
      hand.holder.visible = !!pos;
      if (!pos) return;
      hand.holder.position.set(pos[0], pos[1], pos[2]);
      const q = m[s + 'q'];
      if (q) hand.holder.quaternion.set(q[0], q[1], q[2], q[3]);
      else {   // no orientation sent: fingers forward the way the head faces, thumb up
        const y = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...p.h.slice(3)), 'YXZ').y;
        hand.holder.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), y);
      }
      const id = m.holding?.[s] ?? null;
      const grip = id ? this.owner.o.held?.[id]?.grip ?? 'fist' : null;
      const code = m.hs?.[s], shape = code ? shapeFromCode(code) : null;
      hand.rig?.set(shape ?? (grip ? GRIPS[grip].shape : 'open'));
      hand.rig?.step(dt);
      this.holdIn(i, hand, id, grip);
    });
  }
  /** What hand i holds now (an id from Presence's `held` table, or null). */
  holdIn(i, hand, id, grip) {
    if (this.heldId[i] !== id) {
      this.dropHeld(i);
      this.heldId[i] = id;
      const spec = id && this.owner.o.held?.[id];
      if (spec) {
        const obj = spec.make(this.info);
        const place = gripPlace(grip, hand.side === 'left' ? 1 : -1, spec, hand.rig?.pinchPoint ?? new THREE.Vector3(0.01, 0.02, -0.075));
        obj.position.copy(place.pos); obj.quaternion.copy(place.quat);
        hand.holder.add(obj); this.held[i] = obj;
      }
    }
  }
  /** Let go of what hand i holds, and free it with the held table's dispose(obj) (make() may share cached parts, so only it knows what to free). */
  dropHeld(i) {
    const obj = this.held[i];
    if (!obj) return;
    obj.removeFromParent();
    this.owner.o.held?.[this.heldId[i]]?.dispose?.(obj);
    this.held[i] = null;
  }
  dispose() {
    this.dropHeld(0); this.dropHeld(1);
    this.g.removeFromParent(); this.tag.dispose();
    for (const h of this.hands) h?.rig?.dispose();
    this.model.traverse(o => { o.geometry?.dispose?.(); o.skeleton?.dispose?.(); for (const m of [].concat(o.material ?? [])) m.dispose?.(); });
  }
}

export class Presence {
  /**
   * @param {THREE.Object3D} parent the frame poses are in (the court)
   * @param {object} [o]
   * @param {import('./kit.js').RoomKit} [o.kit] where to find the hand model path (its `models` option)
   * @param {string} [o.handPath] the generic-hand folder ('/xrprofiles/generic-hand/'), when no kit is given
   * @param {(id, info) => THREE.Object3D} [o.model] a rigged figure for a player (default: a mannequin in their colour)
   * @param {{[id: string]: {make: (info) => THREE.Object3D, grip?: string, offset?: number[], rot?: number[], dispose?: Function}}} [o.held]
   *   what the `holding` ids in pose messages mean: how to build the object and which grip holds it
   * @param {boolean} [o.hands] draw hand meshes (default true; false: only what the figure's own hands show)
   * @param {number} [o.smooth] how fast drawn poses follow messages (default 18 per second)
   * @param {object} [o.rig] RigDriver options
   */
  constructor(parent, o = {}) {
    this.parent = parent; this.o = { smooth: 18, ...o };
    this.figs = new Map();
  }
  get handPath() { return this.o.handPath ?? this.o.kit?.handsys?.path ?? null; }

  /** A pose message arrived for player `id`. `info` ({ name, colour, hex }) is read when the figure is first made. */
  set(id, msg, info = {}) {
    if (!msg?.h) return;
    let f = this.figs.get(id);
    if (!f) { f = new Figure(this, id, info); this.figs.set(id, f); }
    else if (info.name != null && info.name !== f.info.name) { f.info = { ...f.info, ...info }; f.tag.set(info.name, info.hex ?? '#fff'); }
    f.set(msg);
    return f;
  }
  /** Is there a figure for `id`? */
  has(id) { return this.figs.has(id); }
  remove(id) { this.figs.get(id)?.dispose(); this.figs.delete(id); }
  /** Keep only these ids. */
  keep(ids) { const s = new Set(ids); for (const id of [...this.figs.keys()]) if (!s.has(id)) this.remove(id); }
  frame(dt) { for (const f of this.figs.values()) f.frame(dt); }
  dispose() { for (const id of [...this.figs.keys()]) this.remove(id); }

  /**
   * The pose message of a computer player, each frame: it stands at [x, z] facing `yaw` (0 faces -Z, like a camera),
   * hands at its sides, breathing; its throwing hand follows `swing` (a Swing, absolute coordinates) and holds `holding`
   * (an id from the `held` table) until the swing lets go. Pass the result to set() like a real player's message.
   * @param {object} p
   * @param {number[]} p.at [x, z]
   * @param {number} [p.yaw]
   * @param {Swing} [p.swing]
   * @param {'l'|'r'} [p.hand] the throwing hand (default 'r')
   * @param {string} [p.holding] what it holds before the throw
   * @param {string} [p.grip] how (default 'palm')
   * @param {number} [p.t] seconds since it appeared (for breathing)
   * @param {number} [p.dt] seconds since the last call (advances the swing)
   * @param {number} [p.head] eye height (default 1.6)
   */
  static computer({ at, yaw = 0, swing = null, hand = 'r', holding = null, grip = 'palm', t = 0, dt = 0, head = 1.6 }) {
    const bob = Math.sin(t * 1.6) * 0.008, up = new THREE.Vector3(0, 1, 0);
    const side = (dx) => { const w = new THREE.Vector3(dx, 0, -0.18).applyAxisAngle(up, yaw); return [at[0] + w.x, 0.98 + bob, at[1] + w.z]; };
    const s = swing ? swing.update(dt) : { pos: null, released: false, active: false };
    const q = new THREE.Quaternion().setFromAxisAngle(up, yaw);
    const msg = { h: [at[0], head + bob, at[1], q.x, q.y, q.z, q.w], l: side(-0.22), r: side(0.22) };
    if (s.pos) msg[hand] = s.pos;
    const holds = !!holding && !s.released;
    if (holds) msg.holding = { [hand]: holding };
    msg.hs = { [hand]: shapeCode(toShape(holds ? GRIPS[grip].shape : 'open')) };
    msg.swing = s;   // { pos, phase, released, justReleased, active }: spawn the throw when justReleased
    return msg;
  }
}

export { HAND_SHAPES };
