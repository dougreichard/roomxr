// Keep a sign readable wherever the game is: it floats ahead of you at a fixed distance and turns with you,
// lazily (it waits until you've looked well away, then glides over), so it never swims with every glance.
// - followHead(kit, obj): move one object (or a group of signs) there, yaw only.
// - Follow: the lazily following yaw itself, for things that place themselves as they are drawn (HeadTag, HudCard in headtag.js).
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

const DEG = Math.PI / 180, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The lazily following yaw, shared by the things anchored to a headset (HeadTag, HudCard, vitals). It waits until you have looked
 * more than 60% of `slack` away from where it is, then glides over, and is never allowed further than `slack` from the middle of
 * your view, so what hangs on it can't be turned away from. One Follow can serve several tags: pass it as `follow` so they move as one.
 */
export class Follow {
  /**
   * @param {object} kit RoomKit (or any kit with `renderer.xr.getCamera()`)
   * @param {object} [o]
   * @param {number} [o.slack] degrees it may lag behind your gaze (default 22)
   */
  constructor(kit, { slack = 22 } = {}) {
    this.kit = kit; this.slack = slack * DEG; this.yaw = null; this.goal = 0; this.at = 0;
    this.pos = new THREE.Vector3(); this.dir = new THREE.Vector3();
  }
  /** Once per frame (whichever eye asks first): reads the head position and moves the anchor's yaw on. `yaw` stays null until the headset has looked somewhere. */
  step(now = performance.now()) {
    if (this.yaw !== null && now - this.at < 3) return;
    const dt = Math.min(0.1, (now - this.at) / 1000 || 0.016);
    this.at = now;
    const cam = this.kit.renderer?.xr.getCamera();
    if (!cam) return;
    const head = this.pos, dir = this.dir;
    cam.getWorldPosition(head); cam.getWorldDirection(dir);
    if (Math.hypot(dir.x, dir.z) < 0.2) { if (this.yaw === null) this.yaw = this.goal = 0; return; }   // looking straight up or down: hold still
    const look = Math.atan2(dir.x, dir.z);
    if (this.yaw === null) this.yaw = this.goal = look;
    if (Math.abs(wrap(look - this.goal)) > this.slack * 0.6) this.goal = look;   // looked well away: glide over
    this.yaw += wrap(this.goal - this.yaw) * Math.min(1, dt * 3.5);
    const off = wrap(look - this.yaw);
    if (Math.abs(off) > this.slack) this.yaw = look - Math.sign(off) * this.slack;   // never further off the middle than slack
  }
  /** World position `dist` metres out, `below` degrees under eye level, `side` degrees to the left (negative: right). Call after step(). */
  place(out, dist, below, side = 0) {
    const a = this.yaw + side * DEG, b = below * DEG, h = this.pos;
    return out.set(h.x + Math.sin(a) * dist * Math.cos(b), h.y - dist * Math.sin(b), h.z + Math.cos(a) * dist * Math.cos(b));
  }
  /** The head position as of the last step(). */
  get head() { return this.pos; }
}
