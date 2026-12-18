// How a hand holds things: the named grips of kit.hold(), as a hand shape plus where the object sits in the
// hand frame (see hand.js: origin where a handle lies, -Z toward the fingers, +Y toward the thumb, the palm
// facing -X on a right hand and +X on a left one).
import * as THREE from 'three';

/**
 * Offsets are [n, y, z]: n along the palm normal (positive: out from the palm, away from the hand),
 * y toward the thumb, z toward the wrist (negative: toward the fingers). `rot` is an Euler (radians, XYZ) in the hand frame.
 * Build the object with its own origin where the hand should hold it (a bag's middle, a bottle's neck, a putter's grip).
 */
export const GRIPS = {
  palm:    { shape: 'palm',    off: [0.024, 0.0, -0.012], about: 'a ball, a bag, a puck: resting in a cupped palm' },
  fingers: { shape: 'fingers', off: [0.0, 0.0, -0.045], about: 'a horseshoe, a ring, a bola, a baton: hooked in the fingers' },
  pinch:   { shape: 'pinch',   off: null, about: 'a pong ball, a dart, a card, a coin: between thumb and finger' },
  fist:    { shape: 'fist',    off: [0, 0, 0], about: 'a bottle, a stick, a putter, a racket, a wand: a handle through the fist (handle along Y)' },
  two:     { shape: 'fist',    off: [0, 0, 0], about: 'two-handed (a cue, a lance, a rifle): the main hand holds it, the other follows along its length' },
};

/** Where an object sits for a grip, in the hand frame: { pos, quat }. `pinchAt` is the rig's pinch point (hand frame). */
export function gripPlace(name, sign, o = {}, pinchAt = null) {
  const g = GRIPS[name];
  if (!g) throw new Error(`roomxr: no grip '${name}' (palm, fingers, pinch, fist, two)`);
  const pos = new THREE.Vector3();
  if (g.off) pos.set(sign * g.off[0], g.off[1], g.off[2]);
  else if (pinchAt) pos.copy(pinchAt);
  if (o.offset) pos.add(new THREE.Vector3(sign * (o.offset[0] ?? o.offset.x ?? 0), o.offset[1] ?? o.offset.y ?? 0, o.offset[2] ?? o.offset.z ?? 0));
  const quat = new THREE.Quaternion();
  if (o.rot) quat.setFromEuler(o.rot.isEuler ? o.rot : new THREE.Euler(o.rot[0] ?? 0, o.rot[1] ?? 0, o.rot[2] ?? 0));
  return { pos, quat };
}
