// The real room: a persistent anchor that remembers the court between sessions, and detected planes for
// putting a game on a real table. Both work with any kit that has { session, renderer, court, align,
// onAlignChange, onFrame(fn(dt, frame)) }, so RoomKit and older kits share them.
import * as THREE from 'three';

const yawOf = (q) => new THREE.Euler().setFromQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w), 'YXZ').y;

/**
 * Remember the court in the real room. After the floor tapes are marked, save() anchors the court there and
 * asks the headset for a persistent handle; next session, restore() finds the anchor and the court is back
 * on the tapes with no marking. The anchor also corrects drift while it plays. Needs the 'anchors' feature
 * (Meta Quest Browser; other browsers just skip it).
 */
export class CourtAnchor {
  /** @param {object} kit @param {{ key?: string, onRestore?: Function }} [o] key: the localStorage key for the handle */
  constructor(kit, o = {}) {
    this.kit = kit;
    this.key = o.key ?? 'roomxr:anchor';
    this.onRestore = o.onRestore;
    this.anchor = null;
    this.want = false;
    this.off = kit.onFrame((dt, frame) => this.update(frame));
  }
  get supported() { return !!this.kit.session?.restorePersistentAnchor; }
  get saved() { try { return localStorage.getItem(this.key); } catch { return null; } }
  /** Anchor the court where it is now (on the next frame: anchors are made inside one) and persist it. */
  save() { this.want = true; }
  /** Bring back the court saved in an earlier session. Resolves true when it did. */
  async restore() {
    const s = this.kit.session, uuid = this.saved;
    if (!uuid || !s?.restorePersistentAnchor) return false;
    try {
      this.anchor = await s.restorePersistentAnchor(uuid);
      this.restored = true; this.located = false; this.lostT = 0;   // onRestore runs once it is located
      return true;
    } catch {
      this.drop(true);
      return false;
    }
  }
  /** Stop following the anchor; forget=true also deletes the saved one. */
  drop(forget = false) {
    try { this.anchor?.delete(); } catch {}
    this.anchor = null; this.want = false; this.restored = this.located = false;
    if (forget) {
      const uuid = this.saved;
      if (uuid) this.kit.session?.deletePersistentAnchor?.(uuid).catch(() => {});
      try { localStorage.removeItem(this.key); } catch {}
    }
  }
  update(frame) {
    const xr = this.kit.renderer?.xr;
    if (!frame || !xr) return;
    const ref = xr.getReferenceSpace();
    if (this.want && frame.createAnchor) {
      this.want = false;
      const c = this.kit.court, q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, c.rotation.y, 0));
      const old = this.saved;
      frame.createAnchor(new XRRigidTransform({ x: c.position.x, y: 0, z: c.position.z }, { x: q.x, y: q.y, z: q.z, w: q.w }), ref).then(async (a) => {
        try { this.anchor?.delete(); } catch {}
        this.anchor = a;
        if (!a.requestPersistentHandle) return;
        const uuid = await a.requestPersistentHandle();
        if (old && old !== uuid) this.kit.session?.deletePersistentAnchor?.(old).catch(() => {});
        try { localStorage.setItem(this.key, uuid); } catch {}
      }).catch(() => {});
    }
    // paused: the court was moved on purpose (a table game put it on a real table); don't pull it back.
    // kit.courtHeld: a game moves the court itself while it runs (a cockpit or zero-G seated around your head).
    if (!this.anchor || this.paused || this.kit.courtHeld) return;
    const pose = frame.getPose(this.anchor.anchorSpace, ref);
    if (!pose) {   // not located yet (or lost for a moment): keep the last pose. A restored anchor that never
      // turns up (another room, or the headset lost its map) is given up after a few seconds.
      if (this.restored && !this.located && (this.lostT = (this.lostT ?? 0) + 1) > 400) this.drop(false);
      return;
    }
    if (this.restored && !this.located) { this.located = true; this.onRestore?.(); }
    const p = pose.transform.position, c = this.kit.court;
    const yaw = yawOf(pose.transform.orientation);
    if (Math.abs(c.position.x - p.x) + Math.abs(c.position.z - p.z) + Math.abs(c.rotation.y - yaw) < 1e-4) return;
    c.position.x = p.x; c.position.z = p.z; c.rotation.set(0, yaw, 0);
    c.updateMatrixWorld(true);
  }
  dispose() { this.off?.(); this.anchor = null; }
}

/**
 * Detected planes (the headset's room setup: tables, desks, the floor, walls), in world coordinates, and a
 * finder for the table to put a game on. Needs the 'plane-detection' feature: Quest asks the player to allow
 * spatial data the first time, so ask for it only when a game wants a table.
 */
export class RoomPlanes {
  constructor(kit) {
    this.kit = kit;
    this.list = [];
    this.seen = new Map();
    this.off = kit.onFrame((dt, frame) => this.update(frame));
  }
  update(frame) {
    const set = frame?.detectedPlanes, xr = this.kit.renderer?.xr;
    if (!set || !xr) return;
    const ref = xr.getReferenceSpace();
    let changed = set.size !== this.seen.size;
    // A plane can move without changing: on a Quest 3 the room scan settles a few seconds into the session
    // (and after a recenter) and every plane's pose shifts, metres at times, with the same lastChangedTime.
    // So every 60 frames each plane is posed again too, and taken as changed if it moved.
    const check = (this.n = (this.n ?? 0) + 1) % 60 === 0;
    const next = new Map();
    for (const pl of set) {
      const old = this.seen.get(pl);
      if (old && old.t === pl.lastChangedTime && !check) { next.set(pl, old); continue; }
      const pose = frame.getPose(pl.planeSpace, ref);
      if (!pose) { if (old) next.set(pl, old); continue; }
      if (old && old.t === pl.lastChangedTime) {
        const p = pose.transform.position;
        if (Math.hypot(p.x - old.pos.x, p.y - old.pos.y, p.z - old.pos.z) < 0.02) { next.set(pl, old); continue; }
      }
      next.set(pl, this.describe(pl, pose));
      changed = true;
    }
    this.seen = next;
    if (changed) { this.list = [...next.values()]; this.onChange?.(this.list); }
  }
  /** A plane's world rectangle: centre, size along its own axes, height, yaw, and its outline. */
  describe(pl, pose) {
    const m = new THREE.Matrix4().fromArray(pose.transform.matrix);
    const pts = pl.polygon.map(p => new THREE.Vector3(p.x, p.y, p.z));
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    const center = new THREE.Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2).applyMatrix4(m);
    const up = new THREE.Vector3(0, 1, 0).transformDirection(m);
    const ax = new THREE.Vector3(1, 0, 0).transformDirection(m);
    return {
      t: pl.lastChangedTime, pos: (({ x, y, z }) => ({ x, y, z }))(pose.transform.position), label: pl.semanticLabel ?? null,
      horizontal: pl.orientation ? pl.orientation === 'horizontal' : Math.abs(up.y) > 0.9,
      center, y: center.y, w: x1 - x0, d: z1 - z0, yaw: Math.atan2(-ax.z, ax.x),
      outline: pts.map(p => p.applyMatrix4(m)),
    };
  }
  /** Horizontal surfaces at table height (default 0.35 to 1.3 m) at least minSize metres across. */
  tables({ low = 0.35, high = 1.3, minSize = 0.3 } = {}) {
    const no = new Set(['floor', 'ceiling', 'bed', 'couch', 'wall', 'door', 'window', 'screen', 'lamp', 'plant']);
    return this.list.filter(p => p.horizontal && p.y >= low && p.y <= high && Math.min(p.w, p.d) >= minSize && !no.has(p.label));
  }
  /**
   * The table nearest a world point, and the spot on it closest to that point, kept `inset` metres in from
   * the edges (the middle, if the table is smaller than that). Null when none is within maxDist. With height,
   * a table near that height wins over a slightly closer one (each 10 cm of height counts as 15 cm of walk),
   * and one more than tol metres off it (default 0.25: a coffee table for a standing game) is skipped.
   * @returns {{ table: object, at: THREE.Vector3 } | null}
   */
  findTable(near, { maxDist = 2.5, inset = 0.15, height = null, tol = 0.25, ...o } = {}) {
    let best = null;
    for (const t of this.tables(o)) {
      if (height != null && Math.abs(t.y - height) > tol) continue;
      const local = near.clone().sub(t.center).applyAxisAngle(new THREE.Vector3(0, 1, 0), -t.yaw);
      const hx = Math.max(0, t.w / 2 - inset), hz = Math.max(0, t.d / 2 - inset);
      const lx = Math.max(-hx, Math.min(hx, local.x)), lz = Math.max(-hz, Math.min(hz, local.z));
      const at = new THREE.Vector3(lx, 0, lz).applyAxisAngle(new THREE.Vector3(0, 1, 0), t.yaw).add(t.center).setY(t.y);
      const dist = Math.hypot(at.x - near.x, at.z - near.z);
      const score = dist + (height == null ? 0 : Math.abs(t.y - height) * 1.5);
      if (dist <= maxDist && (!best || score < best.score)) best = { table: t, at, dist, score };
    }
    return best;
  }
  dispose() { this.off?.(); this.list = []; this.seen.clear(); }
}
