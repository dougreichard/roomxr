// Effects that drift into your face: a puff of smoke or a burst that swells round the wearer's head would
// fill half the view with a translucent blob. clearOfEyes gives a factor to multiply its opacity by.
import * as THREE from 'three';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _s = new THREE.Vector3();

/**
 * 1 when obj (its bounding sphere, at its world size) is well clear of the eye, falling to 0 as its
 * surface comes within `near` metres. Multiply a transparent effect's opacity by it.
 * @param {THREE.Object3D} obj a mesh (uses its geometry's bounding sphere) or any object (a point)
 * @param {THREE.Object3D} eye the camera (e.g. renderer.xr.getCamera())
 * @param {{ near?: number, span?: number }} [o] fully gone inside near (0.3 m); fully shown past near + span (1 m)
 */
export function clearOfEyes(obj, eye, { near = 0.3, span = 1 } = {}) {
  if (!eye) return 1;
  const g = obj.geometry;
  if (g && !g.boundingSphere) g.computeBoundingSphere();
  obj.getWorldScale(_s);
  const r = (g?.boundingSphere?.radius ?? 0) * Math.max(_s.x, _s.y, _s.z);
  const d = obj.getWorldPosition(_a).distanceTo(eye.getWorldPosition(_b)) - r;
  return Math.max(0, Math.min(1, (d - near) / span));
}
