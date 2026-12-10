// Streaming where the wearer is: head and palms in court coordinates, 20 times a second, rounded to the
// millimetre: enough for a server to check hits against and for other screens to draw the wearer.

/** Round each number to 3 decimals. */
export const r3 = (v) => v.map(x => Math.round(x * 1000) / 1000);

/** The standard pose message: { h: head [x,y,z,qx,qy,qz,qw], l, r: left and right palm [x,y,z] or null },
 *  plus extra fields. Palms go by handedness when the headset says (input sources come in any order). */
export function poseMsg(kit, extra) {
  const at = (h) => (h?.ok ? r3([h.pos.x, h.pos.y, h.pos.z]) : null);
  let li = kit.hands.findIndex(h => h.src?.handedness === 'left'), ri = kit.hands.findIndex(h => h.src?.handedness === 'right');
  if (li < 0 || ri < 0 || li === ri) { li = 0; ri = 1; }
  return { h: r3(kit.headPose()), l: at(kit.hands[li]), r: at(kit.hands[ri]), ...(extra || {}) };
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
