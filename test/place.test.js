// node --test: the kit alone places the court, by the game's request, and only when asked (kit.place).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { RoomKit } from '../src/kit.js';

/** A kit with just what placement needs: a court, a head (camera) and no session. */
function setup() {
  const kit = Object.create(RoomKit.prototype);
  const head = new THREE.Object3D(); head.position.set(0, 1.6, 0);
  kit.court = new THREE.Group();
  kit.renderer = { xr: { getCamera: () => head } };
  kit.align = { mode: null, step: 0, m1: null };
  kit.tableTop = null;
  const look = (x, z, yaw = 0) => { head.position.set(x, 1.6, z); head.rotation.set(0, yaw, 0); head.updateMatrixWorld(true); };
  /** Where the head stands in the court's frame. */
  const local = () => kit.court.worldToLocal(head.getWorldPosition(new THREE.Vector3()));
  look(0, 0);
  return { kit, look, local };
}
const near = (v, x, z, msg) => assert.ok(Math.hypot(v.x - x, v.z - z) < 1e-6, `${msg}: ${v.x.toFixed(3)},${v.z.toFixed(3)}`);

test('placeFor: the court in front of you, you at the game\'s spot; quick setup chosen', () => {
  const { kit, local } = setup();
  kit.placeFor({ side: null, depth: 2 });
  near(local(), 0, 2, 'side null, depth 2');
  assert.equal(kit.align.mode, 'quick');
  kit.placeFor({ stand: { x: 1, z: 0.5 } });
  near(local(), 1, 0.5, 'stand');
  assert.equal(kit.placeLog.at(-1).why, 'game');
});

test('turning and walking leave it; a recenter or quick setup places it again, by the same request', () => {
  const { kit, look, local } = setup();
  kit.placeFor({ stand: { x: 1, z: 0.5 } });
  const at = kit.court.position.clone();
  look(2, 1, 1.2);
  assert.ok(kit.court.position.equals(at), 'moving about does not move the court');
  kit.place('recenter');
  near(local(), 1, 0.5, 'after recenter');
  assert.equal(kit.placeLog.at(-1).rule, 'quick');
});

test('a boundary centres a fitted court only when you stand inside it', () => {
  const { kit, local } = setup();
  kit.fit = { x0: -1, x1: 1, z0: -1, z1: 1 };
  kit.bounds = [[5, -1], [8, -1], [8, 1], [5, 1]].map(([x, z]) => new THREE.Vector3(x, 0, z));
  kit.placeFor({});
  near(local(), 0, 1.1, 'far boundary: in front as usual');
  kit.bounds = [[-1, -3], [3, -3], [3, 3], [-1, 3]].map(([x, z]) => new THREE.Vector3(x, 0, z));
  kit.place('room');
  assert.equal(kit.placeLog.at(-1).rule, 'quick, room middle');
  const mid = kit.court.localToWorld(new THREE.Vector3(0, 0, 0)), b = kit.boundsMid();
  near(mid, b.x, b.z, 'the court middle on the room middle');
});

test('floor tapes win; a game placing the court itself holds it against them', () => {
  const { kit } = setup();
  kit.court.position.set(3, 0, -2);
  kit.align = { mode: 'marks', step: 0, m1: new THREE.Vector3(3, 0, -2) };
  let placed = 0;
  kit.placeFor({ side: 0, onPlaced: () => placed++ });
  assert.deepEqual([kit.court.position.x, kit.court.position.z], [3, -2]);
  assert.equal(kit.placeLog.at(-1).rule, 'tapes');
  assert.equal(placed, 1, 'onPlaced runs on the tapes too');
  let own = 0;
  kit.placeFor({ own: () => own++ });
  assert.ok(kit.courtHeld);
  kit.place('recenter');
  assert.equal(own, 2);
  kit.placeFor({});
  assert.ok(!kit.courtHeld);
  const release = kit.holdCourt();
  assert.ok(kit.courtHeld); release(); release();
  assert.ok(!kit.courtHeld);
});

test('throwVel: a hand that loses tracking mid-throw still throws with the motion just before', () => {
  const { kit } = setup();
  const now = performance.now();
  const hd = { ok: true, hist: [], vel: new THREE.Vector3() };
  kit.hands = [hd, hd];
  for (let k = 5; k >= 1; k--) hd.hist.push({ t: now - k * 15, v: new THREE.Vector3(0, 1, -k) });   // the fastest 75 ms ago, slowing since
  hd.ok = false; hd.lostAt = now;   // tracking lost now
  const v = kit.throwVel(0);
  assert.ok(v.length() > 3, `kept its speed: ${v.length().toFixed(2)}`);
});
