// A simple jointed figure built in code (no model file, no licence to worry about): rigid capsules on a
// skeleton with Unreal-style bone names, so RigDriver drives it like any rigged model. A default avatar,
// and a stand-in until a real model loads.
import * as THREE from 'three';

/**
 * @param {object} [o]
 * @param {number} [o.color] body colour
 * @param {number} [o.skin] head and hands colour
 * @param {number} [o.height] eye height in metres (default 1.62); the figure is scaled to it
 * @returns {THREE.Group} the figure (feet at y 0, facing +z), with .bones by name
 */
export function mannequin(o = {}) {
  const color = o.color ?? 0x5c7cfa, skin = o.skin ?? 0xf1c9a5;
  const body = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
  const flesh = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.7 });
  const root = new THREE.Group();
  const bones = {};
  const bone = (name, parent, x, y, z) => { const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z); (parent ?? root).add(b); bones[name] = b; return b; };
  // A capsule from the bone's origin to (x, y, z) in its own frame.
  const limb = (b, x, y, z, r, mat = body) => {
    const v = new THREE.Vector3(x, y, z), len = v.length();
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.001, len - 2 * r), 4, 10), mat);
    m.position.copy(v).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().normalize());
    b.add(m);
  };
  const pelvis = bone('pelvis', null, 0, 0.95, 0);
  const spine = bone('spine_03', pelvis, 0, 0.3, 0);
  limb(pelvis, 0, 0.3, 0, 0.13);
  limb(spine, 0, 0.17, 0, 0.15);
  const neck = bone('neck_01', spine, 0, 0.2, 0);
  limb(neck, 0, 0.08, 0, 0.045, flesh);
  const head = bone('head', neck, 0, 0.08, 0);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 14), flesh);
  skull.scale.set(0.9, 1.05, 1); skull.position.set(0, 0.1, 0.01);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.06, 0.06), new THREE.MeshStandardMaterial({ color: 0x20232b, roughness: 0.3 }));
  visor.position.set(0, 0.12, 0.09);   // a headset, so you can tell which way they look
  head.add(skull, visor);
  for (const [s, x] of [['l', 0.2], ['r', -0.2]]) {
    const up = bone(`upperarm_${s}`, spine, x, 0.15, 0);
    limb(up, 0, -0.28, 0, 0.045);
    const lo = bone(`lowerarm_${s}`, up, 0, -0.28, 0);
    limb(lo, 0, -0.25, 0, 0.038);
    const hand = bone(`hand_${s}`, lo, 0, -0.25, 0);
    limb(hand, 0, -0.08, 0, 0.035, flesh);
    const th = bone(`thigh_${s}`, pelvis, x * 0.5, 0, 0);
    limb(th, 0, -0.47, 0, 0.065);
    const calf = bone(`calf_${s}`, th, 0, -0.47, 0);
    limb(calf, 0, -0.44, 0, 0.055);
    const ankle = bone(`foot_${s}`, calf, 0, -0.44, 0);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.24), body);
    foot.position.set(0, -0.03, 0.05); ankle.add(foot);
  }
  root.traverse(m => { if (m.isMesh) m.castShadow = true; });
  const eye = 1.62;
  if (o.height) root.scale.setScalar(o.height / eye);
  root.bones = bones;
  root.userData.eye = eye;
  return root;
}
