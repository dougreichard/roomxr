import { shapeCode } from './hand.js';

// Streaming where the wearer is: head and palms in court coordinates, 20 times a second, rounded to the
// millimetre: enough for a server to check hits against and for other screens to draw the wearer.

/** Round each number to 3 decimals. */
export const r3 = (v) => v.map(x => Math.round(x * 1000) / 1000);

/** The standard pose message: { h: head [x,y,z,qx,qy,qz,qw], l, r: left and right palm [x,y,z] or null },
 *  plus extra fields. Palms go by handedness when the headset says (input sources come in any order).
 *
 *  Fields added in roomxr 0.2 (all optional; older receivers ignore them, and a receiver ignores what a sender leaves out):
 *  - lq, rq: each hand's orientation [qx,qy,qz,qw] in court coordinates (see hand.js for the hand frame)
 *  - hs: { l, r } each hand's shape as a 6-digit code (hand.js shapeFromCode)
 *  - holding: { l?, r? } the ids of what each hand holds (kit.hold(i, obj, pose, { id })) */
export function poseMsg(kit, extra) {
  const at = (h) => (h?.ok ? r3([h.pos.x, h.pos.y, h.pos.z]) : null);
  let li = kit.hands.findIndex(h => h.src?.handedness === 'left'), ri = kit.hands.findIndex(h => h.src?.handedness === 'right');
  if (li < 0 || ri < 0 || li === ri) { li = 0; ri = 1; }
  const msg = { h: r3(kit.headPose()), l: at(kit.hands[li]), r: at(kit.hands[ri]) };
  const sides = [['l', li], ['r', ri]];
  for (const [s, i] of sides) { const hd = kit.hands[i]; if (hd?.ok && hd.quat) msg[s + 'q'] = r3(hd.quat.toArray()); }
  if (kit.handShape) {
    const hs = {};
    for (const [s, i] of sides) { const sh = kit.hands[i]?.ok ? kit.handShape(i) : null; if (sh) hs[s] = shapeCode(sh); }
    if (hs.l || hs.r) msg.hs = hs;
  }
  const holding = {};
  for (const [s, i] of sides) { const h = kit.hands[i]?.holding; if (h) holding[s] = h.id ?? h.obj?.name ?? h.pose; }
  if (holding.l || holding.r) msg.holding = holding;
  return Object.assign(msg, extra || {});
}

/** A pose sender for a layer's frame loop: call pump(dt) every frame; every `every` seconds it sends
 *  'pose' and returns true (so the layer can do its own 20 Hz work in the same beat).
 *  extra: () => fields to add, or a function (kit) => the whole message. */
export function posePump(kit, sendRt, { every = 0.05, extra = null, msg = null } = {}) {
  let t = 0;
  const pump = (dt) => {
    if ((t += dt) < every) return false;
    t = 0;
    sendRt('pose', msg ? msg(kit) : poseMsg(kit, extra?.()));
    return true;
  };
  /** Send now, outside the beat (a stomp needs the server to know where you stand right this moment). */
  pump.now = (fields) => sendRt('pose', { ...poseMsg(kit), ...(fields || {}) });
  return pump;
}
