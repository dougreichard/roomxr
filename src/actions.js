// Actions: a game asks for "stomp" or "menu", not for button 4. Each action binds controller buttons AND a
// bare-hand gesture, so every game also plays with hands only.
//
//   const act = new Actions(kit, {
//     stomp: { buttons: ['a', 'x'], gesture: 'slam' },
//     shield: { buttons: ['grip'], gesture: 'fist' },
//   });
//   kit.onFrame(() => { if (act.pressed('stomp')) ...; if (act.held('shield')) ... });
//
// Buttons (xr-standard gamepad, as the Quest reports them): trigger, grip, stick (click), a / b (right
// controller), x / y (left controller), menu (left ☰, when the browser passes it on).
// Gestures (tracked hands): pinch, fist, point, slam (palm down, moved down fast), flick (palm moved
// forward fast), palmUp (palm facing the ceiling). Meta keeps "palm toward your face + pinch" for its own
// system menu, so no gesture here uses it.
import * as THREE from 'three';

const BTN = { trigger: 0, grip: 1, squeeze: 1, stick: 3, a: 4, x: 4, b: 5, y: 5, menu: 7 };
const SIDE = { a: 'right', b: 'right', x: 'left', y: 'left', menu: 'left' };
const TIPS = ['index-finger-tip', 'middle-finger-tip', 'ring-finger-tip', 'pinky-finger-tip'];
const v = () => new THREE.Vector3();

/** Joint world position, or null when the joint isn't tracked. */
function jp(kit, i, name) {
  const j = kit.handObjs?.[i]?.joints?.[name];
  if (!j || j.visible === false) return null;
  const p = j.getWorldPosition(v());
  return p.lengthSq() > 0 ? p : null;
}

/** The hand's palm normal (out of the palm) in world space. WebXR hand joints have -Z along the bone
 *  toward the fingertips and +Y out of the back of the hand, so out of the palm is the wrist's -Y. */
export function palmNormal(kit, i) {
  const j = kit.handObjs?.[i]?.joints?.wrist;
  if (!j || j.visible === false) return null;
  return new THREE.Vector3(0, -1, 0).applyQuaternion(j.getWorldQuaternion(new THREE.Quaternion())).normalize();
}

/** Hand-shape tests on tracked hand i. Each returns a boolean (false without hand tracking). */
export const gestures = {
  pinch(kit, i) {
    const a = jp(kit, i, 'thumb-tip'), b = jp(kit, i, 'index-finger-tip');
    return !!a && !!b && a.distanceTo(b) < 0.025;
  },
  fist(kit, i) {
    const w = jp(kit, i, 'wrist');
    if (!w) return false;
    const tips = TIPS.map(n => jp(kit, i, n));
    return tips.every(t => t && t.distanceTo(w) < 0.105);
  },
  point(kit, i) {
    const w = jp(kit, i, 'wrist'), ix = jp(kit, i, 'index-finger-tip');
    if (!w || !ix || ix.distanceTo(w) < 0.14) return false;
    return TIPS.slice(1).every(n => { const t = jp(kit, i, n); return t && t.distanceTo(w) < 0.105; });
  },
  palmUp(kit, i) {
    const n = palmNormal(kit, i);
    return !!n && n.y > 0.8;
  },
  /** Palm facing down, and the hand moving down faster than 1.6 m/s (court frame). */
  slam(kit, i) {
    const n = palmNormal(kit, i), h = kit.hands[i];
    return !!n && n.y < -0.6 && h.ok && h.vel.y < -1.6;
  },
  /** The hand moving forward (the way you face) faster than 2 m/s. */
  flick(kit, i) {
    const h = kit.hands[i];
    if (!h.ok || !kit.renderer) return false;
    const q = kit.court.getWorldQuaternion(new THREE.Quaternion()).invert();
    const fwd = kit.renderer.xr.getCamera().getWorldDirection(v()).applyQuaternion(q).setY(0).normalize();
    return h.vel.dot(fwd) > 2;
  },
};

export class Actions {
  /**
   * @param {import('./kit.js').RoomKit} kit
   * @param {Record<string, {buttons?: string[], gesture?: string|((kit, i) => boolean), hands?: 'left'|'right'|'either'}>} map
   */
  constructor(kit, map) {
    this.kit = kit;
    this.map = map;
    this.now = new Map();   // action -> [left, right] down this frame
    this.was = new Map();
    this.cool = new Map();
    this.off = kit.onFrame(() => this.update());
  }

  /** Is action down on hand i (0, 1) this frame? */
  test(name, i) {
    const b = this.map[name], src = this.kit.hands[i]?.src;
    if (!b || !src) return false;
    const side = src.handedness;
    if (b.hands && b.hands !== 'either' && b.hands !== side) return false;
    if (src.hand) {
      const g = typeof b.gesture === 'function' ? b.gesture : gestures[b.gesture];
      return !!g && !!g(this.kit, i);
    }
    const pads = src.gamepad?.buttons;
    return (b.buttons ?? []).some(n => {
      if (SIDE[n] && SIDE[n] !== side) return false;
      return !!pads?.[BTN[n]]?.pressed;
    });
  }

  update() {
    for (const name of Object.keys(this.map)) {
      this.was.set(name, this.now.get(name) ?? [false, false]);
      this.now.set(name, [this.test(name, 0), this.test(name, 1)]);
    }
  }

  /** Down this frame on either hand (or hand i). */
  held(name, i) { const n = this.now.get(name); return !!n && (i == null ? n[0] || n[1] : n[i]); }
  /** Went down this frame (an edge), on either hand (or hand i). A gesture must be released before it
   *  counts again; cooldown (ms) keeps a shaky gesture from firing twice. */
  pressed(name, i, cooldown = 250) {
    const n = this.now.get(name), w = this.was.get(name);
    if (!n || !w) return false;
    const hit = [0, 1].some(k => (i == null || i === k) && n[k] && !w[k]);
    if (!hit) return false;
    const t = performance.now();
    if (t < (this.cool.get(name) ?? 0)) return false;
    this.cool.set(name, t + cooldown);
    return true;
  }
  /** Which hand pressed it this frame (0, 1), or -1. */
  which(name) { const n = this.now.get(name), w = this.was.get(name); return !n || !w ? -1 : n[0] && !w[0] ? 0 : n[1] && !w[1] ? 1 : -1; }

  dispose() { this.off(); }
}
