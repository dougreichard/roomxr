// Avatars that move like the wearer: drive a rigged model's body, head and arms from the streamed pose
// (head position + rotation, two palm positions), so other headsets and the TV see each player turn,
// look, lean, crouch and reach as they really do.
//
//   const rig = new RigDriver(model);          // a rigged model (glTF), or mannequin() from this library
//   court.add(model);
//   onPose(msg => rig.update(msg, dt));          // msg: { h: [x,y,z,qx,qy,qz,qw], l: [x,y,z]|null, r: ... }
//
// Poses are in the model's parent frame (the court, for roomxr's posePump). Works on any skeleton whose
// bones it can find by name (Unreal/Synty, Mixamo and VRM names built in, or pass your own map). The arms
// use two-bone IK by aiming each bone at its child joint, so it doesn't care how the bones' axes are set up.
import * as THREE from 'three';

/** Bone names per skeleton family. three's GLTFLoader drops ':' from names (mixamorig:Hips → mixamorigHips). */
export const SKELETONS = {
  unreal: { hips: 'pelvis', neck: 'neck_01', head: 'head', lUpper: 'upperarm_l', lLower: 'lowerarm_l', lHand: 'hand_l', rUpper: 'upperarm_r', rLower: 'lowerarm_r', rHand: 'hand_r',
    lThigh: 'thigh_l', lCalf: 'calf_l', lFoot: 'foot_l', rThigh: 'thigh_r', rCalf: 'calf_r', rFoot: 'foot_r' },
  mixamo: { hips: 'mixamorigHips', neck: 'mixamorigNeck', head: 'mixamorigHead', lUpper: 'mixamorigLeftArm', lLower: 'mixamorigLeftForeArm', lHand: 'mixamorigLeftHand', rUpper: 'mixamorigRightArm', rLower: 'mixamorigRightForeArm', rHand: 'mixamorigRightHand',
    lThigh: 'mixamorigLeftUpLeg', lCalf: 'mixamorigLeftLeg', lFoot: 'mixamorigLeftFoot', rThigh: 'mixamorigRightUpLeg', rCalf: 'mixamorigRightLeg', rFoot: 'mixamorigRightFoot' },
  vrm: { hips: 'J_Bip_C_Hips', neck: 'J_Bip_C_Neck', head: 'J_Bip_C_Head', lUpper: 'J_Bip_L_UpperArm', lLower: 'J_Bip_L_LowerArm', lHand: 'J_Bip_L_Hand', rUpper: 'J_Bip_R_UpperArm', rLower: 'J_Bip_R_LowerArm', rHand: 'J_Bip_R_Hand',
    lThigh: 'J_Bip_L_UpperLeg', lCalf: 'J_Bip_L_LowerLeg', lFoot: 'J_Bip_L_Foot', rThigh: 'J_Bip_R_UpperLeg', rCalf: 'J_Bip_R_LowerLeg', rFoot: 'J_Bip_R_Foot' },
};

const Y = new THREE.Vector3(0, 1, 0);
const OPTIONAL = new Set(['neck', 'hips', 'lThigh', 'lCalf', 'lFoot', 'rThigh', 'rCalf', 'rFoot']);   // legs: only for crouching
const tmpV = () => new THREE.Vector3();
const tmpQ = () => new THREE.Quaternion();

/** Find a skeleton map whose head and arm bones all exist under root. */
export function findBones(root, map = 'auto') {
  const byName = new Map();
  root.traverse(o => { if (o.isBone || o.type === 'Bone' || o.isObject3D) if (o.name && !byName.has(o.name)) byName.set(o.name, o); });
  const lower = new Map([...byName].map(([k, o]) => [k.toLowerCase(), o]));
  const tryMap = (m) => {
    const out = {};
    for (const [k, n] of Object.entries(m)) { const o = byName.get(n) ?? lower.get(n.toLowerCase()); if (!o && !OPTIONAL.has(k)) return null; out[k] = o ?? null; }
    return out;
  };
  if (typeof map === 'object') return tryMap(map);
  if (map !== 'auto') return tryMap(SKELETONS[map]);
  for (const m of Object.values(SKELETONS)) { const r = tryMap(m); if (r) return r; }
  return null;
}

/** Rotate bone so that the world direction from its origin to point `from` turns to point at `to`. */
function aim(bone, from, to) {
  const o = bone.getWorldPosition(tmpV());
  const a = from.clone().sub(o), b = to.clone().sub(o);
  if (a.lengthSq() < 1e-10 || b.lengthSq() < 1e-10) return;
  const r = tmpQ().setFromUnitVectors(a.normalize(), b.normalize());
  const world = bone.getWorldQuaternion(tmpQ()).premultiply(r);
  const parent = bone.parent ? bone.parent.getWorldQuaternion(tmpQ()) : tmpQ();
  bone.quaternion.copy(parent.invert().multiply(world));
  bone.updateMatrixWorld(true);
}

/** Where the elbow goes: shoulder S, hand target T, bone lengths l1, l2, bending toward pole direction. */
export function elbowPoint(S, T, l1, l2, pole) {
  const d = Math.max(1e-4, Math.min(S.distanceTo(T), (l1 + l2) * 0.999)), dir = T.clone().sub(S).normalize();
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const perp = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir)));
  if (perp.lengthSq() < 1e-8) perp.set(0, -1, 0).sub(dir.clone().multiplyScalar(-dir.y));
  return S.clone().addScaledVector(dir, a).addScaledVector(perp.normalize(), h);
}

export class RigDriver {
  /**
   * @param {THREE.Object3D} root the model (put it in the frame the poses are in)
   * @param {object} [o]
   * @param {'auto'|'unreal'|'mixamo'|'vrm'|Record<string,string>} [o.bones]
   * @param {number} [o.eye] the model's eye height in its own units (default: head bone + 9%)
   * @param {number} [o.turn] how far (radians) the head may turn before the body follows (default 0.5)
   * @param {number} [o.palm] palm to wrist distance in metres (default 0.07)
   */
  constructor(root, o = {}) {
    this.root = root;
    this.o = { turn: 0.5, palm: 0.07, ...o };
    this.b = findBones(root, o.bones ?? 'auto');
    if (!this.b) throw new Error('RigDriver: no head and arm bones found (pass o.bones)');
    root.updateMatrixWorld(true);
    this.rest = new Map();
    for (const bone of Object.values(this.b)) if (bone) this.rest.set(bone, bone.quaternion.clone());
    const w = (x) => x.getWorldPosition(tmpV());
    const inv = root.matrixWorld.clone().invert(), local = (x) => w(x).applyMatrix4(inv);
    this.len = {
      l: [local(this.b.lUpper).distanceTo(local(this.b.lLower)), local(this.b.lLower).distanceTo(local(this.b.lHand))],
      r: [local(this.b.rUpper).distanceTo(local(this.b.rLower)), local(this.b.rLower).distanceTo(local(this.b.rHand))],
    };
    // Legs (optional): their lengths and where the feet rest, for crouching with bent knees.
    this.legs = ['l', 'r'].map(sd => {
      const th = this.b[sd + 'Thigh'], ca = this.b[sd + 'Calf'], ft = this.b[sd + 'Foot'];
      return th && ca && ft ? { th, ca, ft, l1: local(th).distanceTo(local(ca)), l2: local(ca).distanceTo(local(ft)), foot: local(ft) } : null;
    }).filter(Boolean);
    const headY = local(this.b.head).y;
    this.eye = o.eye ?? root.userData?.eye ?? headY * 1.09;
    this.yaw = null;
    this.pos = new THREE.Vector3();
  }

  /** Back to the model's rest pose. */
  relax() { for (const [bone, q] of this.rest) bone.quaternion.copy(q); this.root.updateMatrixWorld(true); }

  /**
   * @param {{h: number[], l?: number[]|null, r?: number[]|null}} pose head [x,y,z,qx,qy,qz,qw] and palms, in the root's parent frame
   * @param {number} [dt] seconds since the last update (smooths the body turn)
   */
  update(pose, dt = 1 / 20) {
    if (!pose?.h) return;
    const [hx, hy, hz, qx, qy, qz, qw] = pose.h;
    const headQ = new THREE.Quaternion(qx, qy, qz, qw);
    // Facing: the head's forward on the floor. A camera looks down -z; the model faces +z.
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(headQ).setY(0);
    const headYaw = fwd.lengthSq() > 1e-6 ? Math.atan2(fwd.x, fwd.z) : (this.yaw ?? 0);
    if (this.yaw == null) this.yaw = headYaw;
    let dy = Math.atan2(Math.sin(headYaw - this.yaw), Math.cos(headYaw - this.yaw));
    const over = Math.abs(dy) - this.o.turn;   // the body follows once the head turns far enough, and catches up slowly
    if (over > 0) this.yaw += Math.sign(dy) * over;
    this.yaw += Math.atan2(Math.sin(headYaw - this.yaw), Math.cos(headYaw - this.yaw)) * Math.min(1, dt * 1.5);
    // Stand under the head (eyes are a little ahead of the neck); a lower head is a crouch.
    const s = this.root.scale.y || 1;
    const back = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(-0.08);
    this.root.position.set(hx + back.x, Math.min(0, hy - this.eye * s), hz + back.z);
    this.root.rotation.set(0, this.yaw, 0);
    this.relax();

    // Crouch: the body went down; bend the knees so the feet stay on the floor where they stood.
    if (this.root.position.y < -1e-3) for (const g of this.legs) {
      const T = this.root.localToWorld(g.foot.clone());
      T.y -= this.root.position.y * (this.root.parent ? this.root.parent.getWorldScale(tmpV()).y : 1);
      const H = g.th.getWorldPosition(tmpV());
      const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      if (this.root.parent) fwd.transformDirection(this.root.parent.matrixWorld);
      const K = elbowPoint(H, T, g.l1 * s, g.l2 * s, fwd);   // knees forward
      aim(g.th, g.ca.getWorldPosition(tmpV()), K);
      aim(g.ca, g.ft.getWorldPosition(tmpV()), T);
    }

    // Head (and neck): the head's turn relative to the body, at most ~75°.
    const bodyCam = tmpQ().setFromAxisAngle(Y, this.yaw + Math.PI);
    const d = headQ.clone().multiply(bodyCam.invert());
    const ang = 2 * Math.acos(Math.min(1, Math.abs(d.w)));
    if (ang > 1.3) d.slerp(tmpQ(), 1 - 1.3 / ang);
    const turnBone = (bone, k) => {
      if (!bone) return;
      const part = tmpQ().slerp(d, k);
      const world = bone.getWorldQuaternion(tmpQ()).premultiply(part);
      bone.quaternion.copy(bone.parent.getWorldQuaternion(tmpQ()).invert().multiply(world));
      bone.updateMatrixWorld(true);
    };
    if (this.b.neck) { turnBone(this.b.neck, 0.4); turnBone(this.b.head, 0.6); } else turnBone(this.b.head, 1);

    // Arms: two-bone IK to the palms.
    const parent = this.root.parent;
    const leftDir = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));   // facing +z, a glTF model's left is +x
    let L = pose.l, R = pose.r;
    // Hands can arrive in either order (input sources aren't sorted): a "left" palm well right of the
    // "right" one is the other hand.
    if (L && R && (L[0] - R[0]) * leftDir.x + (L[2] - R[2]) * leftDir.z < -0.15) [L, R] = [R, L];
    for (const [side, p, sx] of [['l', L, 1], ['r', R, -1]]) {
      if (!p) continue;
      const up = this.b[side + 'Upper'], lo = this.b[side + 'Lower'], hand = this.b[side + 'Hand'];
      const [l1, l2] = this.len[side].map(x => x * s);
      const S = up.getWorldPosition(tmpV());
      let T = new THREE.Vector3(p[0], p[1], p[2]);
      if (parent) T = parent.localToWorld(T);
      T.addScaledVector(S.clone().sub(T).normalize(), this.o.palm);   // the wrist sits a little back from the palm
      const pole = leftDir.clone().multiplyScalar(sx * 0.6).add(new THREE.Vector3(0, -1, 0)).addScaledVector(new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), -0.4);
      const E = elbowPoint(S, T, l1, l2, pole);
      aim(up, lo.getWorldPosition(tmpV()), E);
      aim(lo, hand.getWorldPosition(tmpV()), T);
    }
  }
}
