// Keep a sign readable wherever the game is: it floats ahead of you at a fixed distance and turns with you,
// lazily (it waits until you've looked well away, then glides over), so it never swims with every glance.
import * as THREE from 'three';

/**
 * Make obj follow the wearer's gaze (yaw only). obj is moved into kit.scene (world space). Children of obj
 * keep their offsets, so a stack of signs can share one group.
 * @param {object} kit RoomKit (or any kit with renderer, scene and onFrame)
 * @param {THREE.Object3D} obj
 * @param {object} [o]
 * @param {number} [o.dist] metres ahead (default 1.5)
 * @param {number} [o.rise] metres above eye height (default 0.08: just over the line of sight)
 * @param {number} [o.slack] radians you can look away before it follows (default 0.5, about 30°)
 * @returns {() => void} stop following (obj stays where it is)
 */
export function followHead(kit, obj, { dist = 1.5, rise = 0.08, slack = 0.5 } = {}) {
  kit.scene.add(obj);
  const head = new THREE.Vector3(), dir = new THREE.Vector3();
  let yaw = null, goal = 0;
  return kit.onFrame((dt) => {
    const cam = kit.renderer?.xr.getCamera();
    if (!cam) return;
    cam.getWorldPosition(head); cam.getWorldDirection(dir);
    if (Math.hypot(dir.x, dir.z) < 0.2) return;   // looking straight up or down: hold still
    const look = Math.atan2(dir.x, dir.z);
    const off = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
    if (yaw === null) yaw = goal = look;
    if (Math.abs(off(look, goal)) > slack) goal = look;
    yaw += off(goal, yaw) * Math.min(1, dt * 4);
    obj.position.set(head.x + Math.sin(yaw) * dist, head.y + rise, head.z + Math.cos(yaw) * dist);
    obj.lookAt(head.x, obj.position.y, head.z);
  });
}
